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
import { characterFor, type CharacterKind } from '../../shared/characters';

export type AvatarKind = CharacterKind | 'blob';

type G = Phaser.GameObjects.Graphics;

/** Singularity mode: every slot has a character (shared/characters.ts). */
export function avatarFor(id: AgentId): AvatarKind {
  return characterFor(id).kind;
}

/** Texture key of a logo icon (loaded by matchup.preloadIcons). */
export function agentTexture(kind: AvatarKind): string {
  return `agent-${kind}`;
}

/** True if the real logo icon for this avatar is loaded. */
export function hasAvatarIcon(scene: Phaser.Scene, kind: AvatarKind): boolean {
  return kind !== 'blob' && scene.textures.exists(agentTexture(kind));
}

/** Light disc with the slot ring, the background for a logo icon. */
export function drawAvatarDisc(g: G, x: number, y: number, r: number, slotColor: number, ringScale = 1): void {
  g.fillStyle(AVATARS.icons.disc, 1);
  g.fillCircle(x, y, r);
  slotRing(g, x, y, r, slotColor, ringScale);
}

/** Display size of the logo icon for a ball of radius r. */
export function avatarIconSize(kind: AvatarKind, r: number): number {
  return kind === 'blob' ? 0 : r * AVATARS.icons.scale[kind];
}

/**
 * Logo avatar as display objects: the disc (graphics) and the icon image on top.
 * Falls back to the drawn mark when the icon isn't loaded. Returns the objects to add to a container.
 */
export function addAvatar(
  scene: Phaser.Scene,
  kind: AvatarKind,
  x: number,
  y: number,
  r: number,
  slotColor: number,
): Phaser.GameObjects.GameObject[] {
  const g = scene.add.graphics();
  if (!hasAvatarIcon(scene, kind)) {
    drawAvatar(g, kind, x, y, r, slotColor);
    return [g];
  }
  drawAvatarDisc(g, x, y, r, slotColor);
  const size = avatarIconSize(kind, r);
  const img = scene.add.image(x, y, agentTexture(kind)).setDisplaySize(size, size);
  return [g, img];
}

/** True for avatars that spin while the agent moves (the logos). */
export function avatarSpins(kind: AvatarKind): boolean {
  return kind !== 'blob';
}

/** Draws an avatar centered at (x, y) inside radius r. slotColor is the player's color. */
export function drawAvatar(g: G, kind: AvatarKind, x: number, y: number, r: number, slotColor: number): void {
  switch (kind) {
    case 'claude':
      drawClaude(g, x, y, r, slotColor);
      break;
    case 'codex':
      drawCodex(g, x, y, r, slotColor);
      break;
    case 'gemini':
      drawGemini(g, x, y, r, slotColor);
      break;
    case 'copilot':
      drawCopilot(g, x, y, r, slotColor);
      break;
    case 'junie':
      drawJunie(g, x, y, r, slotColor);
      break;
    case 'deepseek':
      drawDeepSeek(g, x, y, r, slotColor);
      break;
    default:
      drawBlob(g, x, y, r, slotColor);
  }
}

function slotRing(g: G, x: number, y: number, r: number, slotColor: number, ringScale = 1): void {
  g.lineStyle(Math.max(2, r * AVATARS.ringWidth) * ringScale, slotColor, AVATARS.ringAlpha);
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

// ---------- Gemini: four-point sparkle ----------

function drawGemini(g: G, x: number, y: number, r: number, slotColor: number): void {
  const c = AVATARS.gemini;
  g.fillStyle(c.background, c.backgroundAlpha);
  g.fillCircle(x, y, r);
  slotRing(g, x, y, r, slotColor);
  const size = r * c.size;
  // Two layers for a soft blue-to-violet look.
  sparkle(g, x, y, size, c.outer);
  sparkle(g, x, y, size * 0.62, c.inner);
}

/** Four-point star with concave sides (quadratic curves through the center pinch). */
function sparkle(g: G, x: number, y: number, size: number, color: number): void {
  const pinch = size * 0.16;
  const pts: Phaser.Math.Vector2[] = [];
  const tips = [
    [0, -size],
    [size, 0],
    [0, size],
    [-size, 0],
  ];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = tips[i];
    const [bx, by] = tips[(i + 1) % 4];
    // control point pulled towards the center between two tips
    const cx = (ax + bx) / 2;
    const cy = (ay + by) / 2;
    const len = Math.hypot(cx, cy) || 1;
    const kx = (cx / len) * pinch;
    const ky = (cy / len) * pinch;
    for (let t = 0; t < 1; t += 0.1) {
      const u = 1 - t;
      pts.push(new Phaser.Math.Vector2(x + u * u * ax + 2 * u * t * kx + t * t * bx, y + u * u * ay + 2 * u * t * ky + t * t * by));
    }
  }
  g.fillStyle(color, 1);
  g.fillPoints(pts, true);
}

