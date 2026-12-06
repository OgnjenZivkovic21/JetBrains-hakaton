/* Agent blob (Role B): movement, context size/speed, dash, invulnerability, power-ups, arena bounds. */
import Phaser from 'phaser';
import { AGENT, ARENA, AVATARS, BOUNDS, COLORS, DASH, POWERUPS, SINGULARITY, type Passive } from './config';
import type { AgentId, AgentInfo, AgentStats, AgentView, PowerUpKind, PvpStats } from './types';
import {
  agentTexture,
  avatarFor,
  avatarIconSize,
  avatarSpins,
  drawAvatar,
  drawAvatarDisc,
  hasAvatarIcon,
  type AvatarKind,
} from '../ui/avatars';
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
  /** Cooldown this dash started with (random per dash in the arena), for the cooldown ring. */
  private dashCooldownTotal: number = DASH.cooldown;
  /** Seconds of dash left (0 = not dashing). */
  dashTime = 0;
  /** Seconds of invulnerability left after a hit. */
  invulnerable = 0;

  // --- Singularity mode (unused in the co-op game) ---
  /** Show the HP bar and token count above the agent. */
  vitals = false;
  team: 0 | 1 = 0;
  hp: number = SINGULARITY.hp.max;
  /** Seconds since this agent last dealt or took a dash hit (HP regenerates after hp.regen.delay). */
  outOfCombat = 0;
  /** Knockback velocity (px/s), decays every frame. */
  knockX = 0;
  knockY = 0;
  /** Seconds left stunned in a hallucination field (no control). */
  stun = 0;
  /** Caught by a black hole and being dragged to its center: no control at all. */
  held = false;
  /** Joystick direction for the aim arrow, and whether the joystick is pushed. */
  aimX = 1;
  aimY = 0;
  aimActive = false;
  /** Seconds in which hallucination fields can't stun this agent again. */
  fieldImmune = 0;
  /** Singularity mode body: fixed size and speed, bounces off edges. */
  arena = false;
  /** Booth-TV text sizes for Singularity mode (bigger name, bold name). */
  useArenaText(): void {
    this.label.setFontSize(SINGULARITY.vitals.nameSize).setFontStyle('bold').setStroke('#1e1f22', 6);
    this.status.setFontSize(SINGULARITY.vitals.tokenSize).setStroke('#1e1f22', 4);
    this.redraw();
  }

  /** Team passive from the team's IDE (Singularity mode). */
  passive: Passive | null = null;
  /** Inertia rate for "move and slide" (1/s); 0 = direct control (co-op game). */
  slide = 0;
  /** Current velocity (px/s), used when slide > 0. */
  vx = 0;
  vy = 0;
  /** Seconds left in which dash hits are ignored. */
  hitImmunity = 0;
  /** Enemies already hit by the current dash. */
  readonly dashVictims = new Set<AgentId>();
  readonly pvp: PvpStats = { team: 0, committed: 0, spilled: 0, dashHits: 0, falls: 0 };

  /** Last non-zero movement direction (used for dashing). */
  private faceX = 1;
  private faceY = 0;
  private dashX = 1;
  private dashY = 0;

  private readonly root: Phaser.GameObjects.Container;
  private readonly body: Phaser.GameObjects.Graphics;
  /** Real logo icon on top of the disc (null: the mark is drawn into body). */
  private readonly icon: Phaser.GameObjects.Image | null = null;
  /** Holds the body; rotated to the squish axis and scaled for stretch and squish. */
  private readonly squash: Phaser.GameObjects.Container;
  /** Squish displacement (+ = stretched along squishAngle, - = squashed) and its spring velocity. */
  private squish = 0;
  private squishV = 0;
  private squishAngle = 0;
  /** Squash container rotation last frame, to keep the logo's own spin steady. */
  private lastSquashRot = 0;
  private readonly overlay: Phaser.GameObjects.Graphics;
  /** Arena look: ground shadow (under the ball), gloss (over it), dash trail (world space). */
  private readonly shadow: Phaser.GameObjects.Graphics;
  private readonly gloss: Phaser.GameObjects.Graphics;
  private readonly trail: Phaser.GameObjects.Graphics;
  private trailPoints: { x: number; y: number; age: number }[] = [];
  private clock = 0;
  private flashColor = 0xffffff;
  private flashTime = 0;
  private flashDur = 1;
  private readonly label: Phaser.GameObjects.Text;
  private readonly status: Phaser.GameObjects.Text;
  private readonly stunText: Phaser.GameObjects.Text;
  private stunTime = 0;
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
    this.shadow = scene.add.graphics();
    this.gloss = scene.add.graphics();
    this.trail = scene.add.graphics().setDepth(9);
    this.label = scene.add
      .text(0, 0, info.name, { fontFamily: 'monospace', fontSize: '14px', color: COLORS.text })
      .setOrigin(0.5, 0);
    this.status = scene.add
      .text(0, 0, '', { fontFamily: 'monospace', fontSize: '13px', color: COLORS.danger, fontStyle: 'bold' })
      .setOrigin(0.5, 1);
    this.stunText = scene.add
      .text(0, 0, 'HALLUCINATING', { fontFamily: 'monospace', fontSize: '11px', color: '#ffffff', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setVisible(false);
    this.squash = scene.add.container(0, 0, [this.body]);
    if (hasAvatarIcon(scene, this.avatar)) {
      this.icon = scene.add.image(0, 0, agentTexture(this.avatar));
      this.squash.add(this.icon);
    }
    this.root = scene.add
      .container(x, y, [this.shadow, this.squash, this.gloss, this.overlay, this.label, this.status, this.stunText])
      .setDepth(10);
    this.redraw();
  }

  get radius(): number {
    if (this.arena) return SINGULARITY.agent.radius;
    return AGENT.baseRadius + AGENT.radiusPerToken * this.carried;
  }

  /** Current walking speed (context slowdown and coffee). */
  get speed(): number {
    if (this.arena) return SINGULARITY.agent.speed * (this.passive?.speed ?? 1);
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
    // Singularity mode has no context limit: balls don't grow, and a cap silently blocked pickups.
    if (this.arena) return false;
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
    // Arena: a little random cooldown (1 s ± 0.15 s) so two players don't keep dashing in sync.
    this.dashCooldown = DASH.cooldown + (this.arena ? (Math.random() * 2 - 1) * DASH.cooldownJitter : 0);
    this.dashCooldownTotal = this.dashCooldown;
    this.dashVictims.clear();
    return true;
  }

  /** Moves by the input direction (dx, dy in -1..1) for dt seconds and clamps to the arena. */
  move(dx: number, dy: number, dt: number): void {
    const aimLen = Math.hypot(dx, dy);
    this.aimActive = aimLen > 0.1;
    if (this.aimActive) {
      this.aimX = dx / aimLen;
      this.aimY = dy / aimLen;
    }
    if (this.held) {
      // The black hole moves the ball; nothing else does.
      this.vx = this.vy = this.knockX = this.knockY = 0;
      this.dashTime = 0;
      return;
    }
    this.applyKnockback(dt);
    if (this.stun > 0) {
      // Stunned: no control, the ball just coasts to a stop.
      this.steer(0, 0, dt);
      return;
    }
    if (this.dashing) {
      const speed = this.speed * DASH.speedMultiplier;
      this.vx = this.dashX * speed;
      this.vy = this.dashY * speed;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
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
    // Being knocked back takes control away for a moment.
    const knock = Math.hypot(this.knockX, this.knockY);
    const K = SINGULARITY.knockback;
    const control = Math.max(K.minControl, 1 - knock / K.controlLossAt);
    const speed = this.speed * control;
    if (this.slide > 0) {
      this.steer(dx * speed, dy * speed, dt);
      return;
    }
    this.x += dx * speed * dt;
    this.y += dy * speed * dt;
    this.clampToArena();
  }

  /** Move and slide: velocity eases towards the target velocity, so the ball drifts a little. */
  private steer(tx: number, ty: number, dt: number): void {
    const k = this.slide > 0 ? 1 - Math.exp(-this.slide * dt) : 1;
    this.vx += (tx - this.vx) * k;
    this.vy += (ty - this.vy) * k;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.clampToArena();
  }

  /** Current dash direction (unit vector). */
  get dashDir(): { x: number; y: number } {
    return { x: this.dashX, y: this.dashY };
  }

  /** Adds a knockback impulse (px/s). */
  knock(vx: number, vy: number): void {
    this.knockX += vx;
    this.knockY += vy;
  }

  private applyKnockback(dt: number): void {
    if (this.knockX === 0 && this.knockY === 0) return;
    this.x += this.knockX * dt;
    this.y += this.knockY * dt;
    // Stop at the walls instead of sliding along them forever (arena mode bounces in clampToArena).
    const r = this.radius;
    if (!this.arena) {
      if (this.x <= r || this.x >= BOUNDS.width - r) this.knockX *= -0.3;
      if (this.y <= BOUNDS.top + r || this.y >= BOUNDS.height - r) this.knockY *= -0.3;
    }
    const decay = Math.exp(-SINGULARITY.knockback.friction * dt);
    this.knockX *= decay;
    this.knockY *= decay;
    if (Math.hypot(this.knockX, this.knockY) < 5) {
      this.knockX = 0;
      this.knockY = 0;
    }
  }

  /** Keeps the whole blob inside the arena (below the HUD strip). */
  clampToArena(): void {
    if (this.arena) {
      this.bounceWalls();
      return;
    }
    const r = this.radius;
    const x = Phaser.Math.Clamp(this.x, r, BOUNDS.width - r);
    const y = Phaser.Math.Clamp(this.y, BOUNDS.top + r, BOUNDS.height - r);
    // Slide along the wall: drop only the velocity component into it.
    if (x !== this.x) this.vx = 0;
    if (y !== this.y) this.vy = 0;
    this.x = x;
    this.y = y;
  }

  /** Arena mode: bounce off the edges, reflecting walking, knockback and dash velocity. */
  private bounceWalls(): void {
    const r = this.radius;
    const e = SINGULARITY.bounce.restitution;
    const walls: [number, number, boolean][] = [
      [1, 0, this.x < r],
      [-1, 0, this.x > BOUNDS.width - r],
      [0, 1, this.y < BOUNDS.top + r],
      [0, -1, this.y > BOUNDS.height - r],
    ];
    for (const [nx, ny, hit] of walls) {
      if (!hit) continue;
      // speed into the wall (positive when moving towards it)
      const into = -(this.vx * nx + this.vy * ny) - (this.knockX * nx + this.knockY * ny);
      if (nx !== 0) {
        this.x = nx > 0 ? r : BOUNDS.width - r;
        if (this.vx * nx < 0) this.vx = -this.vx * e;
        if (this.knockX * nx < 0) this.knockX = -this.knockX * e;
        if (this.dashX * nx < 0) this.dashX = -this.dashX;
      } else {
        this.y = ny > 0 ? BOUNDS.top + r : BOUNDS.height - r;
        if (this.vy * ny < 0) this.vy = -this.vy * e;
        if (this.knockY * ny < 0) this.knockY = -this.knockY * e;
        if (this.dashY * ny < 0) this.dashY = -this.dashY;
      }
      if (into > 40) this.impact(nx, ny, into);
    }
  }

  /** Squashes the ball along the impact normal (nx, ny); speed in px/s sets how much. */
  impact(nx: number, ny: number, speed: number): void {
    const Q = SINGULARITY.squish;
    const amount = Math.min(Q.impactMax, speed / Q.impactPerSpeed);
    if (amount < 0.03) return;
    this.squishAngle = Math.atan2(ny, nx);
    this.squish = -amount;
    this.squishV = 0;
  }

  /** Spring for stretch and squish; stretched along the dash while dashing. */
  private updateSquish(dt: number): void {
    const Q = SINGULARITY.squish;
    let target = 0;
    if (this.dashing) {
      target = Q.dashStretch;
      this.squishAngle = Math.atan2(this.dashY, this.dashX);
    }
    const acc = Q.stiffness * (target - this.squish) - Q.damping * this.squishV;
    this.squishV += acc * dt;
    this.squish += this.squishV * dt;
    this.squish = Phaser.Math.Clamp(this.squish, -0.5, 0.6);
  }

  /** Keeps speech bubbles above the HP bar and the stun indicator. */
  get bubbleLift(): number {
    if (!this.vitals) return 0;
    return SINGULARITY.vitals.gap + SINGULARITY.vitals.barHeight + (this.stun > 0 ? 26 : 4);
  }

  /** Stuns the agent for `seconds` (hallucination field). */
  stunFor(seconds: number): void {
    this.stun = seconds;
    this.stunTime = seconds;
    this.dashTime = 0;
  }

  /** Ticks timers (dash, cooldown, invulnerability, power-ups). */
  tick(dt: number): void {
    this.dashTime = Math.max(0, this.dashTime - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    this.stun = Math.max(0, this.stun - dt);
    this.fieldImmune = Math.max(0, this.fieldImmune - dt);
    this.hitImmunity = Math.max(0, this.hitImmunity - dt);
    if (this.arena) this.updateSquish(dt);
    for (const kind of Object.keys(this.powerups) as PowerUpKind[]) {
      this.powerups[kind] = Math.max(0, this.powerups[kind] - dt);
    }
  }

  /** Short colored flash over the ball (arena: red when hit, green while committing). */
  flash(color: number, seconds: number): void {
    this.flashColor = color;
    this.flashTime = seconds;
    this.flashDur = seconds;
  }

  /** Arena look that lives outside the overlay: dash trail in world space, gloss, shadow. */
  private renderArenaLook(dt: number, r: number): void {
    const L = SINGULARITY.ball;
    this.clock += dt;
    this.flashTime = Math.max(0, this.flashTime - dt);
    // Dash trail: fading copies of the ball along its path.
    for (const p of this.trailPoints) p.age += dt;
    this.trailPoints = this.trailPoints.filter((p) => p.age < L.trail.life);
    if (this.dashing) this.trailPoints.push({ x: this.x, y: this.y, age: 0 });
    const t = this.trail;
    t.clear();
    for (const p of this.trailPoints) {
      const k = 1 - p.age / L.trail.life;
      t.fillStyle(this.fill, L.trail.alpha * k);
      t.fillCircle(p.x, p.y, r * (0.7 + 0.3 * k));
    }
  }

  /** Syncs the display objects with the model. Call once per frame. */
  render(dt = 1 / 60): void {
    if (this.arena) this.renderArenaLook(dt, this.radius);
    this.root.setPosition(this.x, this.y);
    if (this.radius !== this.drawnRadius) this.redraw();
    // Stretch and squish: scale along squishAngle, keep the area (the logo inside still spins).
    const sx = 1 + this.squish;
    this.squash.setRotation(this.squishAngle).setScale(sx, 1 / sx);
    this.body.rotation -= this.squash.rotation - this.lastSquashRot;
    this.lastSquashRot = this.squash.rotation;
    // Logos spin while the agent moves, clockwise when heading right (the blob stays still).
    const moved = Math.hypot(this.x - this.lastX, this.y - this.lastY);
    const heading = this.x >= this.lastX ? 1 : -1;
    this.lastX = this.x;
    this.lastY = this.y;
    // Singularity mode keeps the logos upright; the co-op game spins them while moving.
    if (!this.arena && avatarSpins(this.avatar) && moved > 0.5) this.body.rotation += heading * moved * AVATARS.spinRate;
    this.icon?.setRotation(this.body.rotation);
    const blinking = this.invulnerable > 0 && Math.floor(this.invulnerable * AGENT.invulnerableBlinkRate) % 2 === 0;
    this.root.setAlpha(blinking ? 0.35 : 1);
    // Stunned: the ball shakes in place.
    if (this.stun > 0) {
      const a = SINGULARITY.fields.shake;
      this.root.setPosition(this.x + Phaser.Math.FloatBetween(-a, a), this.y + Phaser.Math.FloatBetween(-a, a));
    }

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

    if (this.vitals) {
      this.renderOrnaments(o, r);
      if (this.stun <= 0 && !this.held) this.renderAim(o, r);
      this.renderVitals(o, r);
      return;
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
    this.trail.destroy();
    this.root.destroy();
  }

  /** Arena: team glow ring, carried tokens orbiting the ball, hit / commit flash. */
  private renderOrnaments(o: Phaser.GameObjects.Graphics, r: number): void {
    const L = SINGULARITY.ball;
    o.lineStyle(L.glow.width, this.fill, L.glow.alpha);
    o.strokeCircle(0, 0, r + L.glow.width / 2);
    if (this.flashTime > 0) {
      const k = this.flashTime / this.flashDur;
      o.fillStyle(this.flashColor, 0.5 * k);
      o.fillCircle(0, 0, r);
      o.lineStyle(3, this.flashColor, k);
      o.strokeCircle(0, 0, r + 4 + (1 - k) * 14);
    }
    // One dot per carried token (up to max), evenly spread on a slowly turning orbit.
    const n = Math.min(this.carried, L.orbit.max);
    const orbit = r + L.orbit.gap;
    for (let i = 0; i < n; i++) {
      const a = this.clock * L.orbit.speed + (i / n) * Math.PI * 2;
      o.fillStyle(0x7ff5ff, 0.25);
      o.fillCircle(Math.cos(a) * orbit, Math.sin(a) * orbit, L.orbit.dot * 2);
      o.fillStyle(0x7ff5ff, 1);
      o.fillCircle(Math.cos(a) * orbit, Math.sin(a) * orbit, L.orbit.dot);
    }
  }

  /** Triangle just outside the ball, pointing where the joystick points (faint when released). */
  private renderAim(o: Phaser.GameObjects.Graphics, r: number): void {
    const A = SINGULARITY.aim;
    const ax = this.aimX;
    const ay = this.aimY;
    const px = -ay;
    const py = ax;
    const base = r + A.gap;
    const tip = base + A.length;
    o.fillStyle(this.fill, this.aimActive ? 1 : A.idleAlpha);
    o.fillTriangle(
      ax * tip, ay * tip,
      ax * base + px * A.width / 2, ay * base + py * A.width / 2,
      ax * base - px * A.width / 2, ay * base - py * A.width / 2,
    );
  }

  /** HP bar above the agent with the carried token count next to it. */
  private renderVitals(o: Phaser.GameObjects.Graphics, r: number): void {
    const V = SINGULARITY.vitals;
    const w = V.barWidth;
    const h = V.barHeight;
    const x = -w / 2 - 8;
    const y = -r - V.gap - h;
    const frac = Phaser.Math.Clamp(this.hp / SINGULARITY.hp.max, 0, 1);
    const color = frac > 0.6 ? 0x21d789 : frac > 0.3 ? 0xfcf84a : 0xff4d4d;
    o.fillStyle(0x000000, 0.6);
    o.fillRoundedRect(x - 1, y - 1, w + 2, h + 2, 3);
    o.fillStyle(color, 1);
    if (frac > 0) o.fillRoundedRect(x, y, Math.max(2, w * frac), h, 2);
    this.status.setText(String(this.carried));
    this.status.setColor(this.carried >= V.highlight ? '#7ff5ff' : COLORS.text);
    this.status.setOrigin(0, 0.5);
    this.status.setPosition(x + w + 5, y + h / 2);

    // Stun = hallucinating: glitch look matching the hallucination fields.
    this.stunText.setVisible(this.stun > 0);
    if (this.stun > 0) {
      const G = SINGULARITY.stunGlitch;
      const frame = Math.floor(this.stun * 20);
      const burst = (this.stun * G.burstRate) % 1 < G.burstShare;
      const split = G.split * (burst ? 2.5 : 1);

      // RGB-split ghosts of the ball's outline (magenta left, cyan right).
      o.lineStyle(3, 0xff2bd6, 0.85);
      o.strokeCircle(-split, 0, r + 1);
      o.lineStyle(3, 0x2bf0ff, 0.85);
      o.strokeCircle(split, 0, r + 1);

      // Horizontal glitch bars across the ball, jumping sideways.
      for (let i = 0; i < G.bars; i++) {
        const n = noise(frame * 7 + i * 31);
        if (!burst && n < 0.5) continue;
        const by = (noise(frame * 13 + i * 17) * 2 - 1) * r * 0.85;
        const half = Math.sqrt(Math.max(0, r * r - by * by));
        const shift = (noise(frame * 3 + i) - 0.5) * G.shift;
        o.fillStyle(n > 0.75 ? 0xff2bd6 : n > 0.5 ? 0x2bf0ff : 0x0b0618, 0.75);
        o.fillRect(-half + shift, by, half * 2, 2 + Math.floor(noise(i + frame) * 4));
      }

      // Noise pixels orbiting the top of the ball (instead of dizzy stars).
      const t = this.stun * 5;
      for (let i = 0; i < G.pixels; i++) {
        const a = t + (i * Math.PI * 2) / G.pixels;
        const px = Math.cos(a) * r * 0.8;
        const py2 = -r * 0.95 + Math.sin(a) * r * 0.25;
        const size = 3 + (i % 2) * 2;
        o.fillStyle(i % 2 ? 0x2bf0ff : 0xff2bd6, Math.sin(a) > 0 ? 1 : 0.5);
        o.fillRect(px - size / 2, py2 - size / 2, size, size);
      }

      // Pill: dark with an RGB-split rim and a draining bar.
      const pw = 104;
      const ph = 16;
      const py = y - ph - 6;
      const jx = burst ? (noise(frame * 5) - 0.5) * 6 : 0;
      o.fillStyle(0xff2bd6, 0.9);
      o.fillRoundedRect(-pw / 2 - 2 + jx, py, pw, ph, ph / 2);
      o.fillStyle(0x2bf0ff, 0.9);
      o.fillRoundedRect(-pw / 2 + 2 + jx, py, pw, ph, ph / 2);
      o.fillStyle(0x0b0618, 1);
      o.fillRoundedRect(-pw / 2 + jx, py, pw, ph, ph / 2);
      const left = this.stunTime > 0 ? this.stun / this.stunTime : 0;
      o.fillStyle(0xb345f1, 0.9);
      o.fillRoundedRect(-pw / 2 + 4 + jx, py + ph - 4, (pw - 8) * left, 2, 1);
      this.stunText.setPosition(jx, py + ph / 2 - 1);
      this.stunText.setShadow(burst ? -2 : -1, 0, '#ff2bd6', 0, false, true);
    }
  }

  /** Cooldown progress 0..1 (1 = ready), for the cooldown ring. */
  get dashCharge(): number {
    return Phaser.Math.Clamp(1 - this.dashCooldown / this.dashCooldownTotal, 0, 1);
  }

  private redraw(): void {
    const r = this.radius;
    this.drawnRadius = r;
    const g = this.body;
    g.clear();
    if (this.icon) {
      drawAvatarDisc(g, 0, 0, r, this.fill, this.arena ? SINGULARITY.ball.ring : 1);
      const size = avatarIconSize(this.avatar, r);
      this.icon.setDisplaySize(size, size);
    } else {
      drawAvatar(g, this.avatar, 0, 0, r, this.fill);
    }
    // Arena: ground shadow and a glassy highlight (top-left crescent).
    this.shadow.clear();
    this.gloss.clear();
    if (this.arena) {
      const S = SINGULARITY.ball;
      this.shadow.fillStyle(0x000000, S.shadow.alpha);
      this.shadow.fillEllipse(0, r * S.shadow.y, r * S.shadow.width, r * S.shadow.height);
      this.gloss.lineStyle(r * 0.1, 0xffffff, S.gloss.alpha);
      this.gloss.beginPath();
      this.gloss.arc(0, 0, r * 0.78, Math.PI * 1.08, Math.PI * 1.42);
      this.gloss.strokePath();
    }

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

/** Cheap deterministic noise in 0..1 (stun glitch). */
function noise(n: number): number {
  const v = Math.sin(n * 12.9898) * 43758.5453;
  return v - Math.floor(v);
}
