/* HUD (Role C). Created by GameScene; driven only by bus events (progress, timer, ...). */
import Phaser from 'phaser';
import { ARENA, COLORS, FX, ROUND, SCORING } from '../game/config';
import { onScene } from '../game/events';
import type { MilestoneName } from '../game/types';
import { sfx } from './Sound';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const BAR = { x: 150, y: 22, width: 760, height: 20 } as const;
const DEPTH = 1000;
const CONFETTI_KEY = 'hud-confetti';
const CONFETTI_COLORS = [0xff318c, 0x21d789, 0x087cfa, 0xfcf84a, 0x9775f8, 0xffffff];

const MILESTONE_BANNERS: Record<MilestoneName, { text: string; color: string }> = {
  MVP: { text: 'MVP reached!', color: '#FF318C' },
  Beta: { text: 'Beta reached!', color: '#087CFA' },
  Release: { text: 'Release! Ship it!', color: '#21D789' },
};

interface Banner {
  text: string;
  color: string;
}

export class Hud {
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly percentText: Phaser.GameObjects.Text;
  private readonly timerText: Phaser.GameObjects.Text;
  private readonly kickoffText: Phaser.GameObjects.Text;
  private readonly warningText: Phaser.GameObjects.Text;
  private warningTween: Phaser.Tweens.Tween | null = null;
  private lastKickoffSecond = -1;
  private readonly bannerQueue: Banner[] = [];
  private bannerBusy = false;
  private readonly bannerText: Phaser.GameObjects.Text;
  private readonly crunchEdges: Phaser.GameObjects.Graphics;
  private readonly confetti: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(private readonly scene: Phaser.Scene) {
    const strip = scene.add.graphics().setDepth(DEPTH);
    strip.fillStyle(0x2b2d30, 1);
    strip.fillRect(0, 0, ARENA.width, ARENA.hudHeight);
    strip.lineStyle(1, 0x3c3f41, 1);
    strip.lineBetween(0, ARENA.hudHeight, ARENA.width, ARENA.hudHeight);

    scene.add
      .text(16, ARENA.hudHeight / 2, 'PROJECT', { fontFamily: FONT, fontSize: '16px', fontStyle: 'bold', color: COLORS.muted })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH);

    this.bar = scene.add.graphics().setDepth(DEPTH);
    this.drawMilestoneLabels();

