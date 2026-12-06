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
  | { type: 'end'; scores: Record<string, number>; awards: Record<string, string> };

// ---------- server -> host ----------

export type ServerToHost =
  | { type: 'room_created'; room: string }
  | { type: 'player_joined'; player: PlayerId; name: string; color: string }
  | { type: 'player_left'; player: PlayerId; name: string }
  | { type: 'input'; player: PlayerId; dx: number; dy: number; action: boolean };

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
  | { type: 'player_event'; event: PlayerEventKind };
