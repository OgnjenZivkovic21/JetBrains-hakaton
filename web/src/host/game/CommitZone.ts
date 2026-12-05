/* Commit zone (Role B, CLAUDE.md 2.4): drains carried tokens into progress; moves on code review. */
import Phaser from 'phaser';
import type { Agent } from './Agent';
import { ARENA, COLORS, COMMIT } from './config';
import { bus } from './events';
import type { AgentId } from './types';

export class CommitZone {
  x = ARENA.width / 2;
  y = (ARENA.height + ARENA.hudHeight) / 2;
  readonly radius = COMMIT.radius;
  /** Deadline crunch: commits count double. */
  crunch = false;

  /** Fractional drain per agent. */
  private readonly acc = new Map<AgentId, number>();
  /** Tokens drained in the current visit, per agent. */
  private readonly session = new Map<AgentId, number>();
  /** Seconds left of the code review blink (0 = none). */
  private reviewTime = 0;
  private pulse = 0;

  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene) {
    this.gfx = scene.add.graphics().setDepth(2);
    this.label = scene.add
      .text(this.x, this.y, '⎇ COMMIT', { fontFamily: 'monospace', fontSize: '18px', color: COLORS.text, fontStyle: 'bold' })
      .setOrigin(0.5)
      .setDepth(3);
  }

  contains(x: number, y: number, extra = 0): boolean {
    return Phaser.Math.Distance.Between(this.x, this.y, x, y) <= this.radius + extra;
  }

  /** Starts the code review blink; the zone moves when it ends. */
  startReview(): void {
    if (this.reviewTime > 0) return;
    this.reviewTime = COMMIT.codeReviewBlink;
    bus.emit('codeReview', {});
  }

  /**
   * Drains agents standing in the zone. Returns progress points earned this frame.
   * Stats.committed is updated here; `committed` is emitted when a visit ends.
   */
  update(dt: number, agents: readonly Agent[]): number {
    this.pulse += dt;
    if (this.reviewTime > 0) {
      this.reviewTime -= dt;
      if (this.reviewTime <= 0) this.move(agents);
    }

    let points = 0;
    const perToken = this.crunch ? COMMIT.crunchPointsPerToken : COMMIT.pointsPerToken;
    for (const agent of agents) {
      const inside = this.contains(agent.x, agent.y);
      if (inside && agent.carried > 0) {
        let acc = (this.acc.get(agent.id) ?? 0) + COMMIT.drainPerSecond * dt;
        let drained = 0;
        while (acc >= 1 && agent.carried > 0) {
          acc -= 1;
          agent.carried -= 1;
          drained += 1;
        }
        this.acc.set(agent.id, acc);
        if (drained > 0) {
          agent.stats.committed += drained;
          points += drained * perToken;
          this.session.set(agent.id, (this.session.get(agent.id) ?? 0) + drained);
        }
      } else {
        this.acc.set(agent.id, 0);
      }
      // A visit ends when the agent leaves or runs empty.
      if (!inside || agent.carried === 0) this.finish(agent.id);
    }
    return points;
  }

  /** Ends all visits (e.g. at the end of the round). */
  finishAll(agents: readonly Agent[]): void {
    for (const a of agents) this.finish(a.id);
  }

  render(): void {
    const g = this.gfx;
    g.clear();
    const blinkOff = this.reviewTime > 0 && Math.floor(this.reviewTime * 6) % 2 === 0;
    const color = this.reviewTime > 0 ? Phaser.Display.Color.HexStringToColor(COLORS.danger).color : COLORS.commitZone;
    const glow = 0.12 + 0.05 * Math.sin(this.pulse * 3);
    g.fillStyle(color, blinkOff ? 0.03 : glow);
    g.fillCircle(this.x, this.y, this.radius);
    g.lineStyle(3, color, blinkOff ? 0.2 : 0.9);
    g.strokeCircle(this.x, this.y, this.radius);
    this.label.setPosition(this.x, this.y).setAlpha(blinkOff ? 0.3 : 1);
  }

  private finish(id: AgentId): void {
    const amount = this.session.get(id) ?? 0;
    if (amount <= 0) return;
    this.session.set(id, 0);
    bus.emit('committed', { agentId: id, amount });
  }

  /** Moves to a random spot at least COMMIT.codeReviewMinMove away from the current one. */
  private move(agents: readonly Agent[]): void {
    this.finishAll(agents);
    const m = this.radius + COMMIT.edgeMargin;
    let nx = this.x;
    let ny = this.y;
    for (let i = 0; i < 50; i++) {
      nx = Phaser.Math.FloatBetween(m, ARENA.width - m);
      ny = Phaser.Math.FloatBetween(ARENA.hudHeight + m, ARENA.height - m);
      if (Phaser.Math.Distance.Between(this.x, this.y, nx, ny) >= COMMIT.codeReviewMinMove) break;
    }
    this.x = nx;
    this.y = ny;
  }
}
