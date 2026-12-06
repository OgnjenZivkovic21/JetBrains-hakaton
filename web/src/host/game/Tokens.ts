/* Floor tokens and dropped tokens (Role B, CLAUDE.md 2.3 and 2.5). */
import Phaser from 'phaser';
import type { Agent } from './Agent';
import { AGENT, ARENA, COLORS, DROPPED, POWERUPS, TOKENS } from './config';
import { bus } from './events';
import type { AgentId } from './types';

interface Token {
  x: number;
  y: number;
  /** Dropped tokens only: who lost it and how long it stays. */
  droppedBy?: AgentId;
  ttl?: number;
  /** Seconds until droppedBy may pick it up again. */
  lock?: number;
}

export class Tokens {
  private floor: Token[] = [];
  private dropped: Token[] = [];
  private readonly gfx: Phaser.GameObjects.Graphics;
  private pulse = 0;
  /** Extra pickup range beyond the agent's radius (Singularity mode). */
  extraReach = 0;
  /** Seconds the dropper can't pick its own dropped tokens back up (0 = anyone, anytime). */
  ownerLock: number = DROPPED.ownerLock;

  /**
   * @param blocked returns true where tokens must not spawn (e.g. inside the commit zone).
   */
  constructor(
    scene: Phaser.Scene,
    private readonly blocked: (x: number, y: number) => boolean,
  ) {
    this.gfx = scene.add.graphics().setDepth(5);
  }

  /** Fills the floor up to TOKENS.floorCount. */
  fill(agents: readonly Agent[]): void {
    while (this.floor.length < TOKENS.floorCount) this.floor.push(this.spawnPoint(agents));
  }

  /** Scatters `count` dropped tokens around (x, y), within `scatter` px. */
  drop(x: number, y: number, count: number, droppedBy: AgentId, scatter: number = DROPPED.scatterRadius): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * scatter;
      this.dropped.push({
        x: Phaser.Math.Clamp(x + Math.cos(angle) * dist, TOKENS.radius, ARENA.width - TOKENS.radius),
        y: Phaser.Math.Clamp(y + Math.sin(angle) * dist, ARENA.hudHeight + TOKENS.radius, ARENA.height - TOKENS.radius),
        droppedBy,
        ttl: DROPPED.lifetime,
        lock: this.ownerLock,
      });
    }
  }

  /** Magnet pull, pickups, dropped token expiry, floor respawn. */
  update(dt: number, agents: readonly Agent[]): void {
    this.pulse += dt;

    for (const t of this.dropped) {
      t.ttl = (t.ttl ?? 0) - dt;
      t.lock = Math.max(0, (t.lock ?? 0) - dt);
    }
    this.dropped = this.dropped.filter((t) => (t.ttl ?? 0) > 0);

    for (const agent of agents) {
      if (agent.powerups.magnet > 0 && !agent.full) {
        this.pull(this.floor, agent, dt);
        this.pull(this.dropped, agent, dt);
      }
    }

    for (const agent of agents) {
      this.floor = this.pickup(this.floor, agent, false);
      this.dropped = this.pickup(this.dropped, agent, true);
    }

    this.fill(agents);
  }

  /** Positions of all tokens on the floor (debug / bot playtests). */
  positions(): { x: number; y: number }[] {
    return [...this.floor, ...this.dropped].map((t) => ({ x: t.x, y: t.y }));
  }

  render(): void {
    const g = this.gfx;
    g.clear();
    const glow = 0.25 + 0.1 * Math.sin(this.pulse * 4);
    for (const t of this.floor) {
      g.fillStyle(COLORS.token, glow);
      g.fillCircle(t.x, t.y, TOKENS.radius * 2);
      g.fillStyle(COLORS.token, 1);
      g.fillCircle(t.x, t.y, TOKENS.radius);
    }
    for (const t of this.dropped) {
      // Blink during the last 2 seconds before disappearing.
      const ttl = t.ttl ?? 0;
      const alpha = ttl < 2 && Math.floor(ttl * 8) % 2 === 0 ? 0.3 : 1;
      g.fillStyle(COLORS.droppedToken, glow * alpha);
      g.fillCircle(t.x, t.y, TOKENS.radius * 2);
      g.fillStyle(COLORS.droppedToken, alpha);
      g.fillCircle(t.x, t.y, TOKENS.radius);
    }
  }

  private pickup(list: Token[], agent: Agent, isDropped: boolean): Token[] {
    if (agent.full) return list;
    const reach = agent.radius + TOKENS.radius + this.extraReach;
    const kept: Token[] = [];
    for (const t of list) {
      const locked = isDropped && t.droppedBy === agent.id && (t.lock ?? 0) > 0;
      if (agent.full || locked || Phaser.Math.Distance.Between(agent.x, agent.y, t.x, t.y) > reach) {
        kept.push(t);
        continue;
      }
      agent.carried += 1;
      bus.emit('tokenPicked', isDropped
        ? { agentId: agent.id, dropped: true, droppedBy: t.droppedBy }
        : { agentId: agent.id, dropped: false });
      if (agent.carried === AGENT.contextLimit) bus.emit('contextFull', { agentId: agent.id });
    }
    return kept;
  }

  private pull(list: Token[], agent: Agent, dt: number): void {
    for (const t of list) {
      const dx = agent.x - t.x;
      const dy = agent.y - t.y;
      const dist = Math.hypot(dx, dy);
      if (dist > POWERUPS.magnetRange || dist < 1) continue;
      const step = Math.min(dist, POWERUPS.magnetPull * dt);
      t.x += (dx / dist) * step;
      t.y += (dy / dist) * step;
    }
  }

  /** Random spot at least TOKENS.minSpawnDistanceFromAgent from every agent and not blocked. */
  private spawnPoint(agents: readonly Agent[]): Token {
    const m = TOKENS.spawnMargin;
    let best: Token = { x: ARENA.width / 2, y: ARENA.height / 2 };
    for (let i = 0; i < TOKENS.spawnAttempts; i++) {
      const p: Token = {
        x: Phaser.Math.FloatBetween(m, ARENA.width - m),
        y: Phaser.Math.FloatBetween(ARENA.hudHeight + m, ARENA.height - m),
      };
      best = p;
      if (this.blocked(p.x, p.y)) continue;
      const tooClose = agents.some(
        (a) => Phaser.Math.Distance.Between(a.x, a.y, p.x, p.y) < a.radius + TOKENS.minSpawnDistanceFromAgent,
      );
      if (!tooClose) return p;
    }
    return best;
  }
}
