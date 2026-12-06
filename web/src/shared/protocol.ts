/*
 * Message protocol (CLAUDE.md section 6).
 * Mirror of server/src/main/kotlin/com/hackathon/Messages.kt: always change both together.
 *
 * Every message is a JSON object with a "type" field. Messages are grouped by direction,
 * so the same "type" (e.g. "input") can have a different payload in each direction.
 */

export type Phase = 'lobby' | 'playing' | 'result';
/** `stun` (Singularity mode): fell into a hallucination, the phone shakes the joystick while it lasts. */
export type PlayerEventKind = 'hit' | 'commit' | 'full' | 'squash' | 'stun';

/** Player slot, 1..4. */
export type PlayerId = 1 | 2 | 3 | 4 | 5 | 6;
export const MAX_PLAYERS = 6;

// ---------- host -> server ----------

export type HostToServer =
  | { type: 'create_room' }
  | { type: 'start' }
  /** Host is back in the lobby after the result screen. */
  | { type: 'lobby' }
  | { type: 'player_state'; player: PlayerId; carried: number; max: number; dashReady: boolean }
  | { type: 'player_event'; player: PlayerId; event: PlayerEventKind }
  /** Keys are player ids as strings ("1".."4"). scores = committed tokens. */
  | { type: 'end'; scores: Record<string, number>; awards: Record<string, string> }
  /** For the admin panel; the server relays it to every admin of the room. */
  | { type: 'admin_state'; state: AdminState };

// ---------- server -> host ----------

export type ServerToHost =
  | { type: 'room_created'; room: string }
  | { type: 'player_joined'; player: PlayerId; name: string; color: string }
  | { type: 'player_left'; player: PlayerId; name: string }
  | { type: 'input'; player: PlayerId; dx: number; dy: number; action: boolean }
  /** An admin logged in: answer with admin_state. */
  | { type: 'admin_joined' }
  /** From the admin panel, unchecked by the server: validate before use. */
  | { type: 'admin_settings'; settings: Partial<AdminSettings> }
  | { type: 'admin_action'; action: AdminActionKind };

// ---------- phone -> server ----------

export type PhoneToServer =
  | { type: 'join'; room: string; name: string }
  /** dx, dy in -1..1, screen coordinates (+y = down). */
  | { type: 'input'; dx: number; dy: number; action: boolean }
  /** Lobby only (Singularity mode): move to a free slot of the other team. */
  | { type: 'switch_team' };

// ---------- server -> phone ----------

export type ServerToPhone =
  | { type: 'joined'; player: PlayerId; color: string }
  | { type: 'room_full' }
  | { type: 'room_not_found' }
  /** switch_team refused: the other team has no free slot (or a round is running). */
  | { type: 'team_full' }
  | { type: 'game_state'; phase: Phase; score?: number; award?: string }
  | { type: 'player_state'; carried: number; max: number; dashReady: boolean }
  | { type: 'player_event'; event: PlayerEventKind }
  /** Removed by an admin: show it and don't reconnect. */
  | { type: 'kicked' };

// ---------- admin panel ----------

/** Settings an admin can change at the booth (the host keeps them in localStorage). */
export interface AdminSettings {
  /** Round length in seconds. */
  round: number;
  /** 0 = no bots; 1..3 = bots fill each team up to at least this many agents. */
  bots: number;
  hallucinations: 'off' | 'few' | 'normal' | 'chaos';
  /** The 10-hallucinations "Developer defeated" ending. */
  secretEnding: boolean;
  /** Volumes in percent (0..100). */
  music: number;
  sfx: number;
}

export type AdminActionKind = 'start' | 'lobby' | 'reset_board';

export interface AdminState {
  settings: AdminSettings;
  /** What the booth screen shows. */
  screen: 'lobby' | 'arena' | 'result' | 'scoreboard' | 'other';
  players: { id: PlayerId; name: string }[];
  bots: number;
}

export type AdminToServer =
  /** room may be empty: the server then picks the only open room. */
  | { type: 'admin_auth'; room: string; pin: string }
  | { type: 'admin_settings'; settings: Partial<AdminSettings> }
  | { type: 'admin_action'; action: AdminActionKind }
  | { type: 'admin_kick'; player: PlayerId };

export type ServerToAdmin =
  | { type: 'admin_ok'; room: string }
  /** pin: wrong PIN (after 5 the socket closes); room: no such room. */
  | { type: 'admin_denied'; reason: 'pin' | 'room' }
  | { type: 'admin_state'; state: AdminState };
