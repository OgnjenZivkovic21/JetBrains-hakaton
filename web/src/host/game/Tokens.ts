/* Floor tokens and dropped tokens (Role B, CLAUDE.md 2.3 and 2.5). */
import Phaser from 'phaser';
import type { Agent } from './Agent';
import { AGENT, BOUNDS, COLORS, DROPPED, POWERUPS, TOKENS } from './config';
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
  /** Scattered tokens: start point and flight time left / total; nobody can pick them up until they land. */
  fromX?: number;
  fromY?: number;
  flight?: number;
  flightTotal?: number;
}

export class Tokens {
  private floor: Token[] = [];
  private dropped: Token[] = [];
  private readonly gfx: Phaser.GameObjects.Graphics;
  private pulse = 0;
  /** Extra pickup range beyond the agent's radius (Singularity mode). */
  extraReach = 0;
  /** Arena: draw tokens as "AI" chips of this core radius instead of plain dots (null = dots). */
  chipRadius: number | null = null;
  private readonly chips: Phaser.GameObjects.Image[] = [];
  /** Seconds the dropper can't pick its own dropped tokens back up (0 = anyone, anytime). */
  ownerLock: number = DROPPED.ownerLock;

  /**
   * @param blocked returns true where tokens must not spawn (e.g. inside the commit zone).
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly blocked: (x: number, y: number) => boolean,
  ) {
    this.gfx = scene.add.graphics().setDepth(5);
  }

  /** Tokens kept on the floor (Singularity mode: more, for its bigger arena). */
  floorCount: number = TOKENS.floorCount;

  /** Fills the floor up to floorCount. */
  fill(agents: readonly Agent[]): void {
    while (this.floor.length < this.floorCount) this.floor.push(this.spawnPoint(agents));
  }

