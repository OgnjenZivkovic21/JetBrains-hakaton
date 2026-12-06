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

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const FEED = { x: ARENA.width - 80, y: ARENA.hudHeight + 12, line: 24, max: 5, ttl: 3.5 } as const;

export class ArenaHud {
  private readonly scores: [Phaser.GameObjects.Text, Phaser.GameObjects.Text];
  private readonly clock: Phaser.GameObjects.Text;
  private readonly center: Phaser.GameObjects.Text;
  private readonly conflictText: Phaser.GameObjects.Text;
  private readonly feed: { text: Phaser.GameObjects.Text; ttl: number }[] = [];
  private lastCount = -1;
  private warned = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly agentById: (id: AgentId) => AgentView | undefined,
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

    const label = (x: number, text: string, color: string, originX: number): void => {
      scene.add
        .text(x, ARENA.hudHeight / 2, text, { fontFamily: FONT, fontSize: '16px', fontStyle: 'bold', color })
        .setOrigin(originX, 0.5)
        .setDepth(1001);
    };
    label(24, TEAMS[0].name.toUpperCase(), TEAMS[0].color, 0);
    label(ARENA.width - 24, TEAMS[1].name.toUpperCase(), TEAMS[1].color, 1);
    const scoreStyle = { fontFamily: FONT, fontSize: '34px', fontStyle: 'bold', color: '#ffffff' };
    this.scores = [
      scene.add.text(ARENA.width / 2 - 110, ARENA.hudHeight / 2, '0', scoreStyle).setOrigin(1, 0.5).setDepth(1001),
      scene.add.text(ARENA.width / 2 + 110, ARENA.hudHeight / 2, '0', scoreStyle).setOrigin(0, 0.5).setDepth(1001),
    ];
    this.clock = scene.add
      .text(ARENA.width / 2, ARENA.hudHeight / 2, '1:00', { fontFamily: FONT, fontSize: '28px', fontStyle: 'bold', color: '#dfe1e5' })
      .setOrigin(0.5)
      .setDepth(1001);
    this.center = scene.add
      .text(ARENA.width / 2, ARENA.height / 2, '', { fontFamily: FONT, fontSize: '96px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5)
      .setDepth(1002)
      .setStroke('#1e1f22', 10);

    this.conflictText = scene.add
      .text(ARENA.width / 2, ARENA.hudHeight + SINGULARITY.pad.yFromHud + SINGULARITY.pad.radius + 24, 'MERGE CONFLICT! Push them out of the zone', {
        fontFamily: FONT,
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ff6b6b',
      })
      .setOrigin(0.5)
      .setDepth(1001)
      .setStroke('#1e1f22', 6)
      .setVisible(false);

    const onUpdate = (_t: number, deltaMs: number): void => this.update(deltaMs / 1000);
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, onUpdate);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off(Phaser.Scenes.Events.POST_UPDATE, onUpdate));

    onScene(scene, 'timer', ({ phase, remaining }) => this.onTimer(phase, remaining));
    onScene(scene, 'teamScore', ({ scores, team }) => {
      this.scores[0].setText(String(scores[0]));
      this.scores[1].setText(String(scores[1]));
      const text = this.scores[team];
      if (text.scale <= 1.05) scene.tweens.add({ targets: text, scale: { from: 1.35, to: 1 }, duration: 250, ease: 'Back.Out' });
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
      this.conflictText.setVisible(active);
      if (active) sfx.alarm();
    });
    onScene(scene, 'fieldStun', ({ agentId }) => {
      sfx.hit();
      this.push(`${this.nameOf(agentId)} is hallucinating`, '#c77dff');
    });
    onScene(scene, 'tokenPicked', () => sfx.pickup());
  }

  private nameOf(id: AgentId): string {
    const agent = this.agentById(id);
    if (!agent) return `#${id}`;
    const character = characterFor(id).name;
    return agent.name === character ? agent.name : `${agent.name} (${character})`;
  }

  private onTimer(phase: 'kickoff' | 'sprint', remaining: number): void {
    if (phase === 'kickoff') {
      const n = Math.ceil(remaining);
      if (n !== this.lastCount) {
        this.lastCount = n;
        this.center.setText(String(n)).setAlpha(1).setScale(1.4);
        this.scene.tweens.add({ targets: this.center, scale: 1, duration: 300 });
        sfx.countdown(false);
      }
      this.clock.setText('1:00');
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
    const last = remaining <= 10;
    this.clock.setColor(last ? '#ff5c5c' : '#dfe1e5');
    if (last && !this.warned) {
      this.warned = true;
      this.push('10 seconds left!', '#ff5c5c');
    }
  }

  private push(text: string, color: string): void {
    const t = this.scene.add
      .text(FEED.x, FEED.y, text, { fontFamily: FONT, fontSize: '15px', fontStyle: 'bold', color })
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
}
