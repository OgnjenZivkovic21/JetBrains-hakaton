/*
 * Singularity mode: hallucination fields.
 * Black circles with a purple border and a "!" that appear over time. An agent whose center enters
 * an active field is stunned (the scene decides the rest: shake, heal afterwards) and the field vanishes.
 */
import Phaser from 'phaser';
import { ARENA, SINGULARITY } from './config';
import type { Agent } from './Agent';

const F = SINGULARITY.fields;
const PURPLE = 0xb345f1;

interface Field {
  x: number;
  y: number;
  /** Seconds since it appeared. */
  age: number;
  /** The one ball caught by this hole, being dragged to its center (null = free). */
  caught: Agent | null;
  mark: Phaser.GameObjects.Text;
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

  /** Spawns on schedule, ages fields, catches and drags balls. Returns the agents stunned this frame. */
  update(dt: number, elapsed: number, agents: readonly Agent[]): Agent[] {
    for (const f of this.fields) f.age += dt;
    for (let i = this.fields.length - 1; i >= 0; i--) {
      if (this.fields[i].age >= F.lifetime && !this.fields[i].caught) {
        this.fields[i].mark.destroy();
        this.fields.splice(i, 1);
      }
    }
    if (elapsed >= this.nextAt) {
      this.nextAt = elapsed + F.every;
      if (this.fields.length < F.max) this.spawn(agents);
    }

    // Catch: no way through, any ball that touches the hole is caught.
    for (const agent of agents) {
      if (agent.held || agent.stun > 0 || agent.fieldImmune > 0) continue;
      const f = this.fields.find(
        (h) => h.age >= F.warmup && Math.hypot(h.x - agent.x, h.y - agent.y) < F.radius + agent.radius * F.catchReach,
      );
      if (!f) continue;
      if (f.caught) {
        // Busy: the hole already holds someone, so this ball is knocked away from it.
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

    // Drag the caught ball to the center; the stun starts there and the hole closes.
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
      f.mark.destroy();
      this.fields.splice(i, 1);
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
      const alpha = Math.min(1, f.age / F.warmup, (F.lifetime - f.age) / 0.5);
      const active = f.age >= F.warmup;
      g.fillStyle(0x000000, 0.9 * alpha);
      g.fillCircle(f.x, f.y, F.radius);
      g.lineStyle(4, PURPLE, (active ? 1 : 0.5) * alpha);
      g.strokeCircle(f.x, f.y, F.radius);
      f.mark.setAlpha(alpha);
    }
  }

  private spawn(agents: readonly Agent[]): void {
    const top = ARENA.hudHeight + F.radius + F.margin;
    const bottom = ARENA.height - F.radius - F.margin;
    for (let attempt = 0; attempt < 40; attempt++) {
      const x = Phaser.Math.Between(F.radius + F.margin, ARENA.width - F.radius - F.margin);
      const y = Phaser.Math.Between(top, bottom);
      if (this.avoid.some((p) => Math.hypot(p.x - x, p.y - y) < p.dist)) continue;
      if (agents.some((a) => Math.hypot(a.x - x, a.y - y) < F.minDistAgent + F.radius)) continue;
      if (this.fields.some((f) => Math.hypot(f.x - x, f.y - y) < F.minDistField + F.radius)) continue;
      const mark = this.scene.add
        .text(x, y, '!', { fontFamily: '"JetBrains Mono", monospace', fontSize: '56px', fontStyle: 'bold', color: '#c77dff' })
        .setOrigin(0.5)
        .setDepth(1)
        .setAlpha(0);
      this.fields.push({ x, y, age: 0, mark, caught: null });
      return;
    }
  }
}
