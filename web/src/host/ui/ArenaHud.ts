/*
 * Singularity mode HUD: team scores and clock on the top strip, kickoff countdown,
 * a small event feed on the right, merge-conflict banner and sounds. Driven by bus events only.
 */
import Phaser from 'phaser';
import { ARENA, SINGULARITY } from '../game/config';
import { onScene } from '../game/events';
import type { AgentId, AgentView } from '../game/types';
import { characterFor, TEAMS, teamFor } from '../../shared/characters';
import { sfx } from './Sound';
import { TeamIntro } from './TeamIntro';
import { orbTexture } from './orb';
import { currentMatchup } from '../game/matchup';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const H = SINGULARITY.hud;
const FEED = { x: ARENA.width - 24, y: ARENA.hudHeight + 12, line: H.feedLine, max: 5, ttl: 3.5 } as const;
const TEAM_COLOR = TEAMS.map((t) => Phaser.Display.Color.HexStringToColor(t.color).color);

export class ArenaHud {
  private readonly scores: [Phaser.GameObjects.Text, Phaser.GameObjects.Text];
  private readonly clock: Phaser.GameObjects.Text;
  private readonly center: Phaser.GameObjects.Text;
  private readonly conflictText: Phaser.GameObjects.Text;
  private readonly feed: { text: Phaser.GameObjects.Text; ttl: number }[] = [];
  private lastCount = -1;
  /** Score shown in the HUD: grows when a committed orb lands, so it lags the real score a little. */
  private readonly shown: [number, number] = [0, 0];
  private warned = false;
  private readonly bar: Phaser.GameObjects.Graphics;
  /** Displayed pink share of the tug-of-war bar (eases to the real share). */
  private barShare = 0.5;
  private readonly edge: Phaser.GameObjects.Graphics;
  private conflict = false;
  private final = false;
  private lastTick = -1;
  private time = 0;
  private readonly conflictSub: Phaser.GameObjects.Text;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly agentById: (id: AgentId) => AgentView | undefined,
    /** World position -> screen position (the arena camera zooms; the HUD doesn't). */
    private readonly toScreen: (x: number, y: number) => { x: number; y: number } = (x, y) => ({ x, y }),
  ) {
    const strip = scene.add.graphics().setDepth(1000);
    strip.fillStyle(0x2b2d30, 1);
    strip.fillRect(0, 0, ARENA.width, ARENA.hudHeight);
    strip.lineStyle(1, 0x3c3f41, 1);
    strip.lineBetween(0, ARENA.hudHeight, ARENA.width, ARENA.hudHeight);
    // team color blocks
    strip.fillStyle(Phaser.Display.Color.HexStringToColor(TEAMS[0].color).color, 1);
    strip.fillRect(0, 0, 8, ARENA.hudHeight);
    strip.fillStyle(Phaser.Display.Color.HexStringToColor(TEAMS[1].color).color, 1);
    strip.fillRect(ARENA.width - 8, 0, 8, ARENA.hudHeight);

    // Team names (IDE projects) next to the corner logos; they appear when the intro logos land there.
    const teams = currentMatchup();
    const names = [0, 1].map((t) =>
      scene.add
        .text(t === 0 ? 62 : ARENA.width - 62, ARENA.hudHeight / 2, teams[t].team, {
          fontFamily: FONT,
          fontSize: '17px',
          fontStyle: 'bold',
          color: TEAMS[t].color,
        })
        .setOrigin(t === 0 ? 0 : 1, 0.5)
        .setDepth(1001)
        .setAlpha(0),
    );
    new TeamIntro(scene, teams, () => {
      scene.tweens.add({ targets: names, alpha: 1, duration: 250 });
    });
    const scoreStyle = (t: 0 | 1) => ({ fontFamily: FONT, fontSize: '38px', fontStyle: 'bold', color: TEAMS[t].color });
    this.scores = [
      scene.add.text(ARENA.width / 2 - 110, ARENA.hudHeight / 2 - 2, '0', scoreStyle(0)).setOrigin(1, 0.5).setDepth(1001),
      scene.add.text(ARENA.width / 2 + 110, ARENA.hudHeight / 2 - 2, '0', scoreStyle(1)).setOrigin(0, 0.5).setDepth(1001),
    ];
    for (const s of this.scores) s.setStroke('#1e1f22', 4);
    // Tug-of-war bar under the clock: pink share vs blue share of the points.
    this.bar = scene.add.graphics().setDepth(1001);
    this.clock = scene.add
      .text(ARENA.width / 2, ARENA.hudHeight / 2 - 4, '1:00', { fontFamily: FONT, fontSize: '28px', fontStyle: 'bold', color: '#dfe1e5' })
      .setOrigin(0.5)
      .setDepth(1001);
    this.center = scene.add
      .text(ARENA.width / 2, ARENA.height / 2, '', { fontFamily: FONT, fontSize: '96px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5)
      .setDepth(1002)
      .setStroke('#1e1f22', 10);

    // Merge conflict banner under the zone: big title + hint, above the balls.
    const bannerY = ARENA.hudHeight + SINGULARITY.pad.yFromHud + SINGULARITY.pad.radius + 40;
    this.conflictText = scene.add
      .text(ARENA.width / 2, bannerY, 'MERGE CONFLICT', { fontFamily: FONT, fontSize: '40px', fontStyle: 'bold', color: '#ff5c5c' })
      .setOrigin(0.5)
      .setDepth(1001)
      .setStroke('#1e1f22', 8)
      .setShadow(0, 0, '#ff4d4d', 18, false, true)
      .setVisible(false);
    this.conflictSub = scene.add
      .text(ARENA.width / 2, bannerY + 34, 'Push the other team out of the zone!', {
        fontFamily: FONT,
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffd0d0',
      })
      .setOrigin(0.5)
      .setDepth(1001)
      .setStroke('#1e1f22', 6)
      .setVisible(false);
    // Red glow on the screen edges (merge conflict, final seconds).
    this.edge = scene.add.graphics().setDepth(999);

    const onUpdate = (_t: number, deltaMs: number): void => this.update(deltaMs / 1000);
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, onUpdate);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off(Phaser.Scenes.Events.POST_UPDATE, onUpdate));

    onScene(scene, 'timer', ({ phase, remaining }) => this.onTimer(phase, remaining));
    onScene(scene, 'teamScore', ({ team, points, agentId }) => {
      const agent = this.agentById(agentId);
      for (let i = 0; i < points; i++) {
        if (agent) {
          const p = this.toScreen(agent.x, agent.y);
          this.flyOrb(team, p.x, p.y, i);
        }
        else this.landOrb(team);
      }
    });
    onScene(scene, 'committed', ({ agentId, amount }) => {
      sfx.commit();
      this.push(`+${amount}  ${this.nameOf(agentId)} committed`, TEAMS[teamFor(agentId)].color);
    });
    onScene(scene, 'dashHit', ({ attacker, victim, spilled }) => {
      sfx.squash();
      const loot = spilled > 0 ? `  (−${spilled} tokens)` : '';
      this.push(`${this.nameOf(attacker)} ⟶ ${this.nameOf(victim)}${loot}`, TEAMS[teamFor(attacker)].color);
    });
    onScene(scene, 'mergeConflict', ({ active }) => {
      this.conflict = active;
      this.conflictText.setVisible(active);
      this.conflictSub.setVisible(active);
      if (active) {
        sfx.alarm();
        this.scene.tweens.add({ targets: this.conflictText, scale: { from: 1.4, to: 1 }, duration: 250, ease: 'Back.Out' });
      }
    });
    onScene(scene, 'fieldStun', ({ agentId }) => {
      sfx.hit();
      this.push(`${this.nameOf(agentId)} is hallucinating`, '#c77dff');
    });
    onScene(scene, 'tokenPicked', () => sfx.pickup());
    onScene(scene, 'commitTask', ({ name, need, done }) => {
      if (done) {
        sfx.spawn();
        this.push(`✓ Shipped: ${name}! The commit zone moves`, '#21D789');
      } else {
        this.push(`New task: ${name} (${need} tokens)`, '#8ff0c4');
      }
    });
  }

  /** One committed token flies in an arc from (x, y) to its team's score and adds 1 when it lands. */
  private flyOrb(team: 0 | 1, x: number, y: number, index: number): void {
    const O = SINGULARITY.pad.orbs;
    const target = this.scores[team];
    const tx = team === 0 ? target.x - target.width / 2 : target.x + target.width / 2;
    const ty = target.y;
    const cx = (x + tx) / 2 + Phaser.Math.Between(-60, 60);
    const cy = Math.min(y, ty) - O.arc;
    const orb = this.scene.add
      .image(x, y, orbTexture(this.scene))
      .setTint(Phaser.Display.Color.HexStringToColor(TEAMS[team].color).color)
      .setDepth(1003);
    const state = { t: 0 };
    this.scene.tweens.add({
      targets: state,
      t: 1,
      duration: (O.flight + Math.random() * O.jitter) * 1000,
      delay: index * O.stagger * 1000,
      ease: 'Sine.In',
      onUpdate: () => {
        const t = state.t;
        const u = 1 - t;
        orb.setPosition(u * u * x + 2 * u * t * cx + t * t * tx, u * u * y + 2 * u * t * cy + t * t * ty);
        orb.setScale(1 - 0.35 * t);
      },
      onComplete: () => {
        orb.destroy();
        this.landOrb(team);
      },
    });
  }

  private landOrb(team: 0 | 1): void {
    this.shown[team] += 1;
    const text = this.scores[team];
    text.setText(String(this.shown[team]));
    if (text.scale <= 1.05) this.scene.tweens.add({ targets: text, scale: { from: 1.3, to: 1 }, duration: 200, ease: 'Back.Out' });
  }

  private nameOf(id: AgentId): string {
    const agent = this.agentById(id);
    if (!agent) return `#${id}`;
    const character = characterFor(id).name;
    return agent.name === character ? agent.name : `${agent.name} (${character})`;
  }

  private onTimer(phase: 'kickoff' | 'sprint', remaining: number): void {
    if (phase === 'kickoff') {
      // The team intro (TeamIntro) plays during the kickoff.
      this.lastCount = 1;
      this.clock.setText(`${Math.floor(SINGULARITY.round / 60)}:${String(SINGULARITY.round % 60).padStart(2, '0')}`);
      return;
    }
    if (this.lastCount !== 0) {
      this.lastCount = 0;
      this.center.setText('FIGHT!').setAlpha(1).setScale(1.3);
      this.scene.tweens.add({ targets: this.center, alpha: 0, scale: 1.6, delay: 500, duration: 500 });
      sfx.countdown(true);
    }
    const s = Math.max(0, Math.ceil(remaining));
    this.clock.setText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    const last = remaining <= H.finalSeconds && remaining > 0;
    this.final = last;
    this.clock.setColor(last ? '#ff5c5c' : '#dfe1e5');
    if (last && !this.warned) {
      this.warned = true;
      this.push(`${H.finalSeconds} seconds left!`, '#ff5c5c');
    }
    // Final seconds: the clock pulses and ticks once per second.
    if (last && s !== this.lastTick) {
      this.lastTick = s;
      sfx.countdown(false);
      this.scene.tweens.add({ targets: this.clock, scale: { from: 1.45, to: 1 }, duration: 380, ease: 'Quad.Out' });
    }
  }

  private push(text: string, color: string): void {
    const t = this.scene.add
      .text(FEED.x, FEED.y, text, { fontFamily: FONT, fontSize: `${H.feedSize}px`, fontStyle: 'bold', color })
      .setOrigin(1, 0)
      .setDepth(1001)
      .setStroke('#1e1f22', 5);
    this.feed.unshift({ text: t, ttl: FEED.ttl });
    while (this.feed.length > FEED.max) this.feed.pop()?.text.destroy();
    this.layout();
  }

  private layout(): void {
    this.feed.forEach((f, i) => f.text.setY(FEED.y + i * FEED.line));
  }

  private update(dt: number): void {
    this.time += dt;
    this.drawBar(dt);
    this.drawEdge();
    if (this.conflict) {
      const k = 0.5 + 0.5 * Math.sin(this.time * 10);
      this.conflictText.setAlpha(0.75 + 0.25 * k);
      this.conflictText.setX(ARENA.width / 2 + (Math.floor(this.time * 16) % 2 ? 2 : -2));
    }
    let changed = false;
    for (let i = this.feed.length - 1; i >= 0; i--) {
      const f = this.feed[i];
      f.ttl -= dt;
      f.text.setAlpha(Math.min(1, f.ttl / 0.6));
      if (f.ttl <= 0) {
        f.text.destroy();
        this.feed.splice(i, 1);
        changed = true;
      }
    }
    if (changed) this.layout();
  }

  /** Tug-of-war bar: pink grows from the left, blue from the right; eases towards the shown scores. */
  private drawBar(dt: number): void {
    const B = H.bar;
    const total = this.shown[0] + this.shown[1];
    const target = total === 0 ? 0.5 : this.shown[0] / total;
    this.barShare += (target - this.barShare) * Math.min(1, dt * 6);
    const x = ARENA.width / 2 - B.width / 2;
    const split = x + B.width * this.barShare;
    const g = this.bar;
    g.clear();
    g.fillStyle(0x000000, 0.5);
    g.fillRoundedRect(x - 2, B.y - 2, B.width + 4, B.height + 4, 4);
    g.fillStyle(TEAM_COLOR[0], 1);
    g.fillRect(x, B.y, split - x, B.height);
    g.fillStyle(TEAM_COLOR[1], 1);
    g.fillRect(split, B.y, x + B.width - split, B.height);
    g.fillStyle(0xffffff, 1);
    g.fillRect(split - 1.5, B.y - 3, 3, B.height + 6);
  }

  /** Red glow on the screen edges while in merge conflict or in the final seconds. */
  private drawEdge(): void {
    const g = this.edge;
    g.clear();
    if (!this.conflict && !this.final) return;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * (this.conflict ? 10 : 6));
    const strength = (this.conflict ? 0.22 : 0.16) * (0.5 + 0.5 * pulse);
    const W = ARENA.width;
    const top = ARENA.hudHeight;
    const Hh = ARENA.height - top;
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      const w = (H.edgeGlow * (steps - i)) / steps;
      g.fillStyle(0xff3030, strength / steps);
      g.fillRect(0, top, w, Hh);
      g.fillRect(W - w, top, w, Hh);
      g.fillRect(0, ARENA.height - w, W, w);
      g.fillRect(0, top, W, w);
    }
  }
}