// ---------- Copilot: pilot head with goggles ----------

function drawCopilot(g: G, x: number, y: number, r: number, slotColor: number): void {
  const c = AVATARS.copilot;
  g.fillStyle(c.background, c.backgroundAlpha);
  g.fillCircle(x, y, r);
  slotRing(g, x, y, r, slotColor);
  const s = r * c.size;
  // helmet
  g.fillStyle(c.color, 1);
  g.fillRoundedRect(x - s * 0.62, y - s * 0.42, s * 1.24, s * 0.98, s * 0.38);
  // ear pieces
  g.fillRoundedRect(x - s * 0.78, y - s * 0.08, s * 0.2, s * 0.42, s * 0.08);
  g.fillRoundedRect(x + s * 0.58, y - s * 0.08, s * 0.2, s * 0.42, s * 0.08);
  // goggles
  g.fillStyle(c.lens, 1);
  g.fillRoundedRect(x - s * 0.5, y - s * 0.3, s * 0.44, s * 0.36, s * 0.14);
  g.fillRoundedRect(x + s * 0.06, y - s * 0.3, s * 0.44, s * 0.36, s * 0.14);
  // eyes
  g.fillStyle(c.color, 1);
  g.fillRoundedRect(x - s * 0.34, y - s * 0.2, s * 0.08, s * 0.16, s * 0.04);
  g.fillRoundedRect(x + s * 0.26, y - s * 0.2, s * 0.08, s * 0.16, s * 0.04);
  // mouth panel
  g.fillStyle(c.lens, 1);
  g.fillRoundedRect(x - s * 0.22, y + s * 0.2, s * 0.44, s * 0.18, s * 0.08);
}

// ---------- Junie: JetBrains-style product tile ----------

function drawJunie(g: G, x: number, y: number, r: number, slotColor: number): void {
  const c = AVATARS.junie;
  g.fillStyle(c.background, c.backgroundAlpha);
  g.fillCircle(x, y, r);
  slotRing(g, x, y, r, slotColor);
  const s = r * c.size;
  // colored corner shapes behind the black tile, like JetBrains product icons
  g.fillStyle(c.colorA, 1);
  g.fillTriangle(x - s, y - s, x + s * 0.4, y - s, x - s, y + s * 0.4);
  g.fillStyle(c.colorB, 1);
  g.fillTriangle(x + s, y + s, x - s * 0.4, y + s, x + s, y - s * 0.4);
  // black tile
  g.fillStyle(0x000000, 1);
  g.fillRect(x - s * 0.66, y - s * 0.66, s * 1.32, s * 1.32);
  // the "_" bar
  g.fillStyle(0xffffff, 1);
  g.fillRect(x - s * 0.5, y + s * 0.38, s * 0.5, s * 0.1);
  // a simple "J"
  g.lineStyle(Math.max(1.5, s * 0.14), 0xffffff, 1);
  g.beginPath();
  g.moveTo(x + s * 0.2, y - s * 0.46);
  g.lineTo(x + s * 0.2, y + s * 0.02);
  g.arc(x, y + s * 0.02, s * 0.2, 0, Math.PI, false);
  g.strokePath();
}

// ---------- DeepSeek: blue whale ----------

function drawDeepSeek(g: G, x: number, y: number, r: number, slotColor: number): void {
  const c = AVATARS.deepseek;
  g.fillStyle(c.background, c.backgroundAlpha);
  g.fillCircle(x, y, r);
  slotRing(g, x, y, r, slotColor);
  const s = r * c.size;
  g.fillStyle(c.color, 1);
  // body
  g.fillEllipse(x - s * 0.08, y + s * 0.08, s * 1.4, s * 0.92);
  // tail
  g.fillTriangle(x + s * 0.5, y + s * 0.05, x + s * 0.95, y - s * 0.42, x + s * 0.88, y + s * 0.2);
  g.fillTriangle(x + s * 0.5, y + s * 0.05, x + s * 1.0, y + s * 0.45, x + s * 0.8, y + s * 0.1);
  // belly line and eye
  g.lineStyle(Math.max(1, s * 0.07), c.background, 1);
  g.beginPath();
  g.arc(x - s * 0.1, y - s * 0.05, s * 0.5, Math.PI * 0.15, Math.PI * 0.85);
  g.strokePath();
  g.fillStyle(0xffffff, 1);
  g.fillCircle(x - s * 0.45, y - s * 0.04, Math.max(1.2, s * 0.08));
}

// ---------- blob (unused in Singularity mode) ----------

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