  /** Scatters `count` dropped tokens around (x, y), within `scatter` px. */
  drop(x: number, y: number, count: number, droppedBy: AgentId, scatter: number = DROPPED.scatterRadius): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * scatter;
      this.dropped.push({
        x: Phaser.Math.Clamp(x + Math.cos(angle) * dist, TOKENS.radius, BOUNDS.width - TOKENS.radius),
        y: Phaser.Math.Clamp(y + Math.sin(angle) * dist, BOUNDS.top + TOKENS.radius, BOUNDS.height - TOKENS.radius),
        droppedBy,
        ttl: DROPPED.lifetime,
        lock: this.ownerLock,
      });
    }
  }

  /**
   * Bursts `count` tokens out of (x, y): they fly out to a ring between minDist and maxDist
   * in all directions and can be picked up by anyone once they land.
   */
  scatter(x: number, y: number, count: number, droppedBy: AgentId, minDist: number, maxDist: number, flight: number): void {
    const offset = Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      // evenly spread around the circle, with some jitter
      const angle = offset + (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.6;
      const dist = minDist + Math.random() * (maxDist - minDist);
      this.dropped.push({
        x: Phaser.Math.Clamp(x + Math.cos(angle) * dist, TOKENS.radius, BOUNDS.width - TOKENS.radius),
        y: Phaser.Math.Clamp(y + Math.sin(angle) * dist, BOUNDS.top + TOKENS.radius, BOUNDS.height - TOKENS.radius),
        droppedBy,
        ttl: DROPPED.lifetime,
        lock: 0,
        fromX: x,
        fromY: y,
        flight: flight * (0.8 + Math.random() * 0.4),
        flightTotal: flight,
      });
    }
  }

  /** Magnet pull, pickups, dropped token expiry, floor respawn. */
  update(dt: number, agents: readonly Agent[]): void {
    this.pulse += dt;

    for (const t of this.dropped) {
      t.ttl = (t.ttl ?? 0) - dt;
      t.lock = Math.max(0, (t.lock ?? 0) - dt);
      t.flight = Math.max(0, (t.flight ?? 0) - dt);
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

  /** Drops tokens that now sit in a blocked area (the zone moved) and refills the floor elsewhere. */
  evict(agents: readonly Agent[]): void {
    this.floor = this.floor.filter((t) => !this.blocked(t.x, t.y));
    this.dropped = this.dropped.filter((t) => !this.blocked(t.x, t.y));
    this.fill(agents);
  }

  /** Positions of all tokens on the floor (debug / bot playtests). */
  positions(): { x: number; y: number }[] {
    return [...this.floor, ...this.dropped].map((t) => ({ x: t.x, y: t.y }));
  }

  render(): void {
    const g = this.gfx;
    g.clear();
    if (this.chipRadius !== null) {
      this.renderChips();
      return;
    }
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
      const { x, y } = this.shownAt(t);
      g.fillStyle(COLORS.droppedToken, glow * alpha);
      g.fillCircle(x, y, TOKENS.radius * 2);
      g.fillStyle(COLORS.droppedToken, alpha);
      g.fillCircle(x, y, TOKENS.radius);
    }
  }

  /** Arena look: one pooled "AI" chip image per token, cyan on the floor, orange when dropped. */
  private renderChips(): void {
    const key = chipTexture(this.scene);
    const size = (this.chipRadius ?? TOKENS.radius) * (CHIP / CHIP_CORE);
    const list: { x: number; y: number; tint: number; alpha: number }[] = [];
    for (const t of this.floor) list.push({ x: t.x, y: t.y, tint: COLORS.token, alpha: 1 });
    for (const t of this.dropped) {
      const ttl = t.ttl ?? 0;
      const { x, y } = this.shownAt(t);
      list.push({ x, y, tint: COLORS.droppedToken, alpha: ttl < 2 && Math.floor(ttl * 8) % 2 === 0 ? 0.3 : 1 });
    }
    while (this.chips.length < list.length) this.chips.push(this.scene.add.image(0, 0, key).setDepth(5));
    const bob = 1 + 0.06 * Math.sin(this.pulse * 4);
    this.chips.forEach((chip, i) => {
      const t = list[i];
      if (!t) {
        chip.setVisible(false);
        return;
      }
      chip.setVisible(true).setPosition(t.x, t.y).setTint(t.tint).setAlpha(t.alpha).setDisplaySize(size * bob, size * bob);
    });
  }

  /** Where a token is drawn: in flight it eases out from its start point (with a small hop). */
  private shownAt(t: Token): { x: number; y: number } {
    if (!t.flight || !t.flightTotal || t.fromX === undefined || t.fromY === undefined) return t;
    const p = 1 - Math.min(1, t.flight / t.flightTotal);
    const e = 1 - (1 - p) * (1 - p);
    return {
      x: t.fromX + (t.x - t.fromX) * e,
      y: t.fromY + (t.y - t.fromY) * e - Math.sin(p * Math.PI) * 18,
    };
  }

  private pickup(list: Token[], agent: Agent, isDropped: boolean): Token[] {
    if (agent.full) return list;
    const reach = agent.radius + TOKENS.radius + this.extraReach + (agent.passive?.pickup ?? 0);
    const kept: Token[] = [];
    for (const t of list) {
      const locked = isDropped && ((t.droppedBy === agent.id && (t.lock ?? 0) > 0) || (t.flight ?? 0) > 0);
      if (agent.full || locked || Phaser.Math.Distance.Between(agent.x, agent.y, t.x, t.y) > reach) {
        kept.push(t);
        continue;
      }
      agent.carried += 1;
      bus.emit('tokenPicked', isDropped
        ? { agentId: agent.id, dropped: true, droppedBy: t.droppedBy }
        : { agentId: agent.id, dropped: false });
      if (agent.carried === AGENT.contextLimit && agent.full) bus.emit('contextFull', { agentId: agent.id });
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
    let best: Token = { x: BOUNDS.width / 2, y: BOUNDS.height / 2 };
    for (let i = 0; i < TOKENS.spawnAttempts; i++) {
      const p: Token = {
        x: Phaser.Math.FloatBetween(m, BOUNDS.width - m),
        y: Phaser.Math.FloatBetween(BOUNDS.top + m, BOUNDS.height - m),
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

/** Chip texture: soft glow ring + white core with dark "AI" letters (tinted per token). */
const CHIP = 48;
const CHIP_CORE = 15;
function chipTexture(scene: Phaser.Scene): string {
  const key = 'token-ai';
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, CHIP * 2, CHIP * 2);
  if (!tex) return key;
  const ctx = tex.getContext();
  const c = CHIP;
  const glow = ctx.createRadialGradient(c, c, CHIP_CORE * 2, c, c, c);
  glow.addColorStop(0, 'rgba(255,255,255,0.35)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, c * 2, c * 2);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(c, c, CHIP_CORE * 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#12161c';
  ctx.font = `800 ${CHIP_CORE * 1.55}px "Inter", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AI', c, c + 1.5);
  tex.refresh();
  return key;
}
