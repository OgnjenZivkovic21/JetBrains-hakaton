/*
 * Singularity mode: today's scoreboard of winning teams, in the same look as the lobby and the
 * result screen (dark surface, soft glows, IDE panel cards with the winning team's IDE logo).
 * Shown after the result screen (this round highlighted, then back to the lobby) and from the lobby.
 */
import Phaser from 'phaser';
import { SINGULARITY, UI } from '../game/config';
import { SCENES } from '../game/types';
import { ideTexture, preloadIcons, type IdeKey } from '../game/matchup';
import { loadBoard } from '../ui/arenaBest';
import { music } from '../ui/Music';

const SANS = '"Inter", "Segoe UI", system-ui, sans-serif';
const MONO = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const B = SINGULARITY.board;

/** JetBrains New UI (dark) colors. */
const IDE = {
  bg: 0x1e1f22,
  panel: 0x2b2d30,
  border: 0x393b40,
  row: 0x25272a,
  selected: 0x2e436e,
  accent: 0x3574f0,
  text: '#dfe1e5',
  muted: '#868a91',
} as const;
const MEDALS = ['#FFD54A', '#C9D1D9', '#E39A5B'];

/** Table layout. */
const T = { x: 140, width: 1000, top: 172, rowH: 62, gap: 10, cols: { rank: 182, team: 222, players: 560, score: 1112 } } as const;

export interface ScoreboardData {
  /** Highlight this round (its `at` time), e.g. the round just played. */
  highlightAt?: number | null;
  /** Back to the lobby after this many seconds; without it the board waits for SPACE / ESC / S. */
  seconds?: number;
}

export class ScoreboardScene extends Phaser.Scene {
  private remaining: number | null = null;
  private openedAt = 0;
  private leaving = false;
  private footer!: Phaser.GameObjects.Text;

  constructor() {
    super(SCENES.scoreboard);
  }

  preload(): void {
    preloadIcons(this);
  }

  create(data: ScoreboardData): void {
    music.play('lobby');
    this.remaining = data.seconds ?? null;
    this.openedAt = this.time.now;
    this.leaving = false;
    const board = loadBoard();

    this.drawChrome(board.length);
    if (board.length === 0) {
      this.add
        .text(640, 360, 'No winning rounds yet today.\nBe the first team on the board!', {
          fontFamily: SANS,
          fontSize: '26px',
          color: IDE.text,
          align: 'center',
        })
        .setOrigin(0.5);
    } else {
      this.drawTable(board.slice(0, B.rows), data.highlightAt ?? null, board.length);
    }

    this.footer = this.add.text(640, 690, '', { fontFamily: MONO, fontSize: '16px', color: IDE.muted }).setOrigin(0.5);
    this.updateFooter();
    const close = (): void => {
      if (this.time.now - this.openedAt >= UI.inputGuard * 1000) this.back();
    };
    this.input.keyboard?.on('keydown-SPACE', close);
    this.input.keyboard?.on('keydown-ESC', close);
    this.input.keyboard?.on('keydown-S', close);
    this.input.on('pointerdown', close);
  }

  update(_t: number, deltaMs: number): void {
    if (this.leaving || this.remaining === null) return;
    this.remaining -= deltaMs / 1000;
    if (this.remaining <= 0) this.back();
    else this.updateFooter();
  }

  private back(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start(SCENES.lobby);
  }

  private updateFooter(): void {
    this.footer.setText(
      this.remaining === null
        ? 'SPACE / ESC to go back'
        : `Back to the lobby in ${Math.ceil(this.remaining)}… · SPACE to skip`,
    );
  }

