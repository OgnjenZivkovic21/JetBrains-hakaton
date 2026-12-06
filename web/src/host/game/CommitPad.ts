/*
 * Singularity mode: the one shared commit zone at the top center.
 * Agents inside drain their tokens into their team's score (1 token = 1 point).
 * If both teams have someone in the zone at once, it is a merge conflict: nobody commits
 * until one side is pushed out.
 *
 * Look (kept calm): soft halo, one solid rim, a few commit nodes slowly moving along an inner ring.
 * While someone commits: rim and shockwaves in the team's color and commit hashes rising beside the label.
 */
import Phaser from 'phaser';
import { TEAMS } from '../../shared/characters';
import { ARENA, SINGULARITY } from './config';
import type { Agent } from './Agent';

const P = SINGULARITY.pad;
const LOOK = P.look;
const GREEN = 0x21d789;
const RED = 0xff4d4d;
const MONO = '"JetBrains Mono", monospace';
const TEAM_COLORS = TEAMS.map((t) => Phaser.Display.Color.HexStringToColor(t.color).color);

interface Hash {
  text: Phaser.GameObjects.Text;
  life: number;
  x: number;
}

export class CommitPad {
  x: number = P.x;
  y: number = ARENA.hudHeight + P.yFromHud;
  readonly radius: number = P.radius;
  /** Where the zone moves next (shown as a dashed ghost while the move is announced), or null. */
  private next: { x: number; y: number } | null = null;
  /** Current task: name and committed / needed tokens (progress arc on the rim). */
  private task = { name: '', done: 0, need: 1 };
  conflict = false;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private readonly sub: Phaser.GameObjects.Text;
  private readonly conflictMarks: [Phaser.GameObjects.Text, Phaser.GameObjects.Text];
  private readonly hashes: Hash[] = [];
  private shocks: { r: number; color: number }[] = [];
  /** Fractional drain per agent, so any frame rate drains the right amount. */
  private readonly drainAcc = new Map<number, number>();
  private time = 0;
  private flash = 0;
  private spin = 0;
  private hashTimer = 0;
  private shockTimer = 0;
  /** Team that committed last (colors the flash and shockwaves). */
  private lastTeam: 0 | 1 | null = null;
  private committing = false;

  constructor(private readonly scene: Phaser.Scene) {
    this.gfx = scene.add.graphics().setDepth(1);
    this.label = scene.add
      .text(this.x, this.y - 6, '', { fontFamily: MONO, fontSize: '30px', fontStyle: 'bold', color: '#ffffff', align: 'center' })
      .setOrigin(0.5)
      .setShadow(0, 0, '#21d789', 14, false, true)
      .setDepth(2);
    this.sub = scene.add
      .text(this.x, this.y + 34, '', { fontFamily: MONO, fontSize: '20px', fontStyle: 'bold', color: '#8ff0c4', align: 'center' })
      .setOrigin(0.5)
      .setDepth(2);
    this.conflictMarks = [
      scene.add.text(this.x, this.y - 58, '<<<<<<< ours', { fontFamily: MONO, fontSize: '14px', color: '#ff9b9b' }),
      scene.add.text(this.x, this.y + 58, '>>>>>>> theirs', { fontFamily: MONO, fontSize: '14px', color: '#ff9b9b' }),
    ];
    for (const m of this.conflictMarks) m.setOrigin(0.5).setDepth(2).setVisible(false);
  }

  /** Shows the zone's task and its progress. */
  setTask(name: string, done: number, need: number): void {
    this.task = { name, done: Math.min(done, need), need: Math.max(1, need) };
  }

  /** Announces the next spot: a dashed ghost circle there, the zone blinks "moving". */
  announce(x: number, y: number): void {
    this.next = { x, y };
  }

