/*
 * Singularity mode: hallucination fields.
 * A glitch in the digital world: a dark disc sliced by sideways glitches, an RGB-split rim,
 * garbage values (NaN, null, 0xDEAD...) drifting inside and flickering noise pixels.
 * The first ball that touches one is caught, dragged to its center and stunned there; the field then closes.
 */
import { hallucinationLevel } from './settings';
import Phaser from 'phaser';
import { BOUNDS, SINGULARITY } from './config';
import type { Agent } from './Agent';

const F = SINGULARITY.fields;
const LOOK = F.look;
const MAGENTA = 0xff2bd6;
const CYAN = 0x2bf0ff;
const VIOLET = 0xb345f1;
const GARBAGE = ['NaN', 'null', '??', '0xDEAD', 'undef', '404', '∞', '{…}', 'NULL', '¿', '%$#'];

interface Field {
  x: number;
  y: number;
  /** Seconds since it appeared. */
  age: number;
  /** The one ball caught by this field, being dragged to its center (null = free). */
  caught: Agent | null;
  mark: Phaser.GameObjects.Text;
  glyphs: { text: Phaser.GameObjects.Text; angle: number; dist: number; speed: number }[];
  /** Per-field random phase so fields don't glitch in sync. */
  seed: number;
}

export class HallucinationFields {
  private readonly fields: Field[] = [];
  private readonly gfx: Phaser.GameObjects.Graphics;
  private nextAt: number = F.firstAt;

  constructor(
    private readonly scene: Phaser.Scene,
    /** Points fields must keep away from (commit zone, team bases). */
    private readonly avoid: { x: number; y: number; dist: number }[],
  ) {
    this.gfx = scene.add.graphics().setDepth(1);
  }