  /** Same look as the lobby and the result screen: dark surface, soft glows, dot grid, clean title. */
  private drawChrome(count: number): void {
    const key = 'scoreboard-bg';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, 1280, 720);
      if (tex) {
        const ctx = tex.getContext();
        ctx.fillStyle = '#18191c';
        ctx.fillRect(0, 0, 1280, 720);
        const glow = (x: number, y: number, rgb: string, a: number): void => {
          const g = ctx.createRadialGradient(x, y, 10, x, y, 620);
          g.addColorStop(0, `rgba(${rgb}, ${a})`);
          g.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, 1280, 720);
        };
        glow(0, 420, '255, 49, 140', 0.22);
        glow(1280, 420, '8, 124, 250', 0.22);
        glow(640, 60, '180, 80, 255', 0.22);
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        for (let x = 20; x < 1280; x += 40) for (let y = 20; y < 720; y += 40) ctx.fillRect(x, y, 1.5, 1.5);
        tex.refresh();
      }
    }
    this.add.image(0, 0, key).setOrigin(0);
    this.add.text(640, 40, 'AIR ARENA · TODAY', { fontFamily: MONO, fontSize: '18px', color: IDE.muted }).setOrigin(0.5);
    this.add.text(640, 86, 'Scoreboard', { fontFamily: SANS, fontSize: '56px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0.5);
    this.add
      .text(640, 142, `${count} winning round${count === 1 ? '' : 's'} today`, { fontFamily: SANS, fontSize: '17px', color: IDE.muted })
      .setOrigin(0.5);
  }

  /** One IDE panel card per round: medal / rank, IDE logo + project, players, score. */
  private drawTable(rows: ReturnType<typeof loadBoard>, highlightAt: number | null, total: number): void {
    rows.forEach((e, i) => {
      const y = T.top + i * T.rowH;
      const cy = y + (T.rowH - T.gap) / 2;
      const h = T.rowH - T.gap;
      const selected = e.at === highlightAt;
      const medal = MEDALS[i];
      const g = this.add.graphics();
      g.fillStyle(IDE.panel, 0.96);
      g.fillRoundedRect(T.x, y, T.width, h, 10);
      g.lineStyle(selected ? 2 : 1, selected ? 0xfcf84a : medal ? Phaser.Display.Color.HexStringToColor(medal).color : IDE.border, selected ? 1 : medal ? 0.6 : 1);
      g.strokeRoundedRect(T.x, y, T.width, h, 10);
      // rank: medal disc for the top 3
      if (medal) {
        g.fillStyle(Phaser.Display.Color.HexStringToColor(medal).color, 1);
        g.fillCircle(T.cols.rank, cy, 17);
      }
      this.add
        .text(T.cols.rank, cy, String(i + 1), { fontFamily: SANS, fontSize: '19px', fontStyle: 'bold', color: medal ? '#1e1f22' : IDE.muted })
        .setOrigin(0.5);
      if (this.textures.exists(ideTexture(e.ide as IdeKey))) {
        this.add.image(T.cols.team + 18, cy, ideTexture(e.ide as IdeKey)).setDisplaySize(36, 36);
      }
      this.add.text(T.cols.team + 48, cy, e.team, { fontFamily: SANS, fontSize: '20px', fontStyle: 'bold', color: IDE.text }).setOrigin(0, 0.5);
      this.add.text(T.cols.players, cy, fit(e.name, 34), { fontFamily: SANS, fontSize: '20px', color: '#ffffff' }).setOrigin(0, 0.5);
      // "61 : 22": winner's points big, the other team's small after them
      const against = this.add
        .text(T.cols.score, cy + 2, `: ${e.against}`, { fontFamily: SANS, fontSize: '16px', color: IDE.muted })
        .setOrigin(1, 0.5);
      this.add
        .text(T.cols.score - against.width - 8, cy, `${e.score}`, { fontFamily: SANS, fontSize: '26px', fontStyle: 'bold', color: '#ffffff' })
        .setOrigin(1, 0.5);
      if (selected) {
        const tag = this.add
          .text(T.x + T.width / 2, y, 'THIS ROUND', {
            fontFamily: MONO,
            fontSize: '13px',
            fontStyle: 'bold',
            color: '#1e1f22',
            backgroundColor: '#FCF84A',
            padding: { x: 8, y: 3 },
          })
          .setOrigin(0.5);
        this.tweens.add({ targets: tag, alpha: 0.55, duration: 600, yoyo: true, repeat: -1 });
      }
    });
    if (total > rows.length) {
      this.add
        .text(640, T.top + rows.length * T.rowH + 6, `+ ${total - rows.length} more today`, { fontFamily: SANS, fontSize: '15px', color: IDE.muted })
        .setOrigin(0.5);
    }
  }
}

function fit(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
