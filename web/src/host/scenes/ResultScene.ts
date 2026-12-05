/* Result screen (Role C): outcome, progress, awards per agent, back to the lobby. */
import Phaser from 'phaser';
import { assignAwards, awardReason } from '../awards';
import { pickLine } from '../banter';
import { COLORS, ROUND, SCORING, UI } from '../game/config';
import { SCENES, type AgentResult, type RoundEndPayload } from '../game/types';
import { saveRound } from '../ui/leaderboard';
import { sfx } from '../ui/Sound';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const BAR = { x: 240, y: 190, width: 800, height: 26 } as const;
const CARD = { width: 260, height: 260, gap: 24, y: 250 } as const;

export class ResultScene extends Phaser.Scene {
  private remaining = 0;
  private openedAt = 0;
  private countdownText!: Phaser.GameObjects.Text;
  private leaving = false;

  constructor() {
    super(SCENES.result);
  }

  create(data: RoundEndPayload): void {
    this.remaining = ROUND.result;
    this.openedAt = this.time.now;
    this.leaving = false;

    const fraction = data.target > 0 ? data.progress / data.target : 0;
    const outcome = outcomeFor(fraction);

    this.add
      .text(640, 46, 'SPRINT REVIEW', { fontFamily: FONT, fontSize: '20px', color: COLORS.muted })
      .setOrigin(0.5);
    const title = this.add
      .text(640, 108, outcome.text, { fontFamily: FONT, fontSize: '60px', fontStyle: 'bold', color: outcome.color })
      .setOrigin(0.5)
      .setScale(0.5)
      .setAlpha(0);
    this.tweens.add({ targets: title, scale: 1, alpha: 1, duration: 500, ease: 'Back.Out' });

    this.drawProgress(fraction);
    sfx.result(fraction >= SCORING.knownIssuesAt);
    const rank = data.agents.length > 0 ? saveRound(Math.floor(fraction * 100), data.agents.map((a) => a.name)) : null;
    if (rank !== null) {
      const rankText = this.add
        .text(640, 548, rank === 1 ? "New #1 on today's leaderboard!" : `#${rank} on today's leaderboard`, {
          fontFamily: FONT,
          fontSize: '20px',
          fontStyle: 'bold',
          color: '#FCF84A',
        })
        .setOrigin(0.5);
      this.tweens.add({ targets: rankText, alpha: 0.4, duration: 600, yoyo: true, repeat: -1 });
    }
    this.drawAgents(data.agents);
    this.drawQuote(data.agents);

    this.countdownText = this.add
      .text(640, 690, '', { fontFamily: FONT, fontSize: '18px', color: COLORS.muted })
      .setOrigin(0.5);
    this.updateCountdown();

    this.input.keyboard?.on('keydown-SPACE', () => {
      if (this.time.now - this.openedAt >= UI.inputGuard * 1000) this.backToLobby();
    });
  }

  update(_time: number, deltaMs: number): void {
    if (this.leaving) return;
    this.remaining -= deltaMs / 1000;
    if (this.remaining <= 0) this.backToLobby();
    else this.updateCountdown();
  }

  private backToLobby(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start(SCENES.lobby);
  }

  private updateCountdown(): void {
    this.countdownText.setText(`Back to the lobby in ${Math.ceil(this.remaining)}… · SPACE to skip`);
  }

  private drawProgress(fraction: number): void {
    const g = this.add.graphics();
    g.fillStyle(0x2b2d30, 1);
    g.fillRoundedRect(BAR.x, BAR.y, BAR.width, BAR.height, BAR.height / 2);
    const target = Math.min(1, fraction) * BAR.width;
    const fill = this.add.graphics();
    const color = fraction >= SCORING.shippedAt ? 0x21d789 : fraction >= SCORING.knownIssuesAt ? 0x087cfa : 0xff318c;
    const state = { w: 0 };
    this.tweens.add({
      targets: state,
      w: target,
      duration: 900,
      ease: 'Cubic.Out',
      onUpdate: () => {
        fill.clear();
        if (state.w <= 0) return;
        fill.fillStyle(color, 1);
        fill.fillRoundedRect(BAR.x, BAR.y, Math.max(state.w, BAR.height), BAR.height, BAR.height / 2);
      },
    });

    const marks = this.add.graphics();
    marks.lineStyle(2, 0xdfe1e5, 0.7);
    for (const m of SCORING.milestones) {
      const x = BAR.x + Math.min(m.fraction, 1) * BAR.width;
      if (m.fraction < 1) marks.lineBetween(x, BAR.y - 4, x, BAR.y + BAR.height + 4);
      this.add
        .text(x, BAR.y - 6, m.name, { fontFamily: FONT, fontSize: '13px', color: COLORS.muted })
        .setOrigin(m.fraction >= 1 ? 1 : 0.5, 1);
    }

    const pct = Math.floor(fraction * 100);
    this.add
      .text(BAR.x + BAR.width + 16, BAR.y + BAR.height / 2, pct > 100 ? `Release +${pct - 100}%` : `${pct}%`, {
        fontFamily: FONT,
        fontSize: '22px',
        fontStyle: 'bold',
        color: COLORS.text,
      })
      .setOrigin(0, 0.5);
  }

