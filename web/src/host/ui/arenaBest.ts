/*
 * Singularity mode: today's scoreboard of winning teams (players, IDE project, points),
 * in localStorage on the host. Never throws: without storage the board just stays empty.
 */
import { SINGULARITY } from '../game/config';

const KEY = 'context-rush.singularity.board';

export interface BoardEntry {
  /** Names of the winning team's players, e.g. "Ana & Marko". */
  name: string;
  /** Winning team (IDE project), e.g. "PyCharm Project", and its IDE key for the logo. */
  team: string;
  ide: string;
  score: number;
  /** Losing team's score, shown as "43 : 8". */
  against: number;
  at: number;
}

/** Back-compat name used by the lobby ("Best today"). */
export type ArenaBest = BoardEntry;

function today(at: number): boolean {
  return new Date(at).toDateString() === new Date().toDateString();
}

function valid(e: Partial<BoardEntry>): e is BoardEntry {
  return (
    typeof e.name === 'string' &&
    typeof e.team === 'string' &&
    typeof e.ide === 'string' &&
    typeof e.score === 'number' &&
    typeof e.against === 'number' &&
    typeof e.at === 'number'
  );
}

/** Today's winning rounds, best first (ties: earlier first). */
export function loadBoard(): BoardEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as Partial<BoardEntry>[];
    if (!Array.isArray(list)) return [];
    return list.filter(valid).filter((e) => today(e.at)).sort((a, b) => b.score - a.score || a.at - b.at);
  } catch {
    return [];
  }
}

/** Today's best winning round, or null. */
export function loadArenaBest(): BoardEntry | null {
  return loadBoard()[0] ?? null;
}

/**
 * Records a won round. Returns its rank on today's board (1 = new best), or null if it was not
 * recorded (no winner names, no points, or not good enough for the board).
 */
/** Admin panel: forget today's scoreboard. */
export function clearBoard(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // no storage: the board was empty anyway
  }
}

export function saveArenaRound(entry: Omit<BoardEntry, 'at'> | null): { rank: number; at: number } | null {
  if (!entry || entry.score <= 0) return null;
  const at = Date.now();
  const board = [...loadBoard(), { ...entry, at }]
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, SINGULARITY.board.keep);
  const rank = board.findIndex((e) => e.at === at) + 1;
  if (rank === 0) return null;
  try {
    localStorage.setItem(KEY, JSON.stringify(board));
  } catch {
    // storage unavailable: the round just isn't remembered
  }
  return { rank, at };
}
