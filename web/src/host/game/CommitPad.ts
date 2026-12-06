/*
 * Singularity mode: the one shared commit zone at the top center.
 * Agents inside drain their tokens into their team's score (1 token = 1 point).
 * If both teams have someone in the zone at once, it is a merge conflict: nobody commits
 * until one side is pushed out.
 */
import Phaser from 'phaser';
import { ARENA, SINGULARITY } from './config';
import type { Agent } from './Agent';

const P = SINGULARITY.pad;

export class CommitPad {
  readonly x: number = P.x;
  readonly y: number = ARENA.hudHeight + P.yFromHud;
  readonly radius: number = P.radius;
  conflict = false;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  /** Fractional drain per agent, so any frame rate drains the right amount. */
  private readonly drainAcc = new Map<number, number>();
  private time = 0;
  private flash = 0;

  constructor(scene: Phaser.Scene) {
    this.gfx = scene.add.graphics().setDepth(1);
    this.label = scene.add
      .text(this.x, this.y, '', {
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#dfe1e5',
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(2);
  }

  /** True if the agent's center is inside the zone. */
  contains(agent: { x: number; y: number }): boolean {
    return Math.hypot(agent.x - this.x, agent.y - this.y) < this.radius;
  }

  /** True near the zone (no tokens spawn there). */
  blocks(x: number, y: number): boolean {
    return Math.hypot(x - this.x, y - this.y) < this.radius + 20;
  }

  /** Drains tokens of agents in the zone unless there is a merge conflict. */
  update(dt: number, agents: readonly Agent[]): { agent: Agent; amount: number }[] {
    this.time += dt;
    this.flash = Math.max(0, this.flash - dt);
    const inside = agents.filter((a) => a.stun <= 0 && this.contains(a));
    this.conflict = new Set(inside.map((a) => a.team)).size > 1;
    const out: { agent: Agent; amount: number }[] = [];
    for (const agent of agents) {
      if (this.conflict || agent.carried <= 0 || !inside.includes(agent)) {
        this.drainAcc.delete(agent.id);
        continue;
      }
      const acc = (this.drainAcc.get(agent.id) ?? 0) + P.drainRate * dt;
      const amount = Math.min(agent.carried, Math.floor(acc));
      this.drainAcc.set(agent.id, acc - amount);
      if (amount > 0) {
        agent.carried -= amount;
        this.flash = 0.2;
        out.push({ agent, amount });
      }
    }
    return out;
  }

  render(): void {
    const g = this.gfx;
    g.clear();
    if (this.conflict) {
      const on = Math.floor(this.time * 8) % 2 === 0;
      g.fillStyle(0xff4d4d, on ? 0.3 : 0.12);
      g.fillCircle(this.x, this.y, this.radius);
      g.lineStyle(5, 0xff4d4d, 1);
      g.strokeCircle(this.x, this.y, this.radius);
      this.label.setText('MERGE\nCONFLICT').setColor('#ff6b6b');
      return;
    }
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
    g.fillStyle(0x21d789, 0.1 + 0.05 * pulse + this.flash);
    g.fillCircle(this.x, this.y, this.radius);
    g.lineStyle(4, 0x21d789, 0.7 + 0.3 * pulse);
    g.strokeCircle(this.x, this.y, this.radius);
    g.lineStyle(1, 0x21d789, 0.3);
    g.strokeCircle(this.x, this.y, this.radius + 12 + 5 * pulse);
    this.label.setText('⎇ COMMIT').setColor('#dfe1e5');
  }
}
