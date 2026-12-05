/* Bugs (Role B, CLAUDE.md 2.5 and 2.6): spawning, chase/wander AI, hits and squashing. */
import Phaser from 'phaser';
import type { Agent } from './Agent';
import type { CommitZone } from './CommitZone';
import { ARENA, BUGS, COLORS } from './config';

interface Bug {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds until the wander direction changes. */
  turn: number;
  /** Seconds left of the bounce after hitting an agent (no chasing meanwhile). */
  bounce: number;
  gfx: Phaser.GameObjects.Graphics;
}

export interface BugCallbacks {
  /** A bug touched a vulnerable agent. */
  onHit(agent: Agent): void;
  /** A dashing agent squashed a bug. */
  onSquash(agent: Agent): void;
}

export class Bugs {
  private bugs: Bug[] = [];
  /** Seconds left until each squashed bug may be replaced. */
  private respawns: number[] = [];
  private wiggle = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly zone: CommitZone,
    private readonly cb: BugCallbacks,
  ) {}

  /** Allowed number of bugs at a given sprint time. */
  static allowed(elapsed: number): number {
    return Math.min(BUGS.maxCount, BUGS.startCount + Math.floor(elapsed / BUGS.addEvery));
  }

  update(dt: number, elapsed: number, agents: readonly Agent[]): void {
    this.wiggle += dt;
    this.respawns = this.respawns.map((t) => t - dt).filter((t) => t > 0);
    while (this.bugs.length + this.respawns.length < Bugs.allowed(elapsed)) this.spawn();

    for (const bug of this.bugs) this.steer(bug, dt, agents);
    for (const bug of this.bugs) this.move(bug, dt);
    this.collide(agents);
  }

  /** Bug positions (debug / bot playtests). */
  positions(): { x: number; y: number }[] {
    return this.bugs.map((b) => ({ x: b.x, y: b.y }));
  }

  render(): void {
    for (const bug of this.bugs) {
      bug.gfx.setPosition(bug.x, bug.y);
      bug.gfx.setRotation(Math.atan2(bug.vy, bug.vx) + Math.sin(this.wiggle * 18) * 0.15);
    }
  }

  private steer(bug: Bug, dt: number, agents: readonly Agent[]): void {
    if (bug.bounce > 0) {
      bug.bounce -= dt;
      return;
    }
    const target = this.nearestGreedy(bug, agents);
    if (target) {
      const dx = target.x - bug.x;
      const dy = target.y - bug.y;
      const d = Math.hypot(dx, dy) || 1;
      bug.vx = (dx / d) * BUGS.chaseSpeed;
      bug.vy = (dy / d) * BUGS.chaseSpeed;
      return;
    }
    bug.turn -= dt;
    const speed = Math.hypot(bug.vx, bug.vy);
    if (bug.turn <= 0 || Math.abs(speed - BUGS.wanderSpeed) > 1) {
      bug.turn = BUGS.wanderTurnEvery;
      const a = Math.random() * Math.PI * 2;
      bug.vx = Math.cos(a) * BUGS.wanderSpeed;
      bug.vy = Math.sin(a) * BUGS.wanderSpeed;
    }
  }

  /** Nearest agent carrying at least BUGS.chaseThreshold tokens, outside the safe zone. */
  private nearestGreedy(bug: Bug, agents: readonly Agent[]): Agent | undefined {
    let best: Agent | undefined;
    let bestDist = Infinity;
    for (const a of agents) {
      if (a.carried < BUGS.chaseThreshold) continue;
      const d = Phaser.Math.Distance.Between(bug.x, bug.y, a.x, a.y);
      if (d < bestDist) {
        bestDist = d;
        best = a;
      }
    }
    return best;
  }

  private move(bug: Bug, dt: number): void {
    const r = BUGS.radius;
    bug.x += bug.vx * dt;
    bug.y += bug.vy * dt;

    // Bounce off arena edges.
    const minY = ARENA.hudHeight + r;
    if (bug.x < r) { bug.x = r; bug.vx = Math.abs(bug.vx); }
    if (bug.x > ARENA.width - r) { bug.x = ARENA.width - r; bug.vx = -Math.abs(bug.vx); }
    if (bug.y < minY) { bug.y = minY; bug.vy = Math.abs(bug.vy); }
    if (bug.y > ARENA.height - r) { bug.y = ARENA.height - r; bug.vy = -Math.abs(bug.vy); }

    // The commit zone is a safe zone: push out and reflect.
    const dx = bug.x - this.zone.x;
    const dy = bug.y - this.zone.y;
    const d = Math.hypot(dx, dy) || 1;
    const minD = this.zone.radius + r;
    if (d < minD) {
      const nx = dx / d;
      const ny = dy / d;
      bug.x = this.zone.x + nx * minD;
      bug.y = this.zone.y + ny * minD;
      const dot = bug.vx * nx + bug.vy * ny;
      if (dot < 0) {
        bug.vx -= 2 * dot * nx;
        bug.vy -= 2 * dot * ny;
      }
    }
  }

  private collide(agents: readonly Agent[]): void {
    for (const agent of agents) {
      for (const bug of [...this.bugs]) {
        const d = Phaser.Math.Distance.Between(bug.x, bug.y, agent.x, agent.y);
        if (d > agent.radius + BUGS.radius) continue;
        if (agent.dashing) {
          this.squash(bug);
          this.cb.onSquash(agent);
        } else if (agent.vulnerable && !this.zone.contains(agent.x, agent.y)) {
          this.cb.onHit(agent);
          const nx = (bug.x - agent.x) / (d || 1);
          const ny = (bug.y - agent.y) / (d || 1);
          bug.vx = nx * BUGS.bounceSpeed;
          bug.vy = ny * BUGS.bounceSpeed;
          bug.bounce = BUGS.bounceTime;
        }
      }
    }
  }

  private squash(bug: Bug): void {
    this.bugs = this.bugs.filter((b) => b !== bug);
    this.respawns.push(BUGS.respawnDelay);
    bug.gfx.destroy();

    const splat = this.scene.add.graphics({ x: bug.x, y: bug.y }).setDepth(8);
    splat.fillStyle(COLORS.bug, 0.8);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
      const d = BUGS.radius * (0.6 + Math.random());
      splat.fillCircle(Math.cos(a) * d, Math.sin(a) * d, 3 + Math.random() * 4);
    }
    splat.fillCircle(0, 0, BUGS.radius * 0.8);
    this.scene.tweens.add({
      targets: splat,
      scale: 1.8,
      alpha: 0,
      duration: BUGS.splatTime * 1000,
      onComplete: () => splat.destroy(),
    });
  }

  /** New bug entering from a random arena edge, heading inwards. */
  private spawn(): void {
    const r = BUGS.radius;
    const top = ARENA.hudHeight + r;
    let x: number;
    let y: number;
    switch (Phaser.Math.Between(0, 3)) {
      case 0: x = Phaser.Math.FloatBetween(r, ARENA.width - r); y = top; break;
      case 1: x = Phaser.Math.FloatBetween(r, ARENA.width - r); y = ARENA.height - r; break;
      case 2: x = r; y = Phaser.Math.FloatBetween(top, ARENA.height - r); break;
      default: x = ARENA.width - r; y = Phaser.Math.FloatBetween(top, ARENA.height - r); break;
    }
    const cx = ARENA.width / 2 - x;
    const cy = (ARENA.height + ARENA.hudHeight) / 2 - y;
    const d = Math.hypot(cx, cy) || 1;
    this.bugs.push({
      x,
      y,
      vx: (cx / d) * BUGS.wanderSpeed,
      vy: (cy / d) * BUGS.wanderSpeed,
      turn: BUGS.wanderTurnEvery,
      bounce: 0,
      gfx: this.drawBug(x, y),
    });
  }

  /** Red beetle facing +x: body, head, legs, antennae. */
  private drawBug(x: number, y: number): Phaser.GameObjects.Graphics {
    const r = BUGS.radius;
    const g = this.scene.add.graphics({ x, y }).setDepth(9);
    g.lineStyle(2, COLORS.bug, 1);
    for (const sx of [-0.5, 0, 0.5]) {
      g.lineBetween(sx * r, -r * 0.6, sx * r - 3, -r * 1.15);
      g.lineBetween(sx * r, r * 0.6, sx * r - 3, r * 1.15);
    }
    g.lineBetween(r * 0.9, -r * 0.2, r * 1.4, -r * 0.6);
    g.lineBetween(r * 0.9, r * 0.2, r * 1.4, r * 0.6);
    g.fillStyle(COLORS.bug, 1);
    g.fillEllipse(0, 0, r * 2, r * 1.6);
    g.fillStyle(0x8a1c20, 1);
    g.fillCircle(r * 0.85, 0, r * 0.45);
    g.lineStyle(1.5, 0x8a1c20, 1);
    g.lineBetween(-r, 0, r * 0.5, 0);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(r * 1.0, -r * 0.18, 2);
    g.fillCircle(r * 1.0, r * 0.18, 2);
    return g;
  }
}
