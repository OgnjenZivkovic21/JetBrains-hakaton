/*
 * Host network layer (Role A). The public API below is the contract used by Roles B and C
 * (AGENTS-BRIEF.md 4.3); do not change signatures without telling everyone.
 *
 * Must work offline: if the server is not reachable, the game runs in keyboard mode
 * and this class keeps retrying quietly in the background.
 */
import type { AdminActionKind, AdminSettings, HostToServer, Phase, PlayerEventKind, PlayerId, ServerToHost } from '../shared/protocol';
import { parseMessage, wsUrl } from '../shared/socket';
import { assignAwards } from './awards';
import { bus, type GameEvents } from './game/events';
import type { AgentId } from './game/types';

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
  /** Admin panel (host/admin.ts): logged in, new settings (unvalidated), or an action. */
  adminJoined: null;
  adminSettings: Partial<AdminSettings>;
  adminAction: AdminActionKind;
}

type Listeners = { [K in keyof NetEvents]: Set<(payload: NetEvents[K]) => void> };

const IDLE: NetInput = Object.freeze({ dx: 0, dy: 0, action: false });

/** Reconnect backoff in ms: doubles after every failed attempt. */
const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 10_000;
/** player_state is sent at most 5 times per second per player (CLAUDE.md section 6). */
const STATE_INTERVAL_MS = 200;

type AgentState = GameEvents['agentState'];

