/* Lobby (Role C): title, QR code + join URL, joined agents, start the round. */
import Phaser from 'phaser';
import QRCode from 'qrcode';
import { AVATARS, COLORS, ROUND, UI } from '../game/config';
import { SCENES, type AgentInfo, type GameStartData } from '../game/types';
import { net } from '../net';
import { sfx } from '../ui/Sound';
import { avatarFor, drawAvatar } from '../ui/avatars';
import { MAX_PLAYERS } from '../../shared/protocol';
import { characterFor, TEAMS, teamFor } from '../../shared/characters';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';

const QR = { x: 220, y: 340, size: 280, pad: 14 } as const;
/** Two team columns with three slots each (Singularity mode). */
const CARDS = { x: [440, 860], y: 214, width: 380, height: 104, gap: 14 } as const;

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
      .text(640, 64, 'Context Rush: Singularity', { fontFamily: FONT, fontSize: '56px', fontStyle: 'bold', color: COLORS.text })
      .setOrigin(0.5);
    this.add
      .text(640, 118, 'Team vs team. Commit tokens in the zone up top; both teams inside = merge conflict.', {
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
      this.startText.setText(`Fight starts in ${s}… · press DASH or SPACE to start now`).setColor('#FCF84A');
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

    for (const team of [0, 1] as const) {
      this.cardLayer.add(
        this.add
          .text(CARDS.x[team], CARDS.y - 22, TEAMS[team].name.toUpperCase(), {
            fontFamily: FONT,
            fontSize: '18px',
            fontStyle: 'bold',
            color: TEAMS[team].color,
          })
          .setOrigin(0, 0.5),
      );
    }

    for (let slot = 1; slot <= MAX_PLAYERS; slot++) {
      const team = teamFor(slot);
      const x0 = CARDS.x[team];
      const y = CARDS.y + Math.floor((slot - 1) / 2) * (CARDS.height + CARDS.gap);
      const color = COLORS.slots[slot - 1];
      const colorNum = Phaser.Display.Color.HexStringToColor(color).color;
      const player = players.find((p) => p.id === slot);

      const card = this.add.graphics();
      card.fillStyle(0x2b2d30, 1);
      card.fillRoundedRect(x0, y, CARDS.width, CARDS.height, 12);
      card.lineStyle(2, colorNum, player ? 1 : 0.25);
      card.strokeRoundedRect(x0, y, CARDS.width, CARDS.height, 12);

      const cx = x0 + 48;
      const cy = y + CARDS.height / 2;
      // The character is fixed by slot, so show it (dimmed) even before someone joins.
      drawAvatar(card, avatarFor(slot), cx, cy, 28, colorNum);
      if (!player) {
        card.fillStyle(0x2b2d30, 0.6);
        card.fillCircle(cx, cy, 30);
      }

      const name = this.add
        .text(x0 + 96, cy - 14, player ? player.name : 'Waiting for agent…', {
          fontFamily: FONT,
          fontSize: '22px',
          fontStyle: player ? 'bold' : 'normal',
          color: player ? COLORS.text : COLORS.muted,
        })
        .setOrigin(0, 0.5);
      const sub = this.add
        .text(x0 + 96, cy + 16, player ? `${characterFor(slot).name} · ready` : `${characterFor(slot).name} · ${offline ? 'phones need the server' : 'scan the QR code'}`, {
          fontFamily: FONT,
          fontSize: '15px',
          color: player ? color : COLORS.muted,
        })
        .setOrigin(0, 0.5);
      this.cardLayer.add([card, name, sub]);
    }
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
    else lines.push('No server: keyboard mode (1v1)');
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
              { id: 1, name: AVATARS.keyboardNames[0], color: COLORS.slots[0] },
              { id: 2, name: AVATARS.keyboardNames[1], color: COLORS.slots[1] },
            ],
          };
    this.scene.start(SCENES.arena, data);
  }
}
