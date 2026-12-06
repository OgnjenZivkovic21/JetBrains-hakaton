/*
 * Singularity mode (experiment): characters and teams by player slot.
 * Shared by the host (avatars, teams) and the phone controller (label in the top bar).
 * The server only knows slot colors (Rooms.kt SLOT_COLORS), which are the team colors below.
 */

export type CharacterKind = 'claude' | 'codex' | 'gemini' | 'copilot' | 'junie' | 'deepseek';

export interface Character {
  kind: CharacterKind;
  name: string;
}

/** Slot 1..6 -> character. Odd slots are team 0, even slots team 1, so every join keeps teams even. */
export const CHARACTERS: readonly Character[] = [
  { kind: 'claude', name: 'Claude' },
  { kind: 'codex', name: 'Codex' },
  { kind: 'gemini', name: 'Gemini' },
  { kind: 'copilot', name: 'Copilot' },
  { kind: 'junie', name: 'Junie' },
  { kind: 'deepseek', name: 'DeepSeek' },
];

export const TEAMS = [
  { name: 'Team Pink', color: '#FF318C' },
  { name: 'Team Blue', color: '#087CFA' },
] as const;

export type TeamId = 0 | 1;

export function characterFor(slot: number): Character {
  return CHARACTERS[(slot - 1) % CHARACTERS.length];
}

export function teamFor(slot: number): TeamId {
  return slot % 2 === 1 ? 0 : 1;
}
