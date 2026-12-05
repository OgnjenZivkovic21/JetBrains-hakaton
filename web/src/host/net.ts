import { parseMessage, type InputState, type PlayerId, type ServerToHost } from '../shared/protocol';
import { sendJson, socketUrl } from '../shared/socket';

export interface NetPlayer {
  id: PlayerId;
  name: string;
  color: string;
}

interface NetEvents {
  status: void; // connected / room code changed
  player_joined: NetPlayer;
  player_left: NetPlayer;
}

type Listener<T> = (payload: T) => void;

const RECONNECT_MS = 2000;
const NO_INPUT: InputState = { dx: 0, dy: 0, action: false };

/**
 * Host side of the network: owns the socket, the room code, joined players and their latest input.
 * The game reads state from here; it never needs the server to run (keyboard fallback).
 */
export class HostNet {
  room: string | null = null;
  connected = false;
  readonly players = new Map<PlayerId, NetPlayer>();

  private socket: WebSocket | null = null;
  private readonly inputs = new Map<PlayerId, InputState>();
  private readonly listeners = new Map<keyof NetEvents, Set<Listener<unknown>>>();

  connect(): void {
    const socket = new WebSocket(socketUrl('/ws/host'));
    this.socket = socket;

    socket.addEventListener('open', () => {
      this.connected = true;
      sendJson(socket, { type: 'create_room' });
      this.emit('status', undefined);
    });

    socket.addEventListener('message', (event) => {
      const msg = parseMessage<ServerToHost>(event.data);
      if (msg) this.handle(msg);
    });

    socket.addEventListener('close', () => {
      // The room dies with the socket: drop everyone and get a fresh room on reconnect.
      this.connected = false;
      this.room = null;
      for (const player of [...this.players.values()]) this.removePlayer(player.id);
      this.emit('status', undefined);
      setTimeout(() => this.connect(), RECONNECT_MS);
    });
  }

  input(id: PlayerId): InputState {
    return this.inputs.get(id) ?? NO_INPUT;
  }

  start(): void {
    sendJson(this.socket, { type: 'start' });
  }

  end(scores: Map<PlayerId, number>): void {
    const payload: Record<string, number> = {};
    for (const [id, score] of scores) payload[String(id)] = score;
    sendJson(this.socket, { type: 'end', scores: payload });
  }

  on<K extends keyof NetEvents>(event: K, listener: Listener<NetEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    const entry = listener as Listener<unknown>;
    set.add(entry);
    return () => set.delete(entry);
  }

  private emit<K extends keyof NetEvents>(event: K, payload: NetEvents[K]): void {
    this.listeners.get(event)?.forEach((listener) => listener(payload));
  }

  private handle(msg: ServerToHost): void {
    switch (msg.type) {
      case 'room_created':
        this.room = msg.room;
        this.emit('status', undefined);
        break;
      case 'player_joined': {
        const player: NetPlayer = { id: msg.player, name: msg.name, color: msg.color };
        this.players.set(player.id, player);
        this.emit('player_joined', player);
        break;
      }
      case 'player_left':
        this.removePlayer(msg.player);
        break;
      case 'input':
        this.inputs.set(msg.player, { dx: msg.dx, dy: msg.dy, action: msg.action });
        break;
    }
  }

  private removePlayer(id: PlayerId): void {
    const player = this.players.get(id);
    if (!player) return;
    this.players.delete(id);
    this.inputs.delete(id);
    this.emit('player_left', player);
  }
}

/** Single shared instance for all scenes. */
export const net = new HostNet();
