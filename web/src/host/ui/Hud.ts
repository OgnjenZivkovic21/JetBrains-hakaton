/* HUD (Role C). Created by GameScene; driven only by bus events (progress, timer, ...). */
import Phaser from 'phaser';
import { ARENA, COLORS, ROUND, SCORING } from '../game/config';
import { onScene } from '../game/events';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const BAR = { x: 150, y: 22, width: 760, height: 20 } as const;
const DEPTH = 1000;

export class Hud {
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly percentText: Phaser.GameObjects.Text;
  private readonly timerText: Phaser.GameObjects.Text;
  private readonly kickoffText: Phaser.GameObjects.Text;
  private readonly warningText: Phaser.GameObjects.Text;
  private warningTween: Phaser.Tweens.Tween | null = null;
  private lastKickoffSecond = -1;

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

    this.drawBar(0, 1);

    onScene(scene, 'progress', ({ value, target }) => this.drawBar(value, target));
    onScene(scene, 'timer', ({ phase, remaining }) => {
      if (phase === 'kickoff') this.showKickoff(remaining);
      else this.showSprint(remaining);
    });
    onScene(scene, 'roundEnd', () => this.setWarning(false));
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
    this.kickoffText.setText(`Sprint starts in\n${second}…`).setVisible(true).setScale(1.25);
    this.scene.tweens.add({ targets: this.kickoffText, scale: 1, duration: 250, ease: 'Back.Out' });
  }

  private showSprint(remaining: number): void {
    if (this.kickoffText.visible) {
      this.kickoffText.setText('GO!').setScale(1.3);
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