  private drawAgents(agents: AgentResult[]): void {
    const awards = assignAwards(agents);
    const total = agents.length * CARD.width + (agents.length - 1) * CARD.gap;
    const left = 640 - total / 2;

    agents.forEach((agent, i) => {
      const x = left + i * (CARD.width + CARD.gap);
      const cx = x + CARD.width / 2;
      const color = Phaser.Display.Color.HexStringToColor(agent.color).color;
      const award = awards[agent.id];

      const card = this.add.container(0, 0);
      const g = this.add.graphics();
      g.fillStyle(0x2b2d30, 1);
      g.fillRoundedRect(x, CARD.y, CARD.width, CARD.height, 14);
      g.lineStyle(3, color, 1);
      g.strokeRoundedRect(x, CARD.y, CARD.width, CARD.height, 14);
      drawFace(g, cx, CARD.y + 50, 28, color);

      const name = this.add
        .text(cx, CARD.y + 100, agent.name, { fontFamily: FONT, fontSize: '22px', fontStyle: 'bold', color: COLORS.text })
        .setOrigin(0.5);
      const awardText = this.add
        .text(cx, CARD.y + 140, award, { fontFamily: FONT, fontSize: '24px', fontStyle: 'bold', color: agent.color })
        .setOrigin(0.5);
      const reason = this.add
        .text(cx, CARD.y + 170, awardReason(award, agent.stats), { fontFamily: FONT, fontSize: '15px', color: COLORS.text })
        .setOrigin(0.5);
      const s = agent.stats;
      const stats = this.add
        .text(
          cx,
          CARD.y + 218,
          `committed ${s.committed} · bugs ${s.bugsSquashed}\nfeatures ${s.featuresShipped} · dropped ${s.tokensDropped}`,
          { fontFamily: FONT, fontSize: '13px', color: COLORS.muted, align: 'center', lineSpacing: 4 },
        )
        .setOrigin(0.5);
      card.add([g, name, awardText, reason, stats]);

      card.setAlpha(0).setY(30);
      this.tweens.add({ targets: card, alpha: 1, y: 0, duration: 400, delay: 300 + i * 150, ease: 'Cubic.Out' });
    });
  }

  private drawQuote(agents: AgentResult[]): void {
    if (agents.length === 0) return;
    const speaker = Phaser.Utils.Array.GetRandom(agents);
    const line = pickLine('roundEnd');
    if (!line) return;
    this.add
      .text(640, 600, `${speaker.name}: “${line}”`, {
        fontFamily: FONT,
        fontSize: '22px',
        fontStyle: 'italic',
        color: speaker.color,
      })
      .setOrigin(0.5);
  }
}

function outcomeFor(fraction: number): { text: string; color: string } {
  if (fraction >= SCORING.shippedAt) return { text: 'Shipped!', color: '#21D789' };
  if (fraction >= SCORING.knownIssuesAt) return { text: 'Shipped with known issues', color: '#FCF84A' };
  return { text: 'Postponed to next sprint', color: '#FF318C' };
}

function drawFace(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, color: number): void {
  g.fillStyle(color, 1);
  g.fillCircle(x, y, r);
  g.fillStyle(0x1e1f22, 1);
  g.fillCircle(x - r * 0.33, y - r * 0.15, r * 0.14);
  g.fillCircle(x + r * 0.33, y - r * 0.15, r * 0.14);
  g.lineStyle(3, 0x1e1f22, 1);
  g.beginPath();
  g.arc(x, y + r * 0.12, r * 0.38, Phaser.Math.DegToRad(20), Phaser.Math.DegToRad(160));
  g.strokePath();
}
