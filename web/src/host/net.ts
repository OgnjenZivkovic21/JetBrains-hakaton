/*
 * Host network layer (Role A). The public API below is the contract used by Roles B and C
 * (AGENTS-BRIEF.md 4.3); do not change signatures without telling everyone.
 *
 * Must work offline: if the server is not reachable, the game runs in keyboard mode
 * and this class keeps retrying quietly in the background.
 */
import type { HostToServer, PlayerId, ServerToHost } from '../shared/protocol';
import { parseMessage, wsUrl } from '../shared/socket';

export interface NetPlayer {
  id: PlayerId;
  name: string;
  color: string;
}

export interface NetInput {
  dx: number;
  dy: number;
  action: boolean;
}

export type NetStatus = 'connecting' | 'online' | 'offline';

export interface NetEvents {
  status: NetStatus;
  room: string;
  playerJoined: NetPlayer;
  playerLeft: NetPlayer;
  /** Rising edge of a phone's action button (pressed this message, not pressed before). */
  action: PlayerId;
}

type Listeners = { [K in keyof NetEvents]: Set<(payload: NetEvents[K]) => void> };

const IDLE: NetInput = Object.freeze({ dx: 0, dy: 0, action: false });

/** Reconnect backoff in ms: doubles after every failed attempt. */
const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 10_000;

function unit(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
}

class HostNet {
  status: NetStatus = 'offline';
  room: string | null = null;

  private socket: WebSocket | null = null;
  private started = false;
  private retryMs = RETRY_MIN_MS;
  private readonly playerMap = new Map<PlayerId, NetPlayer>();
  private readonly inputs = new Map<PlayerId, NetInput>();
  private readonly listeners: Listeners = {
    status: new Set(),
    room: new Set(),
    playerJoined: new Set(),
    playerLeft: new Set(),
    action: new Set(),
  };

  /** Opens the host socket and creates a room. Reconnects automatically. Safe to call twice. */
  connect(): void {
    if (this.started) return;
    this.started = true;
    this.setStatus('connecting');
    this.open();
  }

  /** URL encoded in the QR code, or null while there is no room. */
  joinUrl(): string | null {
    return this.room ? `${location.protocol}//${location.host}/play.html?room=${this.room}` : null;
  }

  /** Currently connected phone players, ordered by id. */
  players(): NetPlayer[] {
    return [...this.playerMap.values()].sort((a, b) => a.id - b.id);
  }

  /** Latest input of a phone player (idle if unknown). */
  input(id: PlayerId): NetInput {
    return this.inputs.get(id) ?? IDLE;
  }

  /** Subscribe; returns an unsubscribe function. */
  on<K extends keyof NetEvents>(event: K, handler: (payload: NetEvents[K]) => void): () => void {
    const set = this.listeners[event];
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  /** LobbyScene calls this when it opens (phones show the lobby status). */
  backToLobby(): void {
    this.send({ type: 'lobby' });
  }

  /** Sends a message to the server; dropped silently while offline. */
  send(message: HostToServer): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  // ---------- internals ----------

  private open(): void {
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl('/ws/host'));
    } catch {
      this.handleClose(null);
      return;
    }
    this.socket = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'create_room' } satisfies HostToServer));
    ws.onmessage = (event) => {
      const message = parseMessage<ServerToHost>(event.data);
      if (message) this.handleMessage(message);
    };
    // onerror is always followed by onclose; nothing to do there.
    ws.onerror = () => {};
    ws.onclose = () => this.handleClose(ws);
  }

  private handleClose(ws: WebSocket | null): void {
    if (ws && this.socket !== ws) return;
    this.socket = null;
    this.room = null;
    // A new connection means a new room: every phone has to rejoin.
    for (const player of this.players()) {
      this.playerMap.delete(player.id);
      this.inputs.delete(player.id);
      this.emit('playerLeft', player);
    }
    this.setStatus('offline');
    const delay = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
    setTimeout(() => this.open(), delay);
  }

  private handleMessage(message: ServerToHost): void {
    switch (message.type) {
      case 'room_created':
        this.retryMs = RETRY_MIN_MS;
        this.room = message.room;
        this.setStatus('online');
        this.emit('room', message.room);
        break;
      case 'player_joined': {
        const player: NetPlayer = { id: message.player, name: message.name, color: message.color };
        this.playerMap.set(player.id, player);
        this.inputs.set(player.id, IDLE);
        this.emit('playerJoined', player);
        break;
      }
      case 'player_left': {
        const player = this.playerMap.get(message.player) ?? { id: message.player, name: message.name, color: '#ffffff' };
        this.playerMap.delete(message.player);
        this.inputs.delete(message.player);
        this.emit('playerLeft', player);
        break;
      }
      case 'input': {
        if (!this.playerMap.has(message.player)) return;
        const previous = this.input(message.player);
        const next: NetInput = { dx: unit(message.dx), dy: unit(message.dy), action: message.action === true };
        this.inputs.set(message.player, next);
        if (next.action && !previous.action) this.emit('action', message.player);
        break;
      }
    }
  }

  private setStatus(status: NetStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.emit('status', status);
  }

  private emit<K extends keyof NetEvents>(event: K, payload: NetEvents[K]): void {
    for (const handler of [...this.listeners[event]]) {
      try {
        handler(payload);
      } catch (error) {
        // A broken scene handler must not kill the network layer.
        console.error(`net '${event}' handler failed`, error);
      }
    }
  }
}

export const net = new HostNet();
