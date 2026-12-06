/* Agent blob (Role B): movement, context size/speed, dash, invulnerability, power-ups, arena bounds. */
import Phaser from 'phaser';
import { AGENT, ARENA, AVATARS, COLORS, DASH, POWERUPS } from './config';
import type { AgentId, AgentInfo, AgentStats, AgentView, PowerUpKind } from './types';
import { avatarFor, avatarSpins, drawAvatar, type AvatarKind } from '../ui/avatars';
const POWERUP_ICONS: Record<PowerUpKind, string> = { coffee: '☕', tests: '🛡', magnet: '🧲' };

export class Agent implements AgentView {
  readonly id: AgentId;
  readonly name: string;
  readonly color: string;

  x: number;
  y: number;
  carried = 0;
  readonly powerups: Record<PowerUpKind, number> = { coffee: 0, tests: 0, magnet: 0 };
  readonly stats: AgentStats = { committed: 0, bugsSquashed: 0, featuresShipped: 0, tokensDropped: 0 };

  /** Seconds until dash is ready again (0 = ready). */
  dashCooldown = 0;
  /** Seconds of dash left (0 = not dashing). */
  dashTime = 0;
  /** Seconds of invulnerability left after a hit. */
  invulnerable = 0;

  /** Last non-zero movement direction (used for dashing). */
  private faceX = 1;
  private faceY = 0;
  private dashX = 1;
  private dashY = 0;

  private readonly root: Phaser.GameObjects.Container;
  private readonly body: Phaser.GameObjects.Graphics;
  private readonly overlay: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private readonly status: Phaser.GameObjects.Text;
  private readonly fill: number;
  private readonly avatar: AvatarKind;
  private drawnRadius = -1;
  /** Previous position, for spinning the logo while moving. */
  private lastX: number;
  private lastY: number;

  constructor(scene: Phaser.Scene, info: AgentInfo, x: number, y: number) {
    this.id = info.id;
    this.name = info.name;
    this.color = info.color;
    this.fill = Phaser.Display.Color.HexStringToColor(info.color).color;
    this.x = x;
    this.y = y;
    this.lastX = x;
    this.lastY = y;
    this.avatar = avatarFor(info.id);

    this.body = scene.add.graphics();
    this.overlay = scene.add.graphics();
    this.label = scene.add
      .text(0, 0, info.name, { fontFamily: 'monospace', fontSize: '14px', color: COLORS.text })
      .setOrigin(0.5, 0);
    this.status = scene.add
      .text(0, 0, '', { fontFamily: 'monospace', fontSize: '13px', color: COLORS.danger, fontStyle: 'bold' })
      .setOrigin(0.5, 1);
    this.root = scene.add.container(x, y, [this.body, this.overlay, this.label, this.status]).setDepth(10);
    this.redraw();
  }

  get radius(): number {
    return AGENT.baseRadius + AGENT.radiusPerToken * this.carried;
  }

  /** Current walking speed (context slowdown and coffee). */
  get speed(): number {
    const factor = Math.max(AGENT.minSpeedFactor, 1 - AGENT.slowPerToken * this.carried);
    const coffee = this.powerups.coffee > 0 ? POWERUPS.coffeeSpeed : 1;
    return AGENT.baseSpeed * factor * coffee;
  }

  get dashing(): boolean {
    return this.dashTime > 0;
  }

  get dashReady(): boolean {
    return this.dashCooldown <= 0;
  }

  get full(): boolean {
    return this.carried >= AGENT.contextLimit;
  }

  /** True if a bug touching this agent hurts it. */
  get vulnerable(): boolean {
    return this.invulnerable <= 0 && !this.dashing && this.powerups.tests <= 0;
  }

  /** Starts a dash in the given direction (or the facing direction). Returns false while on cooldown. */
  tryDash(dx: number, dy: number): boolean {
    if (!this.dashReady) return false;
    const len = Math.hypot(dx, dy);
    if (len > 0.1) {
      this.dashX = dx / len;
      this.dashY = dy / len;
    } else {
      this.dashX = this.faceX;
      this.dashY = this.faceY;
    }
    this.dashTime = DASH.duration;
    this.dashCooldown = DASH.cooldown;
    return true;
  }

  /** Moves by the input direction (dx, dy in -1..1) for dt seconds and clamps to the arena. */
  move(dx: number, dy: number, dt: number): void {
    if (this.dashing) {
      const speed = this.speed * DASH.speedMultiplier;
      this.x += this.dashX * speed * dt;
      this.y += this.dashY * speed * dt;
      this.clampToArena();
      return;
    }
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    if (len > 0.1) {
      this.faceX = dx / len;
      this.faceY = dy / len;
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

  /** Ticks timers (dash, cooldown, invulnerability, power-ups). */
  tick(dt: number): void {
    this.dashTime = Math.max(0, this.dashTime - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    for (const kind of Object.keys(this.powerups) as PowerUpKind[]) {
      this.powerups[kind] = Math.max(0, this.powerups[kind] - dt);
    }
  }

  /** Syncs the display objects with the model. Call once per frame. */
  render(): void {
    this.root.setPosition(this.x, this.y);
    if (this.radius !== this.drawnRadius) this.redraw();
    // Logos spin while the agent moves, clockwise when heading right (the blob stays still).
    const moved = Math.hypot(this.x - this.lastX, this.y - this.lastY);
    const heading = this.x >= this.lastX ? 1 : -1;
    this.lastX = this.x;
    this.lastY = this.y;
    if (avatarSpins(this.avatar) && moved > 0.5) this.body.rotation += heading * moved * AVATARS.spinRate;
    const blinking = this.invulnerable > 0 && Math.floor(this.invulnerable * AGENT.invulnerableBlinkRate) % 2 === 0;
    this.root.setAlpha(blinking ? 0.35 : 1);

    const r = this.radius;
    const o = this.overlay;
    o.clear();
    if (this.dashing) {
      o.lineStyle(4, 0xffffff, 0.8);
      o.strokeCircle(0, 0, r + 4);
    } else if (!this.dashReady) {
      // Cooldown ring: fills clockwise until the dash is ready.
      o.lineStyle(3, 0xffffff, 0.15);
      o.strokeCircle(0, 0, r + 6);
      o.lineStyle(3, 0xffffff, 0.7);
      o.beginPath();
      o.arc(0, 0, r + 6, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * this.dashCharge);
      o.strokePath();
    }
    if (this.powerups.tests > 0) {
      o.lineStyle(3, 0x7ff5ff, 0.9);
      o.strokeCircle(0, 0, r + 10);
    }
    if (this.powerups.magnet > 0) {
      o.lineStyle(1, 0x7ff5ff, 0.25);
      o.strokeCircle(0, 0, POWERUPS.magnetRange);
    }

    const icons = (Object.keys(this.powerups) as PowerUpKind[])
      .filter((k) => this.powerups[k] > 0)
      .map((k) => POWERUP_ICONS[k])
      .join(' ');
    this.status.setText(this.full ? `CONTEXT FULL ${icons}` : icons);
    this.status.setColor(this.full ? COLORS.danger : COLORS.text);
    this.status.setY(-r - 6);
  }

  destroy(): void {
    this.root.destroy();
  }

  /** Cooldown progress 0..1 (1 = ready), for the cooldown ring. */
  get dashCharge(): number {
    return 1 - this.dashCooldown / DASH.cooldown;
  }

  private redraw(): void {
    const r = this.radius;
    this.drawnRadius = r;
    const g = this.body;
    g.clear();
    drawAvatar(g, this.avatar, 0, 0, r, this.fill);

    this.label.setY(r + 4);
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