  /** Removes free fields closer than `dist` to (x, y) (the zone moved onto them). */
  clearNear(x: number, y: number, dist: number): void {
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const f = this.fields[i];
      if (!f.caught && Math.hypot(f.x - x, f.y - y) < dist) this.remove(i);
    }
  }

  /** Field circles for the bots to avoid (active = can catch now). */
  zones(): { x: number; y: number; r: number; active: boolean }[] {
    return this.fields.map((f) => ({ x: f.x, y: f.y, r: F.radius, active: f.age >= F.warmup }));
  }

  /** Spawns on schedule, ages fields, catches and drags balls. Returns the agents stunned this frame. */
  update(dt: number, elapsed: number, agents: readonly Agent[]): Agent[] {
    for (const f of this.fields) {
      f.age += dt;
      for (const glyph of f.glyphs) glyph.angle += glyph.speed * LOOK.glyphOrbit * dt;
    }
    for (let i = this.fields.length - 1; i >= 0; i--) {
      if (this.fields[i].age >= F.lifetime && !this.fields[i].caught) this.remove(i);
    }
    if (elapsed >= this.nextAt) {
      const level = hallucinationLevel();
      this.nextAt = elapsed + F.every * (level?.every ?? 1);
      if (level && this.fields.length < level.max) this.spawn(agents);
    }

    // Catch: no way through, any ball that touches the field is caught.
    for (const agent of agents) {
      if (agent.held || agent.stun > 0 || agent.fieldImmune > 0) continue;
      const f = this.fields.find(
        (h) => h.age >= F.warmup && Math.hypot(h.x - agent.x, h.y - agent.y) < F.radius + agent.radius * F.catchReach,
      );
      if (!f) continue;
      if (f.caught) {
        // Busy: the field already holds someone, so this ball is knocked away from it.
        const dx = agent.x - f.x;
        const dy = agent.y - f.y;
        const d = Math.hypot(dx, dy) || 1;
        agent.knock((dx / d) * F.busyBounce, (dy / d) * F.busyBounce);
        agent.impact(-dx / d, -dy / d, F.busyBounce);
        agent.fieldImmune = F.busyImmunity;
        continue;
      }
      agent.held = true;
      f.caught = agent;
    }

    // Drag the caught ball to the center; the stun starts there and the field closes.
    const stunned: Agent[] = [];
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const f = this.fields[i];
      const agent = f.caught;
      if (!agent) continue;
      const dx = f.x - agent.x;
      const dy = f.y - agent.y;
      const d = Math.hypot(dx, dy);
      const step = F.dragSpeed * dt;
      if (d > step) {
        agent.x += (dx / d) * step;
        agent.y += (dy / d) * step;
        continue;
      }
      agent.x = f.x;
      agent.y = f.y;
      agent.held = false;
      stunned.push(agent);
      this.remove(i);
    }
    return stunned;
  }

  /** True if (x, y) is inside a field (no tokens spawn there). */
  blocks(x: number, y: number): boolean {
    return this.fields.some((f) => Math.hypot(f.x - x, f.y - y) < F.radius + 10);
  }

  render(): void {
    const g = this.gfx;
    g.clear();
    for (const f of this.fields) {
      // Fade in while warming up (not dangerous yet), fade out at the end.
      const alpha = Math.max(0, Math.min(1, f.age / F.warmup, (F.lifetime - f.age) / 0.5));
      const active = f.age >= F.warmup;
      const t = f.age + f.seed;
      const burst = (t * LOOK.burstRate) % 1 < LOOK.burstShare;
      const frame = Math.floor(t * 20);
      const R = F.radius;

      // Body: horizontal slices, darker at the edge; during a burst some slices jump sideways.
      for (let y = -R; y < R; y += LOOK.slice) {
        const mid = y + LOOK.slice / 2;
        const half = Math.sqrt(Math.max(0, R * R - mid * mid));
        const n = hash(frame * 31 + Math.floor((y + R) / LOOK.slice) * 7 + f.seed * 1000);
        const shift = burst && n > 0.6 ? (n - 0.8) * 5 * LOOK.glitchShift : 0;
        const depth = 1 - Math.abs(mid) / R;
        g.fillStyle(0x0b0618, 0.92 * alpha);
        g.fillRect(f.x - half + shift, f.y + y, half * 2, LOOK.slice + 0.5);
        // inner violet haze, strongest in the middle
        g.fillStyle(VIOLET, 0.18 * depth * alpha);
        g.fillRect(f.x - half * 0.7 + shift, f.y + y, half * 1.4, LOOK.slice + 0.5);
        // during a burst a sliced copy flashes in magenta / cyan
        if (shift !== 0) {
          g.fillStyle(n > 0.8 ? MAGENTA : CYAN, 0.35 * alpha);
          g.fillRect(f.x - half - shift, f.y + y, half * 2, 2);
        }
      }

      // Rim: RGB split (magenta left, cyan right), wobbling.
      const wob = Math.sin(t * 5) * LOOK.wobble;
      const split = LOOK.rgbSplit + (burst ? LOOK.rgbSplit * 2 : 0);
      const rimAlpha = (active ? 1 : 0.45) * alpha;
      g.lineStyle(3, MAGENTA, 0.8 * rimAlpha);
      g.strokeCircle(f.x - split, f.y, R + wob);
      g.lineStyle(3, CYAN, 0.8 * rimAlpha);
      g.strokeCircle(f.x + split, f.y, R - wob);
      g.lineStyle(2, 0xffffff, 0.7 * rimAlpha);
      g.strokeCircle(f.x, f.y, R);

      // Noise pixels flickering inside.
      for (let i = 0; i < LOOK.noise; i++) {
        const a = hash(frame * 13 + i * 97 + f.seed * 500) * Math.PI * 2;
        const d = Math.sqrt(hash(frame * 17 + i * 53 + f.seed * 700)) * (R - 8);
        const c = hash(i * 7 + frame) > 0.5 ? MAGENTA : CYAN;
        const s = 2 + Math.floor(hash(i + frame * 3) * 4);
        g.fillStyle(c, 0.8 * alpha);
        g.fillRect(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d, s, s);
      }

      // Garbage glyphs drift around the center and flicker.
      for (const glyph of f.glyphs) {
        const jitter = burst ? (hash(frame + glyph.dist) - 0.5) * 8 : 0;
        glyph.text
          .setPosition(f.x + Math.cos(glyph.angle) * glyph.dist + jitter, f.y + Math.sin(glyph.angle) * glyph.dist * 0.8)
          .setAlpha(alpha * (0.35 + 0.5 * hash(frame * 5 + glyph.dist)));
      }

      // Center mark: "!" with its own RGB split shadow, shaking during bursts.
      const shake = burst ? (hash(frame * 3 + f.seed) - 0.5) * 6 : 0;
      f.mark.setPosition(f.x + shake, f.y).setAlpha(alpha);
    }
  }

  private remove(i: number): void {
    const f = this.fields[i];
    f.mark.destroy();
    f.glyphs.forEach((g) => g.text.destroy());
    this.fields.splice(i, 1);
  }

  private spawn(agents: readonly Agent[]): void {
    const top = BOUNDS.top + F.radius + F.margin;
    const bottom = BOUNDS.height - F.radius - F.margin;
    for (let attempt = 0; attempt < 40; attempt++) {
      const x = Phaser.Math.Between(F.radius + F.margin, BOUNDS.width - F.radius - F.margin);
      const y = Phaser.Math.Between(top, bottom);
      if (this.avoid.some((p) => Math.hypot(p.x - x, p.y - y) < p.dist)) continue;
      if (agents.some((a) => Math.hypot(a.x - x, a.y - y) < F.minDistAgent + F.radius)) continue;
      if (this.fields.some((f) => Math.hypot(f.x - x, f.y - y) < F.minDistField + F.radius)) continue;
      const mark = this.scene.add
        .text(x, y, '!', { fontFamily: '"JetBrains Mono", monospace', fontSize: '54px', fontStyle: 'bold', color: '#ffffff' })
        .setOrigin(0.5)
        .setShadow(-3, 0, '#ff2bd6', 0, false, true)
        .setDepth(1)
        .setAlpha(0);
      const words = Phaser.Utils.Array.Shuffle([...GARBAGE]).slice(0, LOOK.glyphs);
      const glyphs = words.map((word, i) => ({
        text: this.scene.add
          .text(x, y, word, { fontFamily: '"JetBrains Mono", monospace', fontSize: '12px', color: i % 2 ? '#2bf0ff' : '#ff8bea' })
          .setOrigin(0.5)
          .setDepth(1)
          .setAlpha(0),
        angle: (i / words.length) * Math.PI * 2,
        dist: 24 + (i % 3) * 8,
        speed: i % 2 ? 1 : -0.8,
      }));
      this.fields.push({ x, y, age: 0, mark, glyphs, caught: null, seed: Math.random() * 10 });
      return;
    }
  }
}

/** Cheap deterministic noise in 0..1. */
function hash(n: number): number {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}
