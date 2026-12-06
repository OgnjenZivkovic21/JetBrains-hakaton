/*
 * Agent avatars, shared by the arena (Agent.ts), the lobby cards and the result cards.
 *
 * Slot 1 is the Claude mark, slot 2 the Codex mark (AVATARS.bySlot); other slots keep the round blob.
 * Each avatar fills radius r, the agent's collision circle, so its size still shows the context.
 * A thin ring in the slot color keeps the player's color readable. The marks are simplified,
 * stylized shapes drawn in code.
 */
import Phaser from 'phaser';
import { AVATARS } from '../game/config';
import type { AgentId } from '../game/types';

export type AvatarKind = 'claude' | 'codex' | 'blob';

type G = Phaser.GameObjects.Graphics;

export function avatarFor(id: AgentId): AvatarKind {
  return AVATARS.bySlot[(id - 1) % AVATARS.bySlot.length] ?? 'blob';
}

/** True for avatars that spin while the agent moves (the logos). */
export function avatarSpins(kind: AvatarKind): boolean {
  return kind !== 'blob';
}

/** Draws an avatar centered at (x, y) inside radius r. slotColor is the player's color. */
export function drawAvatar(g: G, kind: AvatarKind, x: number, y: number, r: number, slotColor: number): void {
  if (kind === 'claude') drawClaude(g, x, y, r, slotColor);
  else if (kind === 'codex') drawCodex(g, x, y, r, slotColor);
  else drawBlob(g, x, y, r, slotColor);
}

function slotRing(g: G, x: number, y: number, r: number, slotColor: number): void {
  g.lineStyle(Math.max(2, r * AVATARS.ringWidth), slotColor, AVATARS.ringAlpha);
  g.strokeCircle(x, y, r);
}

// ---------- Claude: coral spark ----------

function drawClaude(g: G, x: number, y: number, r: number, slotColor: number): void {
  const c = AVATARS.claude;
  g.fillStyle(c.background, c.backgroundAlpha);
  g.fillCircle(x, y, r);
  slotRing(g, x, y, r, slotColor);

  // Tapered rays of slightly different lengths around a small core.
  const size = r * c.size;
  g.fillStyle(c.color, 1);
  for (let i = 0; i < c.rays; i++) {
    const a = (i / c.rays) * Math.PI * 2 + c.rotation;
    const len = size * c.rayLengths[i % c.rayLengths.length];
    const half = size * c.rayWidth;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // diamond-shaped spoke: from near the center, widest a bit out, to a rounded tip
    const base = size * 0.12;
    const mid = size * 0.38;
    g.fillPoints(
      [
        new Phaser.Math.Vector2(x + cos * base, y + sin * base),
        new Phaser.Math.Vector2(x + cos * mid - sin * half, y + sin * mid + cos * half),
        new Phaser.Math.Vector2(x + cos * len, y + sin * len),
        new Phaser.Math.Vector2(x + cos * mid + sin * half, y + sin * mid - cos * half),
      ],
      true,
    );
    g.fillCircle(x + cos * len * 0.97, y + sin * len * 0.97, half * 0.45);
  }
  g.fillCircle(x, y, size * 0.2);
}

// ---------- Codex: white rosette on a dark disc ----------

function drawCodex(g: G, x: number, y: number, r: number, slotColor: number): void {
  const c = AVATARS.codex;
  g.fillStyle(c.background, c.backgroundAlpha);
  g.fillCircle(x, y, r);
  slotRing(g, x, y, r, slotColor);

  // Six interlocking rounded links around the center.
  const size = r * c.size;
  g.lineStyle(Math.max(1.5, size * c.lineWidth), c.color, 1);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + c.rotation;
    const cx = x + Math.cos(a) * size * 0.42;
    const cy = y + Math.sin(a) * size * 0.42;
    g.beginPath();
    g.arc(cx, cy, size * 0.5, a + Math.PI * 0.35, a + Math.PI * 1.35);
    g.strokePath();
  }
}

// ---------- blob (slots 3 and 4) ----------

function drawBlob(g: G, x: number, y: number, r: number, color: number): void {
  const face = 0x1e1f22;
  g.fillStyle(color, 1);
  g.fillCircle(x, y, r);
  g.lineStyle(2, 0xffffff, 0.35);
  g.strokeCircle(x, y, r);
  const eye = Math.max(2, r * 0.13);
  g.fillStyle(face, 1);
  g.fillCircle(x - r * 0.32, y - r * 0.18, eye);
  g.fillCircle(x + r * 0.32, y - r * 0.18, eye);
  g.lineStyle(Math.max(2, r * 0.08), face, 1);
  g.beginPath();
  g.arc(x, y + r * 0.12, r * 0.35, Phaser.Math.DegToRad(20), Phaser.Math.DegToRad(160));
  g.strokePath();
}
