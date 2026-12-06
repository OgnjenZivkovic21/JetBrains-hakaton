/* Singularity mode result: winning team, team scores, one card per agent with its award. */
import Phaser from 'phaser';
import { arenaAwardReason } from '../arenaAwards';
import { pickLine } from '../banter';
import { COLORS, SINGULARITY, UI } from '../game/config';
import { SCENES, type AgentResult, type RoundEndPayload } from '../game/types';
import { saveArenaRound } from '../ui/arenaBest';
import { sfx } from '../ui/Sound';
import { addAvatar, avatarFor } from '../ui/avatars';
import { currentMatchup, ideTexture } from '../game/matchup';
import { characterFor, TEAMS, teamFor } from '../../shared/characters';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const CARD = { width: 188, height: 230, gap: 14, y: 300 } as const;

export class ArenaResultScene extends Phaser.Scene {
  private remaining = 0;
  private openedAt = 0;
  private leaving = false;
  private countdownText!: Phaser.GameObjects.Text;

  constructor() {
    super(SCENES.arenaResult);
  }

  create(data: RoundEndPayload): void {
    this.remaining = SINGULARITY.result;
    this.openedAt = this.time.now;
    this.leaving = false;
    const teams = data.teams ?? { scores: [0, 0] as [number, number], winner: null };

    const secret = teams.secret;
    this.add
      .text(640, 40, secret ? 'SECRET ENDING UNLOCKED' : 'AIR ARENA · ROUND OVER', {
        fontFamily: FONT,
        fontSize: '20px',
        color: secret ? '#ff8bea' : COLORS.muted,
      })
      .setOrigin(0.5);
    const winner = teams.winner;
    const ides = currentMatchup();
    const titleText = secret ? 'DEVELOPER DEFEATED' : winner === null ? 'MERGE CONFLICT: DRAW' : `${ides[winner].team.toUpperCase()} WINS!`;
    const title = this.add
      .text(640, 104, titleText, {
        fontFamily: FONT,
        fontSize: '60px',
        fontStyle: 'bold',
        color: secret ? '#ffffff' : winner === null ? '#FCF84A' : TEAMS[winner].color,
      })
      .setOrigin(0.5)
      .setScale(0.5)
      .setAlpha(0);
    this.tweens.add({ targets: title, scale: 1, alpha: 1, duration: 500, ease: 'Back.Out' });
    if (secret) {
      // Glitch title, like the hallucination fields: RGB split that jumps now and then.
      title.setShadow(-4, 0, '#ff2bd6', 0, false, true);
      this.time.addEvent({
        delay: 90,
        loop: true,
        callback: () => {
          const burst = Math.random() < 0.25;
          title.setShadow(burst ? -9 : -4, 0, Math.random() < 0.5 ? '#ff2bd6' : '#2bf0ff', 0, false, true);
          title.setX(640 + (burst ? Phaser.Math.Between(-6, 6) : 0));
        },
      });
    }
    sfx.result(true);

    // Score line: [logo] INTELLIJ PROJECT 12 : 9 CLION PROJECT [logo]
    const score = (x: number, team: 0 | 1, originX: number): void => {
      const text = this.add
        .text(x, 190, `${ides[team].team}  ${teams.scores[team]}`.toUpperCase(), {
          fontFamily: FONT,
          fontSize: '32px',
          fontStyle: 'bold',
          color: TEAMS[team].color,
        })
        .setOrigin(originX, 0.5);
      const logoX = team === 0 ? x - text.width - 34 : x + text.width + 34;
      this.add.image(logoX, 190, ideTexture(ides[team].key)).setDisplaySize(48, 48);
    };
    score(610, 0, 1);
    this.add.text(640, 190, ':', { fontFamily: FONT, fontSize: '36px', fontStyle: 'bold', color: COLORS.text }).setOrigin(0.5);
    score(670, 1, 0);
    this.add
      .text(
        640,
        240,
        secret && winner !== null
          ? `${secret.name} hallucinated ${secret.falls} times and broke the developer. ${ides[winner].team} wins.`
          : '1 committed token = 1 point',
        {
          fontFamily: FONT,
          fontSize: secret ? '18px' : '15px',
          color: secret ? '#ff8bea' : COLORS.muted,
        },
      )
      .setOrigin(0.5);

    if (winner !== null && !secret && saveArenaRound(playerNames(data.agents.filter((a) => a.pvp?.team === winner).map((a) => a.name)), teams.scores[winner])) {
      const best = this.add
        .text(640, 560, "New best round of the day!", { fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#FCF84A' })
        .setOrigin(0.5);
      this.tweens.add({ targets: best, alpha: 0.4, duration: 600, yoyo: true, repeat: -1 });
    }
    this.drawAgents(data.agents, data.awards ?? {});
    this.drawQuote(data.agents);

    this.countdownText = this.add.text(640, 690, '', { fontFamily: FONT, fontSize: '18px', color: COLORS.muted }).setOrigin(0.5);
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

  private drawAgents(agents: AgentResult[], awards: Record<number, string>): void {
    // Team Pink first, then Team Blue.
    const sorted = [...agents].sort((a, b) => teamFor(a.id) - teamFor(b.id) || a.id - b.id);
    const total = sorted.length * CARD.width + (sorted.length - 1) * CARD.gap;
    const left = 640 - total / 2;
    sorted.forEach((agent, i) => {
      const x = left + i * (CARD.width + CARD.gap);
      const cx = x + CARD.width / 2;
      const color = Phaser.Display.Color.HexStringToColor(agent.color).color;
      const award = awards[agent.id] ?? 'Team Player';
      const p = agent.pvp;

      const card = this.add.container(0, 0);
      const g = this.add.graphics();
      g.fillStyle(0x2b2d30, 1);
      g.fillRoundedRect(x, CARD.y, CARD.width, CARD.height, 14);
      g.lineStyle(3, color, 1);
      g.strokeRoundedRect(x, CARD.y, CARD.width, CARD.height, 14);

      const text = (y: number, s: string, size: number, c: string, bold = false): Phaser.GameObjects.Text =>
        this.add
          .text(cx, CARD.y + y, s, { fontFamily: FONT, fontSize: `${size}px`, fontStyle: bold ? 'bold' : 'normal', color: c, align: 'center' })
          .setOrigin(0.5);
      card.add([
        g,
        ...addAvatar(this, avatarFor(agent.id), cx, CARD.y + 46, 28, color),
        text(94, agent.name, 19, COLORS.text, true),
        text(116, characterFor(agent.id).name, 13, COLORS.muted),
        text(146, award, 17, agent.color, true),
        text(170, arenaAwardReason(award, agent), 12, COLORS.text),
        text(204, p ? `committed ${p.committed} · knocked ${p.spilled}\nhits ${p.dashHits} · stunned ${p.falls}` : '', 12, COLORS.muted),
      ]);
      card.setAlpha(0).setY(30);
      this.tweens.add({ targets: card, alpha: 1, y: 0, duration: 400, delay: 300 + i * 120, ease: 'Cubic.Out' });
    });
  }

  private drawQuote(agents: AgentResult[]): void {
    if (agents.length === 0) return;
    const speaker = Phaser.Utils.Array.GetRandom(agents);
    const line = pickLine('roundEnd');
    if (!line) return;
    this.add
      .text(640, 600, `${speaker.name}: “${line}”`, { fontFamily: FONT, fontSize: '22px', fontStyle: 'italic', color: speaker.color })
      .setOrigin(0.5);
  }
}

/** "Ana", "Ana & Marko", "Ana, Marko & Luka"; null when nobody is listed. */
function playerNames(names: string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}
