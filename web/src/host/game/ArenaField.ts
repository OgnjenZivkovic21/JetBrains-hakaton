/*
 * Singularity mode background: a dark "circuit board" pitch for two teams.
 * Static layer (canvas texture, drawn once): team-tinted halves, dashed midline, a soft JetBrains
 * gradient spotlight behind the commit zone, circuit traces running from the edges into the zone,
 * and a vignette. Live layer: small data pulses travelling along the traces into the commit zone.
 */
import Phaser from 'phaser';
import { BOUNDS, SINGULARITY } from './config';

const F = SINGULARITY.field;
const KEY = 'arena-field';

type Path = { x: number; y: number }[];

export class ArenaField {
  private paths: { points: Path; length: number; offset: number }[] = [];
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly image: Phaser.GameObjects.Image;
  private time = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    pad: { x: number; y: number; radius: number },
  ) {
    this.image = scene.add.image(0, 0, '__DEFAULT').setOrigin(0).setDepth(-100);
    this.gfx = scene.add.graphics().setDepth(-99);
    this.setPad(pad);
  }

  /** Redraws the traces and spotlight for the commit zone at this position (cached per position). */
  setPad(pad: { x: number; y: number; radius: number }): void {
    this.paths = makePaths(pad).map((points, i) => ({ points, length: pathLength(points), offset: (i * 0.37) % 1 }));
    const key = `${KEY}-${Math.round(pad.x)}-${Math.round(pad.y)}-${BOUNDS.width}`;
    if (!this.scene.textures.exists(key)) paint(this.scene, key, pad, this.paths.map((p) => p.points));
    const old = this.image.texture.key;
    this.image.setTexture(key);
    // the zone can move anywhere: drop the old canvas (big) so they don't pile up
    if (old !== '__DEFAULT' && old !== key) this.scene.textures.remove(old);
  }

  /** Moves the data pulses along the traces. */
  update(dt: number): void {
    this.time += dt;
    const g = this.gfx;
    g.clear();
    for (const p of this.paths) {
      for (let k = 0; k < F.pulsesPerTrace; k++) {
        const along = ((this.time * F.pulseSpeed) / p.length + p.offset + k / F.pulsesPerTrace) % 1;
        const pt = pointAt(p.points, along * p.length);
        const fade = Math.min(1, along * 6, (1 - along) * 6);
        g.fillStyle(0x7ff5ff, 0.12 * fade);
        g.fillCircle(pt.x, pt.y, 6);
        g.fillStyle(0x7ff5ff, 0.7 * fade);
        g.fillCircle(pt.x, pt.y, 2);
      }
    }
  }
}

/** Deterministic traces from the arena edges to the commit zone's rim (orthogonal, then 45°). */
function makePaths(pad: { x: number; y: number; radius: number }): Path[] {
  const top = BOUNDS.top;
  const W = BOUNDS.width;
  const H = BOUNDS.height;
  const starts: { x: number; y: number }[] = [];
  for (const y of [0.22, 0.42, 0.62, 0.82]) {
    starts.push({ x: 0, y: top + y * (H - top) });
    starts.push({ x: W, y: top + y * (H - top) });
  }
  // vertical traces come from the edge farther from the zone
  const fromY = pad.y < (top + H) / 2 ? H : top;
  for (const x of [0.3, 0.42, 0.58, 0.7]) starts.push({ x: x * W, y: fromY });
  return starts.map((s) => {
    // aim at the zone's rim, on the side facing the start
    const a = Math.atan2(s.y - pad.y, s.x - pad.x);
    const end = { x: pad.x + Math.cos(a) * (pad.radius + 14), y: pad.y + Math.sin(a) * (pad.radius + 14) };
    const dy = Math.abs(end.y - s.y);
    const dir = Math.sign(end.x - s.x) || 1;
    if (s.y === fromY && (s.x !== 0 && s.x !== W)) {
      // from the bottom / top: straight towards the zone, then 45° into the rim
      const dx = Math.abs(end.x - s.x);
      const up = fromY === H ? 1 : -1;
      const turnY = end.y + up * dx;
      return (up > 0 ? turnY < s.y : turnY > s.y) ? [s, { x: s.x, y: turnY }, end] : [s, end];
    }
    // from a side: along the row, then 45° into the rim
    const turnX = end.x - dir * dy;
    const valid = dir > 0 ? turnX > s.x : turnX < s.x;
    return valid ? [s, { x: turnX, y: s.y }, end] : [s, end];
  });
}

