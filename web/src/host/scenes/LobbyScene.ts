/* Lobby (Role C): title, QR code + join URL, joined agents, start the round. */
import Phaser from 'phaser';
import QRCode from 'qrcode';
import { COLORS, ROUND, UI } from '../game/config';
import { SCENES, type AgentInfo, type GameStartData } from '../game/types';
import { net } from '../net';
import { loadLeaderboard } from '../ui/leaderboard';
import { sfx } from '../ui/Sound';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const MAX_PLAYERS = 4;

const QR = { x: 220, y: 340, size: 280, pad: 14 } as const;
const CARDS = { x: 440, y: 178, width: 380, height: 88, gap: 16 } as const;
const BOARD = { x: 860, y: 178, width: 380, height: 400 } as const;

export class LobbyScene extends Phaser.Scene {
  private qrLayer!: Phaser.GameObjects.Container;
  private cardLayer!: Phaser.GameObjects.Container;
  private statusText!: Phaser.GameObjects.Text;
  /** Room code whose QR code is currently shown (or being generated). */
  private qrRoom: string | null = null;
  private alive = false;
  private startText!: Phaser.GameObjects.Text;
  /** Scene time (ms) when the auto-start fires, or null if no countdown is running. */
  private autoStartAt: number | null = null;
  private openedAt = 0;
  private starting = false;

  constructor() {
    super(SCENES.lobby);
  }

