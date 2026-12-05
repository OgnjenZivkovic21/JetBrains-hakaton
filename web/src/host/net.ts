import {
  type AnyMessage,
  type PlayerEventType,
  encodeMessage,
  parseMessage,
} from '../shared/protocol';
import { hostWsUrl } from '../shared/socket';

/** Latest known state for one phone player, as seen by the host. */
export interface HostPlayer {
  player: number;
  name: string;
  color: string;
  dx: number;
  dy: number;
  action: boolean;
}

export interface HostNetHandlers {
  onRoomCreated?: (room: string) => void;
  onPlayerJoined?: (player: HostPlayer) => void;
  onPlayerLeft?: (player: number) => void;
  onInput?: (player: number, dx: number, dy: number, action: boolean) => void;
  onClosed?: () => void;
}

/** Host-side WebSocket client: creates a room and relays inputs/state. */
export class HostNet {
  private socket: WebSocket | null = null;
  private room: string | null = null;
  readonly players = new Map<number, HostPlayer>();

  constructor(private readonly handlers: HostNetHandlers) {}

  get roomCode(): string | null {
    return this.room;
  }

  get playerCount(): number {
    return this.players.size;
  }

  connect(): void {
    const socket = new WebSocket(hostWsUrl());
    this.socket = socket;
    socket.onopen = () => {
      this.send({ type: 'create_room' });
    };
    socket.onmessage = (ev) => this.handleMessage(String(ev.data));
    socket.onclose = () => {
      this.room = null;
      this.handlers.onClosed?.();
    };
  }

  private handleMessage(raw: string): void {
    const msg = parseMessage(raw);
    if (!msg) return;
    switch (msg.type) {
      case 'room_created':
        this.room = msg.room;
        this.handlers.onRoomCreated?.(msg.room);
        break;
      case 'player_joined': {
        const player: HostPlayer = {
          player: msg.player,
          name: msg.name,
          color: msg.color,
          dx: 0,
          dy: 0,
          action: false,
        };
        this.players.set(msg.player, player);
        this.handlers.onPlayerJoined?.(player);
        break;
      }
      case 'player_left':
        this.players.delete(msg.player);
        this.handlers.onPlayerLeft?.(msg.player);
        break;
      case 'input': {
        if (!('player' in msg)) break; // phone form; host always gets the id added
        const player = this.players.get(msg.player);
        if (player) {
          player.dx = msg.dx;
          player.dy = msg.dy;
          player.action = msg.action;
        }
        this.handlers.onInput?.(msg.player, msg.dx, msg.dy, msg.action);
        break;
      }
    }
  }

  send(msg: AnyMessage): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(encodeMessage(msg));
    }
  }

  sendStart(): void {
    this.send({ type: 'start' });
  }

  sendPlayerState(player: number, carried: number, max: number, dashReady: boolean): void {
    this.send({ type: 'player_state', player, carried, max, dashReady });
  }

  sendPlayerEvent(player: number, event: PlayerEventType): void {
    this.send({ type: 'player_event', player, event });
  }

  sendEnd(scores: Record<string, number>, awards: Record<string, string>): void {
    this.send({ type: 'end', scores, awards });
  }
}