interface StateSlot {
  lastSentAt: number;
  last: string;
  pending: AgentState | null;
  timer: number | undefined;
}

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
  /** Phase the host last announced; re-sent to a new room after a reconnect. */
  private phase: Phase = 'lobby';
  /** Agents of the current round that are driven by a phone (keyboard agents share ids 1 and 2). */
  private readonly phoneAgents = new Set<PlayerId>();
  /** True during a keyboard round: phones that join then get no agent, so nothing is forwarded to them. */
  private keyboardRound = false;
  private readonly stateSlots = new Map<PlayerId, StateSlot>();
  private readonly listeners: Listeners = {
    status: new Set(),
    room: new Set(),
    playerJoined: new Set(),
    playerLeft: new Set(),
    action: new Set(),
    adminJoined: new Set(),
    adminSettings: new Set(),
    adminAction: new Set(),
  };

  /** Opens the host socket and creates a room. Reconnects automatically. Safe to call twice. */
  connect(): void {
    if (this.started) return;
    this.started = true;
    this.listenToGame();
    this.setStatus('connecting');
    this.open();
    void this.loadPublicUrl();
  }

  /**
   * Public address from the server (PUBLIC_URL, for players on other networks), or null:
   * then phones use the address the booth page was opened with (same Wi-Fi).
   */
  publicUrl: string | null = null;

  private async loadPublicUrl(): Promise<void> {
    try {
      const res = await fetch('/api/config');
      if (!res.ok) return;
      const data = (await res.json()) as { publicUrl?: unknown };
      if (typeof data.publicUrl === 'string' && /^https?:\/\//.test(data.publicUrl)) {
        this.publicUrl = data.publicUrl.replace(/\/+$/, '');
        if (this.room) this.emit('room', this.room); // redraw the QR code
      }
    } catch {
      // no server or no endpoint: same-network mode
    }
  }

  /** URL encoded in the QR code, or null while there is no room. */
  joinUrl(): string | null {
    if (!this.room) return null;
    const base = this.publicUrl ?? `${location.protocol}//${location.host}`;
    return `${base}/play.html?room=${this.room}`;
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
    this.phase = 'lobby';
    this.phoneAgents.clear();
    this.clearStates();
    this.send({ type: 'lobby' });
  }

  /** Sends a message to the server; dropped silently while offline. */
  send(message: HostToServer): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  // ---------- game events -> phones ----------

  private listenToGame(): void {
    bus.on('roundStart', ({ agents }) => {
      this.phase = 'playing';
      this.phoneAgents.clear();
      for (const agent of agents) {
        const phone = this.playerMap.get(agent.id as PlayerId);
        if (phone && phone.name === agent.name) this.phoneAgents.add(phone.id);
      }
      this.keyboardRound = this.phoneAgents.size === 0;
      this.send({ type: 'start' });
    });
    bus.on('roundEnd', ({ agents, awards: given }) => {
      this.phase = 'result';
      this.clearStates();
      const awards = given ?? assignAwards(agents);
      const scores: Record<string, number> = {};
      const awardNames: Record<string, string> = {};
      for (const agent of agents) {
        if (!this.isPhone(agent.id)) continue;
        scores[String(agent.id)] = agent.stats.committed;
        const award = awards[agent.id];
        if (award) awardNames[String(agent.id)] = award;
      }
      this.send({ type: 'end', scores, awards: awardNames });
    });
    bus.on('agentState', (state) => this.queueState(state));
    bus.on('hit', ({ agentId }) => this.playerEvent(agentId, 'hit'));
    bus.on('committed', ({ agentId }) => this.playerEvent(agentId, 'commit'));
    bus.on('contextFull', ({ agentId }) => this.playerEvent(agentId, 'full'));
    bus.on('squash', ({ agentId }) => this.playerEvent(agentId, 'squash'));
    bus.on('fieldStun', ({ agentId }) => this.playerEvent(agentId, 'stun'));
  }

  private isPhone(agentId: AgentId): agentId is PlayerId {
    return this.phoneAgents.has(agentId as PlayerId) && this.playerMap.has(agentId as PlayerId);
  }

  private playerEvent(agentId: AgentId, event: PlayerEventKind): void {
    if (this.isPhone(agentId)) this.send({ type: 'player_event', player: agentId, event });
  }

  /** Sends the latest state right away, or at the end of the 200 ms window if one was just sent. */
  private queueState(state: AgentState): void {
    if (!this.isPhone(state.agentId)) return;
    const id = state.agentId;
    let slot = this.stateSlots.get(id);
    if (!slot) {
      slot = { lastSentAt: 0, last: '', pending: null, timer: undefined };
      this.stateSlots.set(id, slot);
    }
    slot.pending = state;
    if (slot.timer !== undefined) return;
    const wait = slot.lastSentAt + STATE_INTERVAL_MS - performance.now();
    if (wait <= 0) this.flushState(id, slot);
    else slot.timer = window.setTimeout(() => this.flushState(id, slot), wait);
  }

  private flushState(id: PlayerId, slot: StateSlot): void {
    slot.timer = undefined;
    const state = slot.pending;
    slot.pending = null;
    if (!state || !this.isPhone(id)) return;
    const key = `${state.carried}/${state.max}/${state.dashReady}`;
    if (key === slot.last) return;
    slot.last = key;
    slot.lastSentAt = performance.now();
    this.send({ type: 'player_state', player: id, carried: state.carried, max: state.max, dashReady: state.dashReady });
  }

  private clearStates(): void {
    for (const slot of this.stateSlots.values()) window.clearTimeout(slot.timer);
    this.stateSlots.clear();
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
      this.forget(player.id);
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
        // A reconnect mid-round: phones that join the new room should see the round, not the lobby.
        if (this.phase === 'playing') this.send({ type: 'start' });
        this.setStatus('online');
        this.emit('room', message.room);
        break;
      case 'player_joined': {
        const player: NetPlayer = { id: message.player, name: message.name, color: message.color };
        this.playerMap.set(player.id, player);
        this.inputs.set(player.id, IDLE);
        // GameScene gives a phone that joins mid-round an agent with its id (or its old idle agent back).
        if (this.phase === 'playing' && !this.keyboardRound) this.phoneAgents.add(player.id);
        this.emit('playerJoined', player);
        break;
      }
      case 'player_left': {
        const player = this.playerMap.get(message.player) ?? { id: message.player, name: message.name, color: '#ffffff' };
        this.forget(message.player);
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
      case 'admin_joined':
        this.emit('adminJoined', null);
        break;
      case 'admin_settings':
        if (typeof message.settings === 'object' && message.settings !== null) this.emit('adminSettings', message.settings);
        break;
      case 'admin_action':
        this.emit('adminAction', message.action);
        break;
    }
  }

  private forget(id: PlayerId): void {
    this.playerMap.delete(id);
    this.inputs.delete(id);
    this.phoneAgents.delete(id);
    const slot = this.stateSlots.get(id);
    if (slot) window.clearTimeout(slot.timer);
    this.stateSlots.delete(id);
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
