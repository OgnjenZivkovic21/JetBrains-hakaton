import Phaser from 'phaser';
import QRCode from 'qrcode';
import { HostNet } from '../net';

/**
 * Booth lobby: shows the QR code + join URL and the list of joined players.
 * SPACE (keyboard) or a phone DASH press starts the round. Role C owns the
 * full lobby look; this is the QR/join slice.
 */
export class LobbyScene extends Phaser.Scene {
  private net!: HostNet;
  private playerTexts: Phaser.GameObjects.Text[] = [];
  private statusText!: Phaser.GameObjects.Text;
  private started = false;

  constructor() {
    super('lobby');
  }

  create(): void {
    const cx = this.scale.width / 2;

    this.add
      .text(cx, 90, 'CONTEXT RUSH', { fontFamily: 'monospace', fontSize: '72px', color: '#ffffff' })
      .setOrigin(0.5);
    this.add
      .text(cx, 150, 'Scan to join from your phone', { fontFamily: 'monospace', fontSize: '28px', color: '#9a9a9e' })
      .setOrigin(0.5);

    this.statusText = this.add
      .text(cx, this.scale.height - 60, 'Connecting…', {
        fontFamily: 'monospace',
        fontSize: '26px',
        color: '#aaaaaa',
      })
      .setOrigin(0.5);

    this.net = new HostNet({
      onRoomCreated: (room) => this.onRoomCreated(room),
      onPlayerJoined: () => this.refreshPlayers(),
      onPlayerLeft: () => this.refreshPlayers(),
      onInput: (_player, _dx, _dy, action) => {
        if (action) this.start();
      },
    });
    this.net.connect();

    this.input.keyboard?.on('keydown-SPACE', () => this.start());
  }

  private async onRoomCreated(room: string): Promise<void> {
    const cx = this.scale.width / 2;
    const url = `${location.origin}/play.html?room=${room}`;

    const canvas = await QRCode.toCanvas(url, {
      width: 320,
      margin: 1,
      color: { dark: '#000000', light: '#ffffff' },
    });

    const key = `qr-${room}`;
    this.textures.addCanvas(key, canvas);
    this.add.image(cx, 330, key).setDisplaySize(280, 280);
    this.add
      .text(cx, 492, url, { fontFamily: 'monospace', fontSize: '20px', color: '#9a9a9e' })
      .setOrigin(0.5);

    this.statusText.setText('Press SPACE or DASH on a phone to start');
  }

  private refreshPlayers(): void {
    this.playerTexts.forEach((t) => t.destroy());
    this.playerTexts = [];
    const entries = [...this.net.players.values()].sort((a, b) => a.player - b.player);
    entries.forEach((p, i) => {
      const t = this.add.text(40, 40 + i * 36, `● P${p.player} ${p.name}`, {
        fontFamily: 'monospace',
        fontSize: '26px',
        color: p.color,
      });
      this.playerTexts.push(t);
    });
  }

  private start(): void {
    if (this.started) return;
    this.started = true;
    this.net.sendStart();
    this.statusText.setText('Sprint starting…');
  }
}
