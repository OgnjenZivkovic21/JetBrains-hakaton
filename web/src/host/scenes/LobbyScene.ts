import Phaser from 'phaser';
import QRCode from 'qrcode';
import { MAX_PLAYERS, PLAYER_COLORS, type PlayerId } from '../../shared/protocol';
import { banter } from '../banter';
import { net } from '../net';

const QR_SIZE = 300;
const QR_TEXTURE = 'room-qr';
/** Ignore phone BOOST presses right after entering the lobby (players still mashing from the last round). */
const START_GRACE_MS = 1500;

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export class LobbyScene extends Phaser.Scene {
  private qrImage!: Phaser.GameObjects.Image;
  private roomText!: Phaser.GameObjects.Text;
  private urlText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private slotTexts: Phaser.GameObjects.Text[] = [];
  private qrForRoom: string | null = null;
  private enteredAt = 0;

  constructor() {
    super('Lobby');
  }

  create(): void {
    const { width, height } = this.scale;
    this.enteredAt = this.time.now;
    this.qrForRoom = null;
    this.slotTexts = [];

    this.add.text(width / 2, 60, 'AGENT ARENA', {
      fontFamily: FONT, fontSize: '64px', fontStyle: 'bold', color: '#ffffff',
    }).setOrigin(0.5);
    this.add.text(width / 2, 115, 'You are AI agents. Collect tokens together. Ship the project.', {
      fontFamily: FONT, fontSize: '24px', color: '#aaaaaa',
    }).setOrigin(0.5);

    // Left: QR code and room code
    const qrX = 340;
    const qrY = 360;
    this.add.rectangle(qrX, qrY, QR_SIZE + 24, QR_SIZE + 24, 0xffffff).setStrokeStyle(4, 0x087cfa);
    this.qrImage = this.add.image(qrX, qrY, '__WHITE').setDisplaySize(QR_SIZE, QR_SIZE).setVisible(false);
    this.roomText = this.add.text(qrX, qrY + QR_SIZE / 2 + 50, '', {
      fontFamily: FONT, fontSize: '36px', fontStyle: 'bold', color: '#ffffff',
    }).setOrigin(0.5);
    this.urlText = this.add.text(qrX, qrY + QR_SIZE / 2 + 90, '', {
      fontFamily: FONT, fontSize: '18px', color: '#888888',
    }).setOrigin(0.5);
    this.statusText = this.add.text(qrX, qrY, '', {
      fontFamily: FONT, fontSize: '22px', color: '#000000', align: 'center', wordWrap: { width: QR_SIZE - 20 },
    }).setOrigin(0.5);

    // Right: player slots
    const slotsX = 720;
    this.add.text(slotsX, 200, 'Scan to join as an agent', {
      fontFamily: FONT, fontSize: '32px', fontStyle: 'bold', color: '#ffffff',
    });
    for (let i = 1; i <= MAX_PLAYERS; i++) {
      const id = i as PlayerId;
      this.add.circle(slotsX + 18, 280 + (i - 1) * 70, 16, Phaser.Display.Color.HexStringToColor(PLAYER_COLORS[id]).color);
      this.slotTexts.push(this.add.text(slotsX + 50, 280 + (i - 1) * 70, '', {
        fontFamily: FONT, fontSize: '28px', color: '#ffffff',
      }).setOrigin(0, 0.5));
    }

    this.hintText = this.add.text(width / 2, height - 50, '', {
      fontFamily: FONT, fontSize: '26px', color: '#21D789',
    }).setOrigin(0.5);

    this.input.keyboard?.on('keydown-SPACE', () => this.startGame());
    this.input.keyboard?.on('keydown-ENTER', () => this.startGame());

    const offs = [
      net.on('status', () => this.refresh()),
      net.on('player_joined', () => this.refresh()),
      net.on('player_left', () => this.refresh()),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => offs.forEach((off) => off()));

    this.refresh();
  }

  override update(time: number): void {
    // Any phone holding BOOST starts the round, so nobody has to touch the laptop.
    if (time - this.enteredAt < START_GRACE_MS) return;
    for (const id of net.players.keys()) {
      if (net.input(id).action) {
        this.startGame();
        return;
      }
    }
  }

  private startGame(): void {
    this.scene.start('Game');
  }

  private refresh(): void {
    for (let i = 1; i <= MAX_PLAYERS; i++) {
      const player = net.players.get(i as PlayerId);
      const text = this.slotTexts[i - 1];
      text.setText(player ? player.name : 'waiting…').setAlpha(player ? 1 : 0.35);
    }

    const phones = net.players.size;
    this.hintText.setText(phones > 0
      ? `${phones} agent${phones > 1 ? 's' : ''} ready. Hold BOOST on a phone (or press SPACE) to start!`
      : 'No phones yet? Press SPACE to play with the keyboard (WASD + arrows).');

    if (!net.connected || !net.room) {
      this.qrImage.setVisible(false);
      this.roomText.setText('');
      this.urlText.setText('');
      this.statusText.setText(net.connected ? 'Creating room…' : 'Server offline.\nKeyboard mode only.');
      return;
    }

    const url = `${location.protocol}//${location.host}/play.html?room=${net.room}`;
    this.roomText.setText(`Room ${net.room}`);
    this.urlText.setText(isLocalhost() ? 'Open this page via the LAN IP, phones can\'t reach localhost!' : url);
    this.urlText.setColor(isLocalhost() ? '#FF318C' : '#888888');
    if (this.qrForRoom !== net.room) this.showQr(net.room, url);

    if (phones > 0 && this.qrForRoom === net.room) {
      // Small greeting from the newest agent, shown in the hint area.
      const newest = [...net.players.values()].at(-1);
      if (newest) this.hintText.setText(`${newest.name}: "${banter('join')}"  ·  Hold BOOST or press SPACE to start`);
    }
  }

  private showQr(room: string, url: string): void {
    this.qrForRoom = room;
    this.statusText.setText('');
    QRCode.toDataURL(url, { margin: 1, width: QR_SIZE * 2, errorCorrectionLevel: 'M' })
      .then((dataUrl) => {
        if (!this.scene.isActive() || this.qrForRoom !== room) return;
        if (this.textures.exists(QR_TEXTURE)) this.textures.remove(QR_TEXTURE);
        this.textures.once(Phaser.Textures.Events.ADD_KEY + QR_TEXTURE, () => {
          if (!this.scene.isActive()) return;
          this.qrImage.setTexture(QR_TEXTURE).setDisplaySize(QR_SIZE, QR_SIZE).setVisible(true);
        });
        this.textures.addBase64(QR_TEXTURE, dataUrl);
      })
      .catch(() => this.statusText.setText('Could not draw the QR code.'));
  }
}

function isLocalhost(): boolean {
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname);
}
