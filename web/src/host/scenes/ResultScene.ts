import Phaser from 'phaser';
import type { PlayerId } from '../../shared/protocol';
import { banter } from '../banter';
import { net } from '../net';

export interface RoundResult {
  id: PlayerId;
  name: string;
  color: string;
  score: number;
}

const AUTO_RETURN_MS = 15000;
const CONTINUE_GRACE_MS = 2000;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export class ResultScene extends Phaser.Scene {
  private results: RoundResult[] = [];
  private enteredAt = 0;
  private leaving = false;

  constructor() {
    super('Result');
  }

  init(data: { results?: RoundResult[] }): void {
    this.results = data.results ?? [];
  }

  create(): void {
    const { width, height } = this.scale;
    this.enteredAt = this.time.now;
    this.leaving = false;

    const total = this.results.reduce((sum, r) => sum + r.score, 0);
    this.add.text(width / 2, 80, 'PROJECT SHIPPED!', {
      fontFamily: FONT, fontSize: '60px', fontStyle: 'bold', color: '#ffffff',
    }).setOrigin(0.5);
    this.add.text(width / 2, 140, `Team collected ${total} tokens`, {
      fontFamily: FONT, fontSize: '28px', color: '#21D789',
    }).setOrigin(0.5);

    const winner = this.results[0];
    if (winner && winner.score > 0) {
      this.add.text(width / 2, 210, `MVP agent: ${winner.name}  —  "${banter('winner')}"`, {
        fontFamily: FONT, fontSize: '26px', color: winner.color,
      }).setOrigin(0.5);
    }

    this.results.forEach((r, i) => {
      const y = 300 + i * 70;
      this.add.text(width / 2 - 220, y, `${i + 1}.`, { fontFamily: FONT, fontSize: '36px', color: '#888888' }).setOrigin(0, 0.5);
      this.add.circle(width / 2 - 160, y, 18, Phaser.Display.Color.HexStringToColor(r.color).color);
      this.add.text(width / 2 - 125, y, r.name, { fontFamily: FONT, fontSize: '36px', color: '#ffffff' }).setOrigin(0, 0.5);
      this.add.text(width / 2 + 240, y, String(r.score), {
        fontFamily: FONT, fontSize: '36px', fontStyle: 'bold', color: '#ffffff',
      }).setOrigin(1, 0.5);
    });

    this.add.text(width / 2, height - 50, 'Hold BOOST or press SPACE to go again', {
      fontFamily: FONT, fontSize: '24px', color: '#aaaaaa',
    }).setOrigin(0.5);

    this.input.keyboard?.on('keydown-SPACE', () => this.backToLobby());
    this.input.keyboard?.on('keydown-ENTER', () => this.backToLobby());
    this.time.delayedCall(AUTO_RETURN_MS, () => this.backToLobby());
  }

  override update(time: number): void {
    if (time - this.enteredAt < CONTINUE_GRACE_MS) return;
    for (const id of net.players.keys()) {
      if (net.input(id).action) {
        this.backToLobby();
        return;
      }
    }
  }

  private backToLobby(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start('Lobby');
  }
}
