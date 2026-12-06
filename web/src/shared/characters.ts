/*
 * Singularity mode (experiment): characters and teams by player slot.
 * Used by the host (avatars, teams). Characters are shuffled per lobby on the host, so the phone
 * doesn't know its character (it shows only the player's name).
 * The server only knows slot colors (Rooms.kt SLOT_COLORS), which are the team colors below.
 */

export type CharacterKind = 'claude' | 'codex' | 'gemini' | 'copilot' | 'junie' | 'deepseek';

export interface Character {
  kind: CharacterKind;
  name: string;
}

/** All characters. Which slot gets which one is shuffled per lobby (shuffleCharacters). */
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

/** order[slot - 1] = index into CHARACTERS. Odd slots are team 0, even slots team 1. */
let order: number[] = CHARACTERS.map((_, i) => i);

/** New random character per slot (call when a lobby opens; stays the same through the round). */
export function shuffleCharacters(): void {
  const next = CHARACTERS.map((_, i) => i);
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  order = next;
}

export function characterFor(slot: number): Character {
  return CHARACTERS[order[(slot - 1) % CHARACTERS.length]];
}

export function teamFor(slot: number): TeamId {
  return slot % 2 === 1 ? 0 : 1;
}