    this.percentText = scene.add
      .text(BAR.x + BAR.width + 16, ARENA.hudHeight / 2, '0%', {
        fontFamily: FONT,
        fontSize: '20px',
        fontStyle: 'bold',
        color: COLORS.text,
      })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH);

    this.timerText = scene.add
      .text(ARENA.width - 20, ARENA.hudHeight / 2, this.formatTime(ROUND.sprint), {
        fontFamily: FONT,
        fontSize: '30px',
        fontStyle: 'bold',
        color: COLORS.text,
      })
      .setOrigin(1, 0.5)
      .setDepth(DEPTH);

    this.kickoffText = scene.add
      .text(ARENA.width / 2, ARENA.height / 2, '', {
        fontFamily: FONT,
        fontSize: '56px',
        fontStyle: 'bold',
        color: COLORS.text,
        align: 'center',
        backgroundColor: 'rgba(30, 31, 34, 0.85)',
        padding: { x: 28, y: 14 },
      })
      .setOrigin(0.5)
      .setDepth(DEPTH + 1)
      .setVisible(false);

    this.warningText = scene.add
      .text(ARENA.width / 2, ARENA.hudHeight + 28, 'Commit before the deadline!', {
        fontFamily: FONT,
        fontSize: '24px',
        fontStyle: 'bold',
        color: COLORS.danger,
        stroke: '#1e1f22',
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH)
      .setVisible(false);

    this.bannerText = scene.add
      .text(ARENA.width / 2, 150, '', {
        fontFamily: FONT,
        fontSize: '40px',
        fontStyle: 'bold',
        color: COLORS.text,
        backgroundColor: 'rgba(30, 31, 34, 0.85)',
        padding: { x: 24, y: 10 },
      })
      .setOrigin(0.5)
      .setDepth(DEPTH + 2)
      .setVisible(false);

    this.crunchEdges = scene.add.graphics().setDepth(DEPTH - 1).setVisible(false);
    for (let i = 0; i < 6; i++) {
      this.crunchEdges.lineStyle(6, 0xff3b3b, 0.5 - i * 0.08);
      const inset = 3 + i * 6;
      this.crunchEdges.strokeRect(inset, ARENA.hudHeight + inset, ARENA.width - 2 * inset, ARENA.height - ARENA.hudHeight - 2 * inset);
    }

    if (!scene.textures.exists(CONFETTI_KEY)) {
      const tex = scene.make.graphics({ x: 0, y: 0 }, false);
      tex.fillStyle(0xffffff, 1);
      tex.fillRect(0, 0, 10, 5);
      tex.generateTexture(CONFETTI_KEY, 10, 5);
      tex.destroy();
    }
    this.confetti = scene.add
      .particles(0, 0, CONFETTI_KEY, {
        speed: { min: 200, max: 520 },
        angle: { min: 220, max: 320 },
        gravityY: 600,
        lifespan: 2200,
        rotate: { start: 0, end: 720 },
        scale: { min: 0.6, max: 1.2 },
        alpha: { start: 1, end: 0.2 },
        tint: CONFETTI_COLORS,
        emitting: false,
      })
      .setDepth(DEPTH + 1);

    this.drawBar(0, 1);

    onScene(scene, 'progress', ({ value, target }) => this.drawBar(value, target));
    onScene(scene, 'timer', ({ phase, remaining }) => {
      if (phase === 'kickoff') this.showKickoff(remaining);
      else this.showSprint(remaining);
    });
    onScene(scene, 'roundEnd', () => this.setWarning(false));

    onScene(scene, 'milestone', ({ name }) => {
      const b = MILESTONE_BANNERS[name];
      this.banner(b.text, b.color);
      this.burstConfetti(name === 'Release' ? FX.confettiRelease : FX.confettiMilestone);
      sfx.milestone();
    });
    onScene(scene, 'featureShipped', ({ name }) => {
      this.banner(`Shipped: ${name}!`, '#9775F8');
      sfx.shipped();
    });
    onScene(scene, 'codeReview', () => {
      this.banner('Reviewer requested changes!', '#FCF84A');
      sfx.review();
    });
    onScene(scene, 'crunch', () => {
      this.banner('Who scheduled this deadline? Commits x2', COLORS.danger);
      this.startCrunch();
      sfx.alarm();
    });

    onScene(scene, 'tokenPicked', () => sfx.pickup());
    onScene(scene, 'committed', ({ amount }) => {
      if (amount > 0) sfx.commit();
    });
    onScene(scene, 'contextFull', () => sfx.contextFull());
    onScene(scene, 'hit', () => sfx.hit());
    onScene(scene, 'squash', () => sfx.squash());
  }

  // ---------- banners, confetti, crunch ----------

  /** Queues a banner; banners are shown one after another. */
  banner(text: string, color: string): void {
    this.bannerQueue.push({ text, color });
    if (!this.bannerBusy) this.nextBanner();
  }

  private nextBanner(): void {
    const next = this.bannerQueue.shift();
    if (!next) {
      this.bannerBusy = false;
      return;
    }
    this.bannerBusy = true;
    const t = this.bannerText;
    t.setText(next.text).setColor(next.color).setVisible(true).setAlpha(0).setScale(0.6);
    this.scene.tweens.chain({
      targets: t,
      tweens: [
        { alpha: 1, scale: 1, duration: 220, ease: 'Back.Out' },
        { alpha: 1, duration: FX.bannerTime * 1000 },
        { alpha: 0, y: 130, duration: 250 },
      ],
      onComplete: () => {
        t.setVisible(false).setY(150);
        this.nextBanner();
      },
    });
  }

  private burstConfetti(count: number): void {
    const half = Math.ceil(count / 2);
    this.confetti.explode(half, ARENA.width * 0.25, ARENA.height);
    this.confetti.explode(count - half, ARENA.width * 0.75, ARENA.height);
  }

  private startCrunch(): void {
    this.crunchEdges.setVisible(true).setAlpha(0.2);
    this.scene.tweens.add({
      targets: this.crunchEdges,
      alpha: 1,
      duration: (FX.crunchPulse * 1000) / 2,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });
  }

  // ---------- progress ----------

  private drawBar(value: number, target: number): void {
    const fraction = target > 0 ? value / target : 0;
    const g = this.bar;
    g.clear();
    g.fillStyle(0x1e1f22, 1);
    g.fillRoundedRect(BAR.x, BAR.y, BAR.width, BAR.height, BAR.height / 2);

    const fillWidth = Math.min(1, fraction) * BAR.width;
    if (fillWidth > 0) {
      const color = fraction >= 1 ? 0x21d789 : fraction >= SCORING.knownIssuesAt ? 0x087cfa : 0xff318c;
      g.fillStyle(color, 1);
      g.fillRoundedRect(BAR.x, BAR.y, Math.max(fillWidth, BAR.height), BAR.height, BAR.height / 2);
    }

    g.lineStyle(2, 0xdfe1e5, 0.7);
    for (const m of SCORING.milestones) {
      if (m.fraction >= 1) continue;
      const x = BAR.x + m.fraction * BAR.width;
      g.lineBetween(x, BAR.y - 3, x, BAR.y + BAR.height + 3);
    }
    g.lineStyle(1, 0x3c3f41, 1);
    g.strokeRoundedRect(BAR.x, BAR.y, BAR.width, BAR.height, BAR.height / 2);

    const pct = Math.floor(fraction * 100);
    this.percentText.setText(pct > 100 ? `Release +${pct - 100}%` : `${pct}%`);
  }

  private drawMilestoneLabels(): void {
    for (const m of SCORING.milestones) {
      const x = BAR.x + Math.min(m.fraction, 1) * BAR.width;
      this.scene.add
        .text(x, BAR.y - 4, m.name, { fontFamily: FONT, fontSize: '11px', color: COLORS.muted })
        .setOrigin(m.fraction >= 1 ? 1 : 0.5, 1)
        .setDepth(DEPTH);
    }
  }

  // ---------- timer ----------

  private showKickoff(remaining: number): void {
    const second = Math.max(1, Math.ceil(remaining));
    this.timerText.setText(this.formatTime(ROUND.sprint));
    if (second === this.lastKickoffSecond) return;
    this.lastKickoffSecond = second;
    sfx.countdown(false);
    this.kickoffText.setText(`Sprint starts in\n${second}…`).setVisible(true).setScale(1.25);
    this.scene.tweens.add({ targets: this.kickoffText, scale: 1, duration: 250, ease: 'Back.Out' });
  }

  private showSprint(remaining: number): void {
    if (this.kickoffText.visible) {
      this.kickoffText.setText('GO!').setScale(1.3);
      sfx.countdown(true);
      this.scene.tweens.add({
        targets: this.kickoffText,
        scale: 1,
        alpha: 0,
        duration: 600,
        onComplete: () => this.kickoffText.setVisible(false).setAlpha(1),
      });
      this.lastKickoffSecond = -1;
    }
    this.timerText.setText(this.formatTime(remaining));
    this.timerText.setColor(remaining <= ROUND.crunchLast ? COLORS.danger : COLORS.text);
    this.setWarning(remaining > 0 && remaining <= ROUND.commitWarningLast);
  }

  private setWarning(on: boolean): void {
    if (on === this.warningText.visible) return;
    this.warningText.setVisible(on);
    this.warningTween?.stop();
    this.warningTween = null;
    if (on) {
      this.warningText.setAlpha(1);
      this.warningTween = this.scene.tweens.add({ targets: this.warningText, alpha: 0.35, duration: 450, yoyo: true, repeat: -1 });
    }
  }

  private formatTime(seconds: number): string {
    const s = Math.max(0, Math.ceil(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
