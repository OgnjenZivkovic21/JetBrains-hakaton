/* Booth leaderboard (Role C): top rounds of the day in localStorage on the host. */
import { LEADERBOARD } from '../game/config';

export interface LeaderboardEntry {
  /** Progress in percent of the target (can exceed 100). */
  pct: number;
  names: string[];
  /** Date.now() of the round. */
  at: number;
}

function today(at: number): string {
  return new Date(at).toDateString();
}

/** Today's best rounds, best first (at most LEADERBOARD.size). Never throws. */
export function loadLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(LEADERBOARD.storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = today(Date.now());
    return parsed
      .filter(
        (e): e is LeaderboardEntry =>
          typeof e === 'object' &&
          e !== null &&
          typeof (e as LeaderboardEntry).pct === 'number' &&
          Array.isArray((e as LeaderboardEntry).names) &&
          typeof (e as LeaderboardEntry).at === 'number',
      )
      .filter((e) => today(e.at) === now)
      .sort((a, b) => b.pct - a.pct || a.at - b.at)
      .slice(0, LEADERBOARD.size);
  } catch {
    return [];
  }
}

/** Saves a round; returns its rank (1-based) if it made the top list, else null. Never throws. */
export function saveRound(pct: number, names: string[]): number | null {
  const entry: LeaderboardEntry = { pct, names, at: Date.now() };
  const list = [...loadLeaderboard(), entry]
    .sort((a, b) => b.pct - a.pct || a.at - b.at)
    .slice(0, LEADERBOARD.size);
  try {
    localStorage.setItem(LEADERBOARD.storageKey, JSON.stringify(list));
  } catch {
    // storage full or blocked: the leaderboard just isn't kept
  }
  const rank = list.indexOf(entry);
  return rank >= 0 ? rank + 1 : null;
}
