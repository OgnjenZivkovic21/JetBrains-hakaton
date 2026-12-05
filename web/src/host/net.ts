/*
 * Host network layer (Role A). STUB: the public API below is the contract used by
 * Roles B and C. Role A implements the bodies; do not change signatures without telling everyone.
 *
 * Must work offline: if the server is not reachable, the game runs in keyboard mode.
 */
import type { PlayerId } from '../shared/protocol';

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

const IDLE: NetInput = { dx: 0, dy: 0, action: false };

class HostNet {
  status: NetStatus = 'offline';
  room: string | null = null;

  /** Opens the host socket and creates a room. Reconnects automatically. */
  connect(): void {}

  /** URL encoded in the QR code, or null while there is no room. */
  joinUrl(): string | null {
    return this.room ? `${location.protocol}//${location.host}/play.html?room=${this.room}` : null;
  }

  /** Currently connected phone players, ordered by id. */
  players(): NetPlayer[] {
    return [];
  }

  /** Latest input of a phone player (idle if unknown). */
  input(_id: PlayerId): NetInput {
    return IDLE;
  }

  /** Subscribe; returns an unsubscribe function. */
  on<K extends keyof NetEvents>(_event: K, _handler: (payload: NetEvents[K]) => void): () => void {
    return () => {};
  }

  /** LobbyScene calls this when it opens (phones show the lobby status). */
  backToLobby(): void {}
}

export const net = new HostNet();
