/**
 * Message protocol. Mirror of server/src/main/kotlin/com/hackathon/Messages.kt:
 * always change both together (and the protocol table in CLAUDE.md).
 */

export type PlayerId = 1 | 2 | 3 | 4;
export type Phase = 'lobby' | 'playing' | 'result';

export const MAX_PLAYERS = 4;

export const PLAYER_COLORS: Record<PlayerId, string> = {
  1: '#FF318C',
  2: '#21D789',
  3: '#087CFA',
  4: '#FCF84A',
};

/** Joystick input. dx, dy in -1..1, screen coordinates (+y = down). */
export interface InputState {
  dx: number;
  dy: number;
  action: boolean;
}

// host -> server
export type HostToServer =
  | { type: 'create_room' }
  | { type: 'start' }
  | { type: 'end'; scores: Record<string, number> };

// server -> host
export type ServerToHost =
  | { type: 'room_created'; room: string }
  | { type: 'player_joined'; player: PlayerId; name: string; color: string }
  | { type: 'player_left'; player: PlayerId; name: string }
  | ({ type: 'input'; player: PlayerId } & InputState);

// phone -> server
export type PhoneToServer =
  | { type: 'join'; room: string; name: string }
  | ({ type: 'input' } & InputState);

// server -> phone
export type ServerToPhone =
  | { type: 'joined'; player: PlayerId; color: string }
  | { type: 'room_full' }
  | { type: 'room_not_found' }
  | { type: 'game_state'; phase: Phase; score?: number };

/** Parses a frame into a message object with a string `type`, or null. Fields are trusted after that. */
export function parseMessage<T extends { type: string }>(data: unknown): T | null {
  if (typeof data !== 'string') return null;
  try {
    const value: unknown = JSON.parse(data);
    if (typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string') {
      return value as T;
    }
  } catch {
    // ignore malformed frames
  }
  return null;
}
