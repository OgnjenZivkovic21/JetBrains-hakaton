/*
 * Settings an admin can change at the booth (admin panel on a staff phone, see host/admin.ts).
 * Defaults come from config.ts; changes are validated, kept in localStorage on the booth screen
 * and read by the game when they matter (round length at kickoff, bots in the lobby, ...).
 */
import type { AdminSettings } from '../../shared/protocol';
import { ADMIN, SINGULARITY } from './config';

const DEFAULTS: AdminSettings = {
  round: SINGULARITY.round,
  bots: SINGULARITY.bots.teamSize,
  hallucinations: 'normal',
  secretEnding: true,
  music: 100,
  sfx: 100,
};

const LEVELS: readonly AdminSettings['hallucinations'][] = ['off', 'few', 'normal', 'chaos'];

/**
 * The live settings (read-only for everyone but updateSettings). The secret ending is not restored
 * from storage: it is always on when the booth screen opens (an admin can still turn it off).
 */
export const settings: AdminSettings = { ...DEFAULTS, ...validate(load()), secretEnding: DEFAULTS.secretEnding };

const listeners = new Set<(s: AdminSettings) => void>();

/** Called on every change (also for the music / sound volume). Returns an unsubscribe function. */
export function onSettings(handler: (s: AdminSettings) => void): () => void {
  listeners.add(handler);
  return () => listeners.delete(handler);
}

/** Applies the valid fields of `patch`, saves and notifies. Invalid values are ignored. */
export function updateSettings(patch: unknown): void {
  Object.assign(settings, validate(patch));
  try {
    localStorage.setItem(ADMIN.storageKey, JSON.stringify(settings));
  } catch {
    // no storage: the settings just last until the page reloads
  }
  for (const handler of [...listeners]) handler(settings);
}

/** Spawn interval multiplier and max count of hallucination fields, or null when they are off. */
export function hallucinationLevel(): { every: number; max: number } | null {
  return settings.hallucinations === 'off' ? null : ADMIN.hallucinations[settings.hallucinations];
}

function load(): unknown {
  try {
    return JSON.parse(localStorage.getItem(ADMIN.storageKey) ?? 'null');
  } catch {
    return null;
  }
}

function validate(raw: unknown): Partial<AdminSettings> {
  if (typeof raw !== 'object' || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<AdminSettings> = {};
  const num = (v: unknown, min: number, max: number): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(min, v))) : undefined;
  const round = num(r.round, ADMIN.round.min, ADMIN.round.max);
  if (round !== undefined) out.round = round;
  const bots = num(r.bots, 0, ADMIN.botsMax);
  if (bots !== undefined) out.bots = bots;
  if (LEVELS.includes(r.hallucinations as AdminSettings['hallucinations'])) {
    out.hallucinations = r.hallucinations as AdminSettings['hallucinations'];
  }
  if (typeof r.secretEnding === 'boolean') out.secretEnding = r.secretEnding;
  const music = num(r.music, 0, 100);
  if (music !== undefined) out.music = music;
  const sfx = num(r.sfx, 0, 100);
  if (sfx !== undefined) out.sfx = sfx;
  return out;
}