  create(): void {
    this.alive = true;
    this.qrRoom = null;
    this.autoStartAt = null;
    this.openedAt = this.time.now;
    this.starting = false;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.alive = false;
    });

    net.backToLobby();

    this.add
      .text(640, 64, 'Context Rush', { fontFamily: FONT, fontSize: '56px', fontStyle: 'bold', color: COLORS.text })
      .setOrigin(0.5);
    this.add
      .text(640, 118, 'You are AI coding agents. Collect tokens, commit them, ship before the deadline.', {
        fontFamily: FONT,
        fontSize: '18px',
        color: COLORS.muted,
      })
      .setOrigin(0.5);

    this.qrLayer = this.add.container(0, 0);
    this.cardLayer = this.add.container(0, 0);

    this.startText = this.add
      .text(640, 628, '', { fontFamily: FONT, fontSize: '22px', color: COLORS.text })
      .setOrigin(0.5);
    this.statusText = this.add
      .text(640, 656, '', { fontFamily: FONT, fontSize: '16px', color: COLORS.muted, align: 'center' })
      .setOrigin(0.5, 0);

    const offs = [
      net.on('status', () => this.refresh()),
      net.on('room', () => this.refresh()),
      net.on('playerJoined', () => {
        sfx.join();
        // Auto-start only counts down when a new join brings the lobby to 2+ players,
        // so phones left connected after a round don't loop rounds forever.
        if (this.autoStartAt === null && net.players().length >= 2) {
          this.autoStartAt = this.time.now + ROUND.lobbyAutoStart * 1000;
        }
        this.refresh();
      }),
      net.on('playerLeft', () => {
        if (net.players().length < 2) this.autoStartAt = null;
        this.refresh();
      }),
      net.on('action', () => this.requestStart()),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => offs.forEach((off) => off()));

    this.input.keyboard?.on('keydown-SPACE', () => this.requestStart());

    this.drawLeaderboard();
    this.refresh();
    this.updateStartText();
  }

  update(): void {
    if (this.starting) return;
    if (this.autoStartAt !== null && this.time.now >= this.autoStartAt) {
      this.startRound();
      return;
    }
    this.updateStartText();
  }

  private updateStartText(): void {
    if (this.autoStartAt !== null) {
      const s = Math.max(1, Math.ceil((this.autoStartAt - this.time.now) / 1000));
      this.startText.setText(`Sprint starts in ${s}… · press DASH or SPACE to start now`).setColor(COLORS.slots[3]);
    } else if (net.players().length > 0) {
      this.startText.setText('Press DASH on your phone (or SPACE) to start').setColor(COLORS.text);
    } else {
      this.startText.setText('Press SPACE to start').setColor(COLORS.text);
    }
  }

  /** SPACE or phone DASH; ignored right after the lobby opens (buttons still held from the last round). */
  private requestStart(): void {
    if (this.time.now - this.openedAt < UI.inputGuard * 1000) return;
    this.startRound();
  }

  private refresh(): void {
    this.drawQr();
    this.drawCards();
    this.drawStatus();
  }

  // ---------- QR code ----------

  private drawQr(): void {
    const url = net.joinUrl();
    if (net.status === 'online' && net.room && url) {
      if (this.qrRoom === net.room) return;
      this.qrRoom = net.room;
      this.showQrPlaceholder('Generating QR code…');
      void this.loadQr(net.room, url);
      return;
    }
    this.qrRoom = null;
    this.showQrPlaceholder(
      net.status === 'connecting' ? 'Connecting to server…' : 'Offline – keyboard mode\n\nWASD + Left Shift\nArrows + Enter',
    );
  }

  private async loadQr(room: string, url: string): Promise<void> {
    const key = `qr-${room}`;
    if (!this.textures.exists(key)) {
      let dataUrl: string;
      try {
        dataUrl = await QRCode.toDataURL(url, {
          margin: 0,
          width: QR.size,
          color: { dark: '#1e1f22', light: '#ffffff' },
        });
      } catch {
        if (this.alive && this.qrRoom === room) this.showQrPlaceholder('QR code failed\n\nOpen the URL below');
        return;
      }
      if (!this.textures.exists(key)) {
        await new Promise<void>((resolve) => {
          this.textures.once(`${Phaser.Textures.Events.ADD_KEY}${key}`, () => resolve());
          this.textures.addBase64(key, dataUrl);
        });
      }
    }
    // The scene may have restarted, or the room changed, while we waited.
    if (!this.alive || this.qrRoom !== room) return;
    this.showQrImage(key, room, url);
  }

  private showQrPlaceholder(message: string): void {
    this.qrLayer.removeAll(true);
    const box = this.add.graphics();
    box.lineStyle(2, 0x3c3f41, 1);
    box.strokeRoundedRect(QR.x - QR.size / 2 - QR.pad, QR.y - QR.size / 2 - QR.pad, QR.size + 2 * QR.pad, QR.size + 2 * QR.pad, 16);
    const text = this.add
      .text(QR.x, QR.y, message, { fontFamily: FONT, fontSize: '20px', color: COLORS.muted, align: 'center' })
      .setOrigin(0.5);
    this.qrLayer.add([box, text]);
  }

  private showQrImage(key: string, room: string, url: string): void {
    this.qrLayer.removeAll(true);
    const box = this.add.graphics();
    box.fillStyle(0xffffff, 1);
    box.fillRoundedRect(QR.x - QR.size / 2 - QR.pad, QR.y - QR.size / 2 - QR.pad, QR.size + 2 * QR.pad, QR.size + 2 * QR.pad, 16);
    const img = this.add.image(QR.x, QR.y, key).setDisplaySize(QR.size, QR.size);
    const label = this.add
      .text(QR.x, QR.y + QR.size / 2 + 44, `Scan to join · room ${room}`, {
        fontFamily: FONT,
        fontSize: '22px',
        fontStyle: 'bold',
        color: COLORS.text,
      })
      .setOrigin(0.5);
    const link = this.add
      .text(QR.x, QR.y + QR.size / 2 + 76, url, { fontFamily: FONT, fontSize: '15px', color: COLORS.muted })
      .setOrigin(0.5);
    this.qrLayer.add([box, img, label, link]);
  }

  // ---------- player slots ----------

  private drawCards(): void {
    this.cardLayer.removeAll(true);
    const players = net.players();
    const offline = net.status !== 'online';

    for (let slot = 1; slot <= MAX_PLAYERS; slot++) {
      const y = CARDS.y + (slot - 1) * (CARDS.height + CARDS.gap);
      const color = COLORS.slots[slot - 1];
      const colorNum = Phaser.Display.Color.HexStringToColor(color).color;
      const player = players.find((p) => p.id === slot);

      const card = this.add.graphics();
      card.fillStyle(0x2b2d30, 1);
      card.fillRoundedRect(CARDS.x, y, CARDS.width, CARDS.height, 12);
      card.lineStyle(2, colorNum, player ? 1 : 0.25);
      card.strokeRoundedRect(CARDS.x, y, CARDS.width, CARDS.height, 12);

      const cx = CARDS.x + 48;
      const cy = y + CARDS.height / 2;
      if (player) {
        card.fillStyle(colorNum, 1);
        card.fillCircle(cx, cy, 24);
        // simple face
        card.fillStyle(0x1e1f22, 1);
        card.fillCircle(cx - 8, cy - 4, 3.5);
        card.fillCircle(cx + 8, cy - 4, 3.5);
        card.lineStyle(3, 0x1e1f22, 1);
        card.beginPath();
        card.arc(cx, cy + 3, 9, Phaser.Math.DegToRad(20), Phaser.Math.DegToRad(160));
        card.strokePath();
      } else {
        card.lineStyle(2, colorNum, 0.35);
        card.strokeCircle(cx, cy, 24);
      }

      const name = this.add
        .text(CARDS.x + 96, cy - 14, player ? player.name : 'Waiting for agent…', {
          fontFamily: FONT,
          fontSize: '24px',
          fontStyle: player ? 'bold' : 'normal',
          color: player ? COLORS.text : COLORS.muted,
        })
        .setOrigin(0, 0.5);
      const sub = this.add
        .text(CARDS.x + 96, cy + 16, player ? `Agent ${slot} · ready` : offline ? 'phones need the server' : 'scan the QR code', {
          fontFamily: FONT,
          fontSize: '15px',
          color: player ? color : COLORS.muted,
        })
        .setOrigin(0, 0.5);
      this.cardLayer.add([card, name, sub]);
    }
  }

  // ---------- leaderboard ----------

  private drawLeaderboard(): void {
    const g = this.add.graphics();
    g.fillStyle(0x2b2d30, 1);
    g.fillRoundedRect(BOARD.x, BOARD.y, BOARD.width, BOARD.height, 12);
    this.add.text(BOARD.x + 20, BOARD.y + 18, "TODAY'S BEST SPRINTS", {
      fontFamily: FONT,
      fontSize: '16px',
      fontStyle: 'bold',
      color: COLORS.muted,
    });

    const entries = loadLeaderboard();
    if (entries.length === 0) {
      this.add.text(BOARD.x + 20, BOARD.y + 64, 'No sprints yet.\nBe the first team to ship!', {
        fontFamily: FONT,
        fontSize: '18px',
        color: COLORS.text,
        lineSpacing: 6,
      });
      return;
    }
    const medal = ['#FCF84A', '#dfe1e5', '#E8A36B'];
    entries.forEach((e, i) => {
      const y = BOARD.y + 62 + i * 66;
      this.add
        .text(BOARD.x + 20, y, `${i + 1}`, { fontFamily: FONT, fontSize: '26px', fontStyle: 'bold', color: medal[i] ?? COLORS.muted })
        .setOrigin(0, 0);
      this.add.text(BOARD.x + 56, y, `${e.pct}%`, {
        fontFamily: FONT,
        fontSize: '22px',
        fontStyle: 'bold',
        color: e.pct >= 100 ? '#21D789' : COLORS.text,
      });
      const names = e.names.join(', ');
      this.add.text(BOARD.x + 56, y + 28, names.length > 34 ? `${names.slice(0, 33)}…` : names, {
        fontFamily: FONT,
        fontSize: '14px',
        color: COLORS.muted,
      });
    });
  }

  // ---------- status line ----------

  private drawStatus(): void {
    const lines: string[] = [];
    const host = location.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      lines.push('Opened on localhost: phones can\'t reach it. Open this page via the laptop\'s LAN IP.');
      this.statusText.setColor(COLORS.danger);
    } else {
      this.statusText.setColor(COLORS.muted);
    }
    const n = net.players().length;
    if (net.status === 'online') lines.push(`Online · ${n}/${MAX_PLAYERS} agents joined`);
    else if (net.status === 'connecting') lines.push('Connecting…');
    else lines.push('No server: keyboard mode (2 players)');
    lines[lines.length - 1] += sfx.isMuted ? ' · sound off (M)' : ' · M mutes sound';
    this.statusText.setText(lines.join('\n'));
  }

  // ---------- start ----------

  private startRound(): void {
    if (this.starting) return;
    this.starting = true;
    const phones = net.players();
    const data: GameStartData =
      phones.length > 0
        ? {
            keyboard: false,
            agents: phones.map<AgentInfo>((p) => ({ id: p.id, name: p.name, color: p.color })),
          }
        : {
            keyboard: true,
            agents: [
              { id: 1, name: 'WASD', color: COLORS.slots[0] },
              { id: 2, name: 'Arrows', color: COLORS.slots[1] },
            ],
          };
    this.scene.start(SCENES.game, data);
  }
}
