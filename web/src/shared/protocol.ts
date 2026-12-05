// Shared protocol mirror of server/src/main/kotlin/com/hackathon/Messages.kt.
// Every message is a JSON object with a `type` field. Change both files together.

export type Phase = 'lobby' | 'playing' | 'result';
export type PlayerEventType = 'hit' | 'commit' | 'full' | 'squash';

export const SLOT_COLORS = ['#FF318C', '#21D789', '#087CFA', '#FCF84A'] as const;
export const MAX_PLAYERS = 4;
export const CONTEXT_LIMIT = 40;

// ---- Host -> Server ----

export interface CreateRoomMessage {
  type: 'create_room';
}

export interface StartMessage {
  type: 'start';
}

export interface HostPlayerStateMessage {
  type: 'player_state';
  player: number;
  carried: number;
  max: number;
  dashReady: boolean;
}

export interface HostPlayerEventMessage {
  type: 'player_event';
  player: number;
  event: PlayerEventType;
}

export interface EndMessage {
  type: 'end';
  scores: Record<string, number>;
  awards: Record<string, string>;
}

// ---- Server -> Host ----

export interface RoomCreatedMessage {
  type: 'room_created';
  room: string;
}

export interface PlayerJoinedMessage {
  type: 'player_joined';
  player: number;
  name: string;
  color: string;
}

export interface PlayerLeftMessage {
  type: 'player_left';
  player: number;
  name: string;
}

export interface HostInputMessage {
  type: 'input';
  player: number;
  dx: number;
  dy: number;
  action: boolean;
}

// ---- Phone -> Server ----

export interface JoinMessage {
  type: 'join';
  room: string;
  name: string;
}

export interface PhoneInputMessage {
  type: 'input';
  dx: number;
  dy: number;
  action: boolean;
}

// ---- Server -> Phone ----

export interface JoinedMessage {
  type: 'joined';
  player: number;
  color: string;
}

export interface RoomFullMessage {
  type: 'room_full';
}

export interface RoomNotFoundMessage {
  type: 'room_not_found';
}

export interface GameStateMessage {
  type: 'game_state';
  phase: Phase;
  score?: number;
  award?: string;
}

export interface PhonePlayerStateMessage {
  type: 'player_state';
  carried: number;
  max: number;
  dashReady: boolean;
}

export interface PhonePlayerEventMessage {
  type: 'player_event';
  event: PlayerEventType;
}

// ---- Message unions by direction ----

export type HostToServer =
  | CreateRoomMessage
  | StartMessage
  | HostPlayerStateMessage
  | HostPlayerEventMessage
  | EndMessage;

export type ServerToHost =
  | RoomCreatedMessage
  | PlayerJoinedMessage
  | PlayerLeftMessage
  | HostInputMessage;

export type PhoneToServer = JoinMessage | PhoneInputMessage;

export type ServerToPhone =
  | JoinedMessage
  | RoomFullMessage
  | RoomNotFoundMessage
  | GameStateMessage
  | PhonePlayerStateMessage
  | PhonePlayerEventMessage;

export type AnyMessage = HostToServer | ServerToHost | PhoneToServer | ServerToPhone;

export function parseMessage(raw: string): AnyMessage | null {
  try {
    const obj = JSON.parse(raw) as { type?: unknown };
    if (typeof obj.type !== 'string') return null;
    return obj as AnyMessage;
  } catch {
    return null;
  }
}

export function encodeMessage(msg: AnyMessage): string {
  return JSON.stringify(msg);
}