  /** Moves the zone (and its texts) to (x, y). */
  moveTo(x: number, y: number): void {
    this.next = null;
    this.x = x;
    this.y = y;
    this.label.setPosition(x, y - 6);
    this.sub.setPosition(x, y + 34);
    this.conflictMarks[0].setPosition(x, y - 58);
    this.conflictMarks[1].setPosition(x, y + 58);
    for (const h of this.hashes) h.text.destroy();
    this.hashes.length = 0;
    this.shocks = [];
    this.flash = 0.4;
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
        this.flash = 0.25;
        this.lastTeam = agent.team;
        out.push({ agent, amount });
      }
    }
    this.committing = this.flash > 0 && !this.conflict;
    this.animate(dt);
    return out;
  }

  private animate(dt: number): void {
    const speed = this.conflict ? 0.2 : this.committing ? LOOK.commitSpin : 1;
    this.spin += LOOK.ringSpin * speed * dt;

    // Shockwaves while committing.
    this.shockTimer -= dt;
    if (this.committing && this.shockTimer <= 0) {
      this.shockTimer = LOOK.shockEvery;
      this.shocks.push({ r: this.radius * 0.4, color: this.teamColor() });
    }
    for (const s of this.shocks) s.r += LOOK.shockSpeed * dt;
    this.shocks = this.shocks.filter((s) => s.r < this.radius + LOOK.halo);

    // Commit hashes rising out of the zone (more of them while committing).
    this.hashTimer -= dt;
    if (this.committing && this.hashTimer <= 0 && this.hashes.length < LOOK.hashes) {
      this.hashTimer = LOOK.hashEvery;
      // left or right of the label, so the hashes never cross "COMMIT"
      const side = Math.random() < 0.5 ? -1 : 1;
      const x = this.x + side * this.radius * Phaser.Math.FloatBetween(0.5, 0.62);
      const text = this.scene.add
        .text(x, this.y + this.radius * 0.5, randomHash(), { fontFamily: MONO, fontSize: '12px', color: '#8ff0c4' })
        .setOrigin(0.5)
        .setDepth(1);
      if (this.committing && this.lastTeam !== null) text.setColor(TEAMS[this.lastTeam].color);
      this.hashes.push({ text, life: 0, x });
    }
    for (let i = this.hashes.length - 1; i >= 0; i--) {
      const h = this.hashes[i];
      h.life += dt;
      const rise = h.life * LOOK.hashRise;
      h.text.setPosition(h.x + Math.sin(h.life * 3 + h.x) * 4, this.y + this.radius * 0.5 - rise);
      const t = rise / this.radius;
      // fade out while passing the label's band, so the text stays readable
      const nearLabel = Math.min(1, Math.abs(h.text.y - this.y) / 34);
      h.text.setAlpha(Math.max(0, Math.min(1, t * 4, (1.1 - t) * 2)) * nearLabel * (this.conflict ? 0.15 : 0.4));
      if (t > 1.1) {
        h.text.destroy();
        this.hashes.splice(i, 1);
      }
    }
  }

  private teamColor(): number {
    return this.lastTeam === null ? GREEN : TEAM_COLORS[this.lastTeam];
  }

  render(): void {
    const g = this.gfx;
    g.clear();
    const R = this.radius;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);
    const blink = Math.floor(this.time * 8) % 2 === 0;
    const main = this.conflict ? RED : GREEN;
    const accent = this.committing ? this.teamColor() : main;

    // Halo: soft glow just outside the zone.
    for (let i = 3; i >= 1; i--) {
      const r = R + (LOOK.halo * i) / 3;
      g.fillStyle(accent, (0.03 + 0.015 * pulse) * (1 - i / 4));
      g.fillCircle(this.x, this.y, r);
    }

    // Body: dark core with a faint tint.
    g.fillStyle(0x0d1512, 0.8);
    g.fillCircle(this.x, this.y, R);
    g.fillStyle(main, (this.conflict && blink ? 0.12 : 0.06) + (this.flash > 0 ? 0.04 : 0));
    g.fillCircle(this.x, this.y, R);

    // Shockwaves while committing.
    for (const s of this.shocks) {
      const a = 1 - (s.r - R * 0.4) / (R * 0.6 + LOOK.halo);
      g.lineStyle(2, s.color, 0.5 * a);
      g.strokeCircle(this.x, this.y, s.r);
    }

    // Rim: one solid ring and a thin outer ring.
    g.lineStyle(4, accent, 0.75 + 0.2 * pulse);
    g.strokeCircle(this.x, this.y, R);
    g.lineStyle(1, accent, 0.35);
    g.strokeCircle(this.x, this.y, R + 9);

    // Task progress: a bright arc on the rim, filling clockwise from the top.
    const share = this.task.done / this.task.need;
    if (share > 0) {
      g.lineStyle(7, this.next ? 0xffffff : GREEN, 0.95);
      g.beginPath();
      g.arc(this.x, this.y, R + 4, -Math.PI / 2, -Math.PI / 2 + share * Math.PI * 2);
      g.strokePath();
    }

    // Git graph: a few commit nodes slowly travelling along an inner ring.
    const graph = R * 0.86;
    g.lineStyle(1.5, main, 0.3);
    g.strokeCircle(this.x, this.y, graph);
    for (let i = 0; i < LOOK.nodes; i++) {
      const a = this.spin + (i / LOOK.nodes) * Math.PI * 2;
      const nx = this.x + Math.cos(a) * graph;
      const ny = this.y + Math.sin(a) * graph;
      g.fillStyle(0x0d1512, 1);
      g.fillCircle(nx, ny, 5);
      g.lineStyle(2, i === 0 ? 0xffffff : main, 0.85);
      g.strokeCircle(nx, ny, 5);
    }

    // Next spot announced: dashed ghost there with a pulsing arrow line from the zone.
    if (this.next) {
      const n = this.next;
      const a = blink ? 0.9 : 0.45;
      const steps = 40;
      for (let i = 0; i < steps; i += 2) {
        const a0 = (i / steps) * Math.PI * 2 + this.time;
        const a1 = ((i + 1) / steps) * Math.PI * 2 + this.time;
        g.lineStyle(3, GREEN, a);
        g.beginPath();
        g.arc(n.x, n.y, R, a0, a1);
        g.strokePath();
      }
      g.fillStyle(GREEN, 0.06 + 0.05 * pulse);
      g.fillCircle(n.x, n.y, R);
      const dx = n.x - this.x;
      const dy = n.y - this.y;
      const d = Math.hypot(dx, dy) || 1;
      for (let s = R + 16; s < d - R - 10; s += 22) {
        g.fillStyle(GREEN, a * 0.8);
        g.fillCircle(this.x + (dx / d) * s, this.y + (dy / d) * s, 3);
      }
    }

    // Label.
    if (this.conflict) {
      this.label.setText('MERGE\nCONFLICT').setColor('#ff6b6b').setFontSize(26).setShadow(0, 0, '#ff4d4d', 16, false, true);
      this.label.setX(this.x + (blink ? 2 : -2));
      this.sub.setVisible(false);
      for (const m of this.conflictMarks) m.setVisible(true).setAlpha(blink ? 1 : 0.6);
    } else {
      this.label
        .setText('⎇ COMMIT')
        .setColor('#ffffff')
        .setFontSize(30)
        .setX(this.x)
        .setShadow(0, 0, Phaser.Display.Color.IntegerToColor(accent).rgba, 8, false, true);
      const t = this.task;
      this.sub
        .setVisible(true)
        .setText(this.next ? `✓ ${t.name}\nmoving…` : `${t.name}\n${t.done}/${t.need}`);
      for (const m of this.conflictMarks) m.setVisible(false);
    }
  }
}

function randomHash(): string {
  return Math.floor(Math.random() * 0xfffffff)
    .toString(16)
    .padStart(7, '0');
}
