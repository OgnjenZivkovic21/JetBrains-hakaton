/*
 * Arena background (Role B): a quiet "digital" JetBrains look.
 * Drawn once into a canvas texture and reused every round, so it costs nothing per frame.
 *
 * Layers, back to front: dark base, faint brand-gradient glows in the corners, dot grid with
 * small "+" marks, a few circuit traces near the edges, ghost code lines in the corners,
 * an editor gutter with line numbers, a gradient frame and a vignette.
 * Everything stays very dim so tokens (cyan), dropped tokens (orange) and bugs (red) pop.
 */
import Phaser from 'phaser';
import { ARENA, ARENA_STYLE as S } from './config';

const TEXTURE_KEY = 'arena-background';

/** Deterministic random so the map looks the same every round. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function rgba(hex: string, alpha: number): string {
  const v = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`;
}

export function drawArena(scene: Phaser.Scene): Phaser.GameObjects.Image {
  if (!scene.textures.exists(TEXTURE_KEY)) paintTexture(scene);
  return scene.add.image(0, 0, TEXTURE_KEY).setOrigin(0, 0).setDepth(S.depth);
}

function paintTexture(scene: Phaser.Scene): void {
  const { width: w, height: h } = ARENA;
  const top = ARENA.hudHeight;
  const tex = scene.textures.createCanvas(TEXTURE_KEY, w, h);
  if (!tex) return;
  const ctx = tex.getContext();
  const rand = seeded(S.seed);

  // 1. Base: almost flat, a touch darker at the bottom.
  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, S.baseTop);
  base.addColorStop(1, S.baseBottom);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // 2. Brand glows in the corners (JetBrains gradient colors), kept away from the center.
  for (const glow of S.glows) {
    const x = glow.x * w;
    const y = top + glow.y * (h - top);
    const r = glow.radius;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(glow.color, glow.alpha));
    g.addColorStop(1, rgba(glow.color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }

  // 3. Dot grid with a "+" on every major intersection.
  const step = S.dotStep;
  for (let y = top + step / 2; y < h; y += step) {
    for (let x = S.gutterWidth + step / 2; x < w; x += step) {
      const col = Math.round((x - S.gutterWidth - step / 2) / step);
      const row = Math.round((y - top - step / 2) / step);
      if (col % S.majorEvery === 0 && row % S.majorEvery === 0) {
        ctx.strokeStyle = rgba('#ffffff', S.plusAlpha);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - S.plusSize, y + 0.5);
        ctx.lineTo(x + S.plusSize, y + 0.5);
        ctx.moveTo(x + 0.5, y - S.plusSize);
        ctx.lineTo(x + 0.5, y + S.plusSize);
        ctx.stroke();
      } else {
        ctx.fillStyle = rgba('#ffffff', S.dotAlpha);
        ctx.fillRect(x, y, S.dotSize, S.dotSize);
      }
    }
  }

  // 4. Circuit traces: short right-angle paths from the edges inward, ending in a small node.
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  for (let i = 0; i < S.traces; i++) {
    const color = S.palette[i % S.palette.length];
    const edge = i % 4; // 0 top, 1 right, 2 bottom, 3 left
    let x: number;
    let y: number;
    let dx: number;
    let dy: number;
    if (edge === 0) [x, y, dx, dy] = [S.gutterWidth + rand() * (w - S.gutterWidth), top, 0, 1];
    else if (edge === 1) [x, y, dx, dy] = [w, top + rand() * (h - top), -1, 0];
    else if (edge === 2) [x, y, dx, dy] = [S.gutterWidth + rand() * (w - S.gutterWidth), h, 0, -1];
    else [x, y, dx, dy] = [S.gutterWidth, top + rand() * (h - top), 1, 0];
    x = Math.round(x / step) * step;
    y = Math.round(y / step) * step;
    ctx.strokeStyle = rgba(color, S.traceAlpha);
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segments = 2;
    for (let s = 0; s < segments; s++) {
      const len = step * (1 + Math.floor(rand() * S.traceMaxSteps));
      x += dx * len;
      y += dy * len;
      ctx.lineTo(x, y);
      // turn 90 degrees, but keep heading inward
      [dx, dy] = rand() < 0.5 ? [dy, dx] : [-dy, -dx];
      if (edge === 0 && dy < 0) dy = 1;
      if (edge === 2 && dy > 0) dy = -1;
      if (edge === 1 && dx > 0) dx = -1;
      if (edge === 3 && dx < 0) dx = 1;
    }
    ctx.stroke();
    ctx.fillStyle = rgba(color, S.traceAlpha * 1.6);
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(color, S.traceAlpha);
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 5. Ghost code: a few blocks of syntax-colored bars, like a zoomed-out editor minimap.
  for (const block of S.codeBlocks) {
    let y = top + block.y * (h - top);
    const x0 = S.gutterWidth + block.x * (w - S.gutterWidth);
    let indent = 0;
    for (let line = 0; line < block.lines; line++) {
      indent = Math.max(0, Math.min(3, indent + (rand() < 0.3 ? 1 : rand() < 0.3 ? -1 : 0)));
      let x = x0 + indent * S.codeIndent;
      const tokens = 1 + Math.floor(rand() * 4);
      for (let t = 0; t < tokens; t++) {
        const len = 14 + rand() * 46;
        ctx.fillStyle = rgba(S.syntax[Math.floor(rand() * S.syntax.length)], S.codeAlpha);
        ctx.beginPath();
        ctx.roundRect(x, y, len, S.codeBarHeight, S.codeBarHeight / 2);
        ctx.fill();
        x += len + 6;
      }
      y += S.codeLineHeight;
    }
  }

  // 6. Editor gutter with line numbers.
  ctx.fillStyle = S.gutterColor;
  ctx.fillRect(0, top, S.gutterWidth, h - top);
  ctx.fillStyle = rgba('#ffffff', S.gutterLineAlpha);
  ctx.fillRect(S.gutterWidth, top, 1, h - top);
  ctx.font = `11px "JetBrains Mono", Consolas, monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = rgba('#ffffff', S.lineNumberAlpha);
  let n = 1;
  for (let y = top + step / 2; y < h; y += step) ctx.fillText(String(n++), S.gutterWidth - 8, y + 0.5);

  // 7. Thin frame in the JetBrains gradient (pink -> purple -> blue).
  const frame = ctx.createLinearGradient(0, top, w, h);
  frame.addColorStop(0, rgba(S.frame[0], S.frameAlpha));
  frame.addColorStop(0.5, rgba(S.frame[1], S.frameAlpha));
  frame.addColorStop(1, rgba(S.frame[2], S.frameAlpha));
  ctx.strokeStyle = frame;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, top + 1, w - 2, h - top - 2);

  // 8. Vignette so the edges recede and the middle stays clean.
  const v = ctx.createRadialGradient(w / 2, (top + h) / 2, Math.min(w, h) * 0.35, w / 2, (top + h) / 2, w * 0.75);
  v.addColorStop(0, 'rgba(0, 0, 0, 0)');
  v.addColorStop(1, `rgba(0, 0, 0, ${S.vignetteAlpha})`);
  ctx.fillStyle = v;
  ctx.fillRect(0, top, w, h - top);

  tex.refresh();
}
