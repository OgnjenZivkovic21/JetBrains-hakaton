/* Singularity mode result: winning team, team scores, one card per agent with its award. */
import Phaser from 'phaser';
import { arenaAwardReason } from '../arenaAwards';
import { pickLine } from '../banter';
import { COLORS, SINGULARITY, UI } from '../game/config';
import { SCENES, type AgentResult, type RoundEndPayload } from '../game/types';
import { saveArenaRound } from '../ui/arenaBest';
import { sfx } from '../ui/Sound';
import { music } from '../ui/Music';
import { settings } from '../game/settings';
import { addAvatar, avatarFor } from '../ui/avatars';
import { currentMatchup, ideTexture, type Ide } from '../game/matchup';
import { characterFor, TEAMS, teamFor } from '../../shared/characters';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const SANS = '"Inter", "Segoe UI", system-ui, sans-serif';
const R = SINGULARITY.results;
const CARD = R.card;

export class ArenaResultScene extends Phaser.Scene {
  private remaining = 0;
  private openedAt = 0;
  private leaving = false;
  private countdownText!: Phaser.GameObjects.Text;
  /** This round's place on today's scoreboard (highlighted there), if it made it. */
  private boardAt: number | null = null;

  constructor() {
    super(SCENES.arenaResult);
  }

