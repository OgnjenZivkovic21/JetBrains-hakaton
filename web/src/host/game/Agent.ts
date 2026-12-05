/* Agent blob (Role B): movement, context size/speed, arena bounds. */
import Phaser from 'phaser';
import { AGENT, ARENA, COLORS, DASH } from './config';
import type { AgentId, AgentInfo, AgentStats, AgentView, PowerUpKind } from './types';

const FACE_COLOR = 0x1e1f22;

export class Agent implements AgentView {
  readonly id: AgentId;
  readonly name: string;
  readonly color: string;

  x: number;
  y: number;
  carried = 0;
  dashing = false;
  readonly powerups: Record<PowerUpKind, number> = { coffee: 0, tests: 0, magnet: 0 };
  readonly stats: AgentStats = { committed: 0, bugsSquashed: 0, featuresShipped: 0, tokensDropped: 0 };

  /** Seconds until dash is ready again (0 = ready). */
  dashCooldown = 0;
  /** Seconds of invulnerability left after a hit. */
  invulnerable = 0;

  /** Last non-zero movement direction (used for dashing without input). */
  private faceX = 1;
  private faceY = 0;

  private readonly root: Phaser.GameObjects.Container;
  private readonly body: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private readonly fill: number;
  private drawnRadius = -1;

  constructor(scene: Phaser.Scene, info: AgentInfo, x: number, y: number) {
    this.id = info.id;
    this.name = info.name;
    this.color = info.color;
    this.fill = Phaser.Display.Color.HexStringToColor(info.color).color;
    this.x = x;
    this.y = y;

    this.body = scene.add.graphics();
    this.label = scene.add
      .text(0, 0, info.name, { fontFamily: 'monospace', fontSize: '14px', color: COLORS.text })
      .setOrigin(0.5, 0);
    this.root = scene.add.container(x, y, [this.body, this.label]).setDepth(10);
    this.redraw();
  }

  get radius(): number {
    return AGENT.baseRadius + AGENT.radiusPerToken * this.carried;
  }

  get speed(): number {
    const factor = Math.max(AGENT.minSpeedFactor, 1 - AGENT.slowPerToken * this.carried);
    return AGENT.baseSpeed * factor;
  }

  get dashReady(): boolean {
    return this.dashCooldown <= 0;
  }

  /** Moves by the input direction (dx, dy in -1..1) for dt seconds and clamps to the arena. */
  move(dx: number, dy: number, dt: number): void {
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    if (len > 0.1) {
      this.faceX = dx / Math.max(len, 1e-6);
      this.faceY = dy / Math.max(len, 1e-6);
    }
    const speed = this.speed;
    this.x += dx * speed * dt;
    this.y += dy * speed * dt;
    this.clampToArena();
  }

  /** Keeps the whole blob inside the arena (below the HUD strip). */
  clampToArena(): void {
    const r = this.radius;
    this.x = Phaser.Math.Clamp(this.x, r, ARENA.width - r);
    this.y = Phaser.Math.Clamp(this.y, ARENA.hudHeight + r, ARENA.height - r);
  }

  /** Ticks timers (dash cooldown, invulnerability, power-ups). */
  tick(dt: number): void {
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    for (const kind of Object.keys(this.powerups) as PowerUpKind[]) {
      this.powerups[kind] = Math.max(0, this.powerups[kind] - dt);
    }
  }

  /** Syncs the display object with the model. Call once per frame. */
  render(): void {
    this.root.setPosition(this.x, this.y);
    if (this.radius !== this.drawnRadius) this.redraw();
    const blinking = this.invulnerable > 0 && Math.floor(this.invulnerable * AGENT.invulnerableBlinkRate) % 2 === 0;
    this.root.setAlpha(blinking ? 0.35 : 1);
  }

  destroy(): void {
    this.root.destroy();
  }

  private redraw(): void {
    const r = this.radius;
    this.drawnRadius = r;
    const g = this.body;
    g.clear();
    g.fillStyle(this.fill, 1);
    g.fillCircle(0, 0, r);
    g.lineStyle(2, 0xffffff, 0.35);
    g.strokeCircle(0, 0, r);

    // Face: two eyes and a smile, scaled with the blob.
    const eye = Math.max(2, r * 0.13);
    g.fillStyle(FACE_COLOR, 1);
    g.fillCircle(-r * 0.32, -r * 0.18, eye);
    g.fillCircle(r * 0.32, -r * 0.18, eye);
    g.lineStyle(Math.max(2, r * 0.08), FACE_COLOR, 1);
    g.beginPath();
    g.arc(0, r * 0.12, r * 0.35, Phaser.Math.DegToRad(20), Phaser.Math.DegToRad(160));
    g.strokePath();

    this.label.setY(r + 4);
  }

  /** Unit direction of the last movement (for dashing). */
  get facing(): { x: number; y: number } {
    return { x: this.faceX, y: this.faceY };
  }

  /** Cooldown progress 0..1 (1 = ready), for the cooldown ring. */
  get dashCharge(): number {
    return 1 - this.dashCooldown / DASH.cooldown;
  }
}

/** Spawn corner for a slot (1..4): TL, TR, BL, BR, ARENA.spawnInset from the edges. */
export function spawnPoint(id: AgentId): { x: number; y: number } {
  const i = (id - 1) % 4;
  const left = ARENA.spawnInset;
  const right = ARENA.width - ARENA.spawnInset;
  const top = ARENA.hudHeight + ARENA.spawnInset;
  const bottom = ARENA.height - ARENA.spawnInset;
  return { x: i % 2 === 0 ? left : right, y: i < 2 ? top : bottom };
}

/**
 * Pushes overlapping agents apart (no damage). Calls onCollide for each pair
 * that starts touching this frame.
 */
export function separateAgents(
  agents: readonly Agent[],
  touching: Set<string>,
  onCollide: (a: Agent, b: Agent) => void,
): void {
  for (let i = 0; i < agents.length; i++) {
    for (let j = i + 1; j < agents.length; j++) {
      const a = agents[i];
      const b = agents[j];
      const key = `${a.id}:${b.id}`;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      const overlap = a.radius + b.radius - dist;
      if (overlap <= 0) {
        touching.delete(key);
        continue;
      }
      if (dist < 1e-3) {
        dx = 1;
        dy = 0;
        dist = 1;
      }
      const nx = dx / dist;
      const ny = dy / dist;
      a.x -= (nx * overlap) / 2;
      a.y -= (ny * overlap) / 2;
      b.x += (nx * overlap) / 2;
      b.y += (ny * overlap) / 2;
      a.clampToArena();
      b.clampToArena();
      if (!touching.has(key)) {
        touching.add(key);
        onCollide(a, b);
      }
    }
  }
}
