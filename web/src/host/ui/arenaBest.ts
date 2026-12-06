/* Singularity mode: best round of the day (winning players and their score), in localStorage on the host. */
// v2: stores player names instead of the project name, so older entries are ignored.
const KEY = 'context-rush.singularity.best.v2';

export interface ArenaBest {
  /** Names of the winning team's players, e.g. "Ana & Marko". */
  name: string;
  score: number;
  at: number;
}

/** Today's best winning score, or null. Never throws. */
export function loadArenaBest(): ArenaBest | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const e = JSON.parse(raw) as Partial<ArenaBest>;
    if (typeof e.name !== 'string' || typeof e.score !== 'number' || typeof e.at !== 'number') return null;
    if (new Date(e.at).toDateString() !== new Date().toDateString()) return null;
    return { name: e.name, score: e.score, at: e.at };
  } catch {
    return null;
  }
}

/** Records a round won by the players `name` with `score` points; returns true if it is the new best of the day. */
export function saveArenaRound(name: string | null, score: number): boolean {
  if (name === null || score <= 0) return false;
  const best = loadArenaBest();
  if (best && best.score >= score) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ name, score, at: Date.now() }));
  } catch {
    // storage unavailable: the best score just isn't remembered
  }
  return true;
}