  create(data: RoundEndPayload): void {
    music.play('result');
    this.remaining = SINGULARITY.result;
    this.openedAt = this.time.now;
    this.leaving = false;
    const teams = data.teams ?? { scores: [0, 0] as [number, number], winner: null };
    // Flat dark JetBrains surface with one soft gradient glow behind the title in the winner's IDE colors.
    const matchup = currentMatchup();
    this.add.image(0, 0, resultBackground(this, teams.winner === null ? null : matchup[teams.winner])).setOrigin(0);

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
        fontFamily: SANS,
        fontSize: '64px',
        fontStyle: 'bold',
        color: '#ffffff',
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
          fontFamily: SANS,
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

    this.boardAt = null;
    const names = winner === null ? null : playerNames(data.agents.filter((a) => a.pvp?.team === winner).map((a) => a.name));
    const saved =
      winner !== null && !secret && names
        ? saveArenaRound({
            name: names,
            team: ides[winner].team,
            ide: ides[winner].key,
            score: teams.scores[winner],
            against: teams.scores[winner === 0 ? 1 : 0],
          })
        : null;
    if (saved) {
      this.boardAt = saved.at;
      const msg = saved.rank === 1 ? 'New best round of the day!' : `#${saved.rank} on today's scoreboard`;
      const best = this.add
        .text(640, 568, msg, { fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#FCF84A' })
        .setOrigin(0.5)
        .setStroke('#1e1f22', 6);
      this.tweens.add({ targets: best, alpha: 0.4, duration: 600, yoyo: true, repeat: -1 });
    }
    this.drawAgents(data.agents, data.awards ?? {});
    this.drawQuote(data.agents);
    if (!secret && settings.secretEnding) this.secretHint();

    this.countdownText = this.add.text(640, 690, '', { fontFamily: FONT, fontSize: '18px', color: COLORS.muted }).setOrigin(0.5);
    this.updateCountdown();
    this.input.keyboard?.on('keydown-SPACE', () => {
      if (this.time.now - this.openedAt >= UI.inputGuard * 1000) this.backToLobby();
    });
  }

  /** Subtle nudge: the game has a secret ending, the JetBrains team at the booth knows how to unlock it. */
  private secretHint(): void {
    const H = SINGULARITY.secretHint;
    const hint = this.add
      .text(640, H.y, H.text, { fontFamily: FONT, fontSize: '16px', color: '#ff8bea' })
      .setOrigin(0.5)
      .setAlpha(0);
    this.tweens.add({ targets: hint, alpha: 0.85, duration: 600, delay: 1800 });
    this.tweens.add({ targets: hint, alpha: 0.45, duration: 1400, delay: 2400, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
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
    // Then today's scoreboard (with this round highlighted), which returns to the lobby.
    this.scene.start(SCENES.scoreboard, { highlightAt: this.boardAt, seconds: SINGULARITY.board.afterRound });
  }

  private updateCountdown(): void {
    this.countdownText.setText(`Scoreboard in ${Math.ceil(this.remaining)}… · SPACE to skip`);
  }

  private drawAgents(agents: AgentResult[], awards: Record<number, string>): void {
    // Team Pink first, then Team Blue.
    const sorted = [...agents].sort((a, b) => teamFor(a.id) - teamFor(b.id) || a.id - b.id);
    const total = sorted.length * CARD.width + (sorted.length - 1) * CARD.gap;
    const left = 640 - total / 2;
    // MVP: most committed tokens overall (ties: lower slot); nobody if nothing was committed.
    const mvp = [...agents].sort((a, b) => (b.pvp?.committed ?? 0) - (a.pvp?.committed ?? 0) || a.id - b.id)[0];
    const mvpId = mvp && (mvp.pvp?.committed ?? 0) > 0 ? mvp.id : null;
    sorted.forEach((agent, i) => {
      const x = left + i * (CARD.width + CARD.gap);
      const cx = x + CARD.width / 2;
      const color = Phaser.Display.Color.HexStringToColor(agent.color).color;
      const award = awards[agent.id] ?? 'Team Player';
      const p = agent.pvp;

      const card = this.add.container(0, 0);
      const isMvp = agent.id === mvpId;
      // IDE panel card: dark gray, thin border, team color as a strip on top; MVP gets a gold border.
      const g = this.add.graphics();
      g.fillStyle(0x2b2d30, 0.97);
      g.fillRoundedRect(x, CARD.y, CARD.width, CARD.height, 10);
      g.lineStyle(isMvp ? 2 : 1, isMvp ? 0xfcf84a : 0x43454a, 1);
      g.strokeRoundedRect(x, CARD.y, CARD.width, CARD.height, 10);
      g.fillStyle(color, 1);
      g.fillRect(x + 14, CARD.y, CARD.width - 28, 4);

      const text = (y: number, s: string, size: number, c: string, bold = false): Phaser.GameObjects.Text =>
        this.add
          .text(cx, CARD.y + y, s, { fontFamily: FONT, fontSize: `${size}px`, fontStyle: bold ? 'bold' : 'normal', color: c, align: 'center' })
          .setOrigin(0.5);
      card.add([
        g,
        ...addAvatar(this, avatarFor(agent.id), cx, CARD.y + 52, 36, color),
        text(108, agent.name, 23, COLORS.text, true),
        text(132, characterFor(agent.id).name, 15, COLORS.muted),
        text(166, award, 20, agent.color, true),
        text(192, arenaAwardReason(award, agent), 15, COLORS.text),
        text(230, p ? `committed ${p.committed} · knocked ${p.spilled}\nhits ${p.dashHits} · stunned ${p.falls}` : '', 13, '#a9acb6'),
      ]);
      const delay = 300 + i * 120;
      card.setAlpha(0).setY(30);
      this.tweens.add({ targets: card, alpha: 1, y: 0, duration: 400, delay, ease: 'Cubic.Out' });
      if (isMvp) {
        // Gold "MVP" ribbon on top of the card and a confetti burst from it.
        const ribbon = this.add
          .text(cx, CARD.y - 2, '★ MVP ★', { fontFamily: FONT, fontSize: '18px', fontStyle: 'bold', color: '#1e1f22', backgroundColor: '#FCF84A', padding: { x: 10, y: 4 } })
          .setOrigin(0.5)
          .setAlpha(0);
        this.tweens.add({ targets: ribbon, alpha: 1, scale: { from: 1.6, to: 1 }, duration: 350, delay: delay + 350, ease: 'Back.Out' });
        this.time.delayedCall(delay + 400, () => this.confetti(cx, CARD.y + 40));
      }
    });
  }

  private confetti(x: number, y: number): void {
    const key = 'confetti-bit';
    if (!this.textures.exists(key)) {
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      g.fillStyle(0xffffff, 1);
      g.fillRect(0, 0, 8, 4);
      g.generateTexture(key, 8, 4);
      g.destroy();
    }
    const colors = [0xfcf84a, 0xff318c, 0x087cfa, 0x21d789, 0xffffff];
    const emitter = this.add.particles(x, y, key, {
      speed: { min: 180, max: 520 },
      angle: { min: 200, max: 340 },
      gravityY: 520,
      lifespan: 2200,
      rotate: { start: 0, end: 720 },
      scale: { start: 1.2, end: 0.8 },
      alpha: { start: 1, end: 0 },
      tint: colors,
      emitting: false,
    });
    emitter.explode(R.confetti);
    sfx.milestone();
  }

  private drawQuote(agents: AgentResult[]): void {
    if (agents.length === 0) return;
    const speaker = Phaser.Utils.Array.GetRandom(agents);
    const line = pickLine('roundEnd');
    if (!line) return;
    this.add
      .text(640, 622, `${speaker.name}: “${line}”`, { fontFamily: FONT, fontSize: '22px', fontStyle: 'italic', color: speaker.color })
      .setOrigin(0.5);
  }
}

/** "Ana", "Ana & Marko", "Ana, Marko & Luka"; null when nobody is listed. */
function playerNames(names: string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

/** Dark surface with a soft glow at the top: the winner's logo colors, or pink and blue on a draw. */
function resultBackground(scene: Phaser.Scene, ide: Ide | null): string {
  const key = `result-bg-${ide?.key ?? 'draw'}`;
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, 1280, 720);
  if (!tex) return key;
  const ctx = tex.getContext();
  ctx.fillStyle = '#18191c';
  ctx.fillRect(0, 0, 1280, 720);
  const glow = (x: number, color: string, alpha: number): void => {
    const c = Phaser.Display.Color.HexStringToColor(color);
    const g = ctx.createRadialGradient(x, 90, 10, x, 90, 560);
    g.addColorStop(0, `rgba(${c.red}, ${c.green}, ${c.blue}, ${alpha})`);
    g.addColorStop(1, `rgba(${c.red}, ${c.green}, ${c.blue}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1280, 720);
  };
  if (ide) {
    glow(500, ide.palette[0], 0.34);
    glow(780, ide.palette[2], 0.28);
    glow(640, ide.palette[1], 0.18);
  } else {
    glow(420, '#FF318C', 0.3);
    glow(860, '#087CFA', 0.3);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let x = 20; x < 1280; x += 40) for (let y = 20; y < 720; y += 40) ctx.fillRect(x, y, 1.5, 1.5);
  tex.refresh();
  return key;
}