function pathLength(p: Path): number {
  let len = 0;
  for (let i = 1; i < p.length; i++) len += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
  return len;
}

function pointAt(p: Path, dist: number): { x: number; y: number } {
  for (let i = 1; i < p.length; i++) {
    const seg = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
    if (dist <= seg) {
      const t = seg === 0 ? 0 : dist / seg;
      return { x: p[i - 1].x + (p[i].x - p[i - 1].x) * t, y: p[i - 1].y + (p[i].y - p[i - 1].y) * t };
    }
    dist -= seg;
  }
  return p[p.length - 1];
}

function paint(scene: Phaser.Scene, key: string, pad: { x: number; y: number; radius: number }, paths: Path[]): void {
  const W = BOUNDS.width;
  const H = BOUNDS.height;
  const top = BOUNDS.top;
  const tex = scene.textures.createCanvas(key, W, H);
  if (!tex) return;
  const ctx = tex.getContext();

  // Base.
  ctx.fillStyle = F.base;
  ctx.fillRect(0, 0, W, H);

  // Team halves: soft pink glow from the left, blue from the right.
  const side = (x: number, color: string): void => {
    const g = ctx.createRadialGradient(x, (top + H) / 2, 0, x, (top + H) / 2, W * 0.55);
    g.addColorStop(0, rgba(color, F.teamTint));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  side(0, '#FF318C');
  side(W, '#087CFA');

  // Fine dot grid.
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let x = 20; x < W; x += 40) for (let y = top + 20; y < H; y += 40) ctx.fillRect(x, y, 1.5, 1.5);

  // JetBrains gradient spotlight behind the commit zone.
  const spot = ctx.createRadialGradient(pad.x, pad.y, pad.radius * 0.5, pad.x, pad.y, pad.radius * 3);
  spot.addColorStop(0, 'rgba(180, 80, 255, 0.16)');
  spot.addColorStop(0.45, 'rgba(255, 49, 140, 0.07)');
  spot.addColorStop(1, 'rgba(8, 124, 250, 0)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, W, H);

  // Dashed midline, broken around the zone.
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 2;
  ctx.setLineDash([14, 12]);
  ctx.beginPath();
  if (pad.y - pad.radius - 40 > top) {
    ctx.moveTo(W / 2, top);
    ctx.lineTo(W / 2, pad.y - pad.radius - 40);
  }
  ctx.moveTo(W / 2, pad.y + pad.radius + 40);
  ctx.lineTo(W / 2, H);
  ctx.stroke();
  ctx.setLineDash([]);

  // Circuit traces with pads at both ends.
  ctx.lineWidth = 2;
  ctx.strokeStyle = F.trace;
  for (const p of paths) {
    ctx.beginPath();
    ctx.moveTo(p[0].x, p[0].y);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
    ctx.stroke();
    const end = p[p.length - 1];
    ctx.fillStyle = F.trace;
    ctx.beginPath();
    ctx.arc(end.x, end.y, 4, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 1; i < p.length - 1; i++) {
      ctx.beginPath();
      ctx.arc(p[i].x, p[i].y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Vignette.
  const v = ctx.createRadialGradient(W / 2, (top + H) / 2, H * 0.35, W / 2, (top + H) / 2, W * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(0,0,0,${F.vignette})`);
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  tex.refresh();
}

function rgba(hex: string, alpha: number): string {
  const c = Phaser.Display.Color.HexStringToColor(hex);
  return `rgba(${c.red}, ${c.green}, ${c.blue}, ${alpha})`;
}
