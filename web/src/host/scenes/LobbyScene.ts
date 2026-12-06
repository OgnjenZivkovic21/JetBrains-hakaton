/*
 * Lobby (Role C), Singularity layout (images/skica_pocetna.png): diagonal pink / blue split,
 * title, Team Pink cards on the left, Team Blue mirrored on the right, VS + QR code + room code
 * in the middle, start hint and today's best round at the bottom.
 */
import Phaser from 'phaser';
import QRCode from 'qrcode';
import { AVATARS, COLORS, PASSIVES, ROUND, SINGULARITY, UI } from '../game/config';
import { SCENES, type AgentInfo, type GameStartData } from '../game/types';
import { net } from '../net';
import { loadArenaBest } from '../ui/arenaBest';
import { ideTexture, newMatchup, preloadIcons } from '../game/matchup';
import { sfx } from '../ui/Sound';
import { addAvatar, avatarFor } from '../ui/avatars';
import { MAX_PLAYERS } from '../../shared/protocol';
import { characterFor, teamFor } from '../../shared/characters';

const MONO = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const SANS = '"Space Grotesk", "Inter", "Segoe UI", system-ui, sans-serif';

/** Layout in logical pixels (1280 x 720), measured from the sketch. */
const L = {
  /** Diagonal split: x at the top and at the bottom of the screen. */
  splitTop: 735,
  splitBottom: 525,
  titleY: 70,
  title: { size: 76, spacing: 8, ruleGap: 26, ruleLength: 150, breathe: 1.03, shineSpeed: 0.35 },
  teamLabelY: 150,
  passiveY: 180,
  card: { x: [55, 851], y: 202, width: 374, height: 118, gap: 15, avatar: 34 },
  vsY: 236,
  qr: { x: 640, y: 412, size: 196, pad: 14 },
  codeY: 548,
  urlY: 576,
  bottomY: 668,
  statusY: 704,
} as const;

const THEME = [
  { bg: 0x3b0f26, fill: 0x5c1a3d, border: 0xff4d9a, text: '#FF4D9A' },
  { bg: 0x0c1f47, fill: 0x16387a, border: 0x4d8dff, text: '#4D8DFF' },
] as const;

export class LobbyScene extends Phaser.Scene {
  private qrLayer!: Phaser.GameObjects.Container;
  private cardLayer!: Phaser.GameObjects.Container;
  private bottomLayer!: Phaser.GameObjects.Container;
  private statusText!: Phaser.GameObjects.Text;
  /** Room code whose QR code is currently shown (or being generated). */
  private qrRoom: string | null = null;
  private alive = false;
  /** Scene time (ms) when the auto-start fires, or null if no countdown is running. */
  private autoStartAt: number | null = null;
  private lastBottom = '';
  private openedAt = 0;
  private starting = false;

  constructor() {
    super(SCENES.lobby);
  }

  preload(): void {
    preloadIcons(this);
  }

  create(): void {
    this.alive = true;
    this.qrRoom = null;
    this.autoStartAt = null;
    this.lastBottom = '';
    this.openedAt = this.time.now;
    this.starting = false;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.alive = false;
    });

    net.backToLobby();

    this.drawBackground();
    this.drawTitle();
    // A new random pair of IDE projects for every round.
    const teams = newMatchup();
    for (const team of [0, 1] as const) {
      const right = team === 1;
      const edge = right ? L.card.x[1] + L.card.width : L.card.x[0];
      const iconSize = 34;
      this.add
        .image(right ? edge - iconSize / 2 : edge + iconSize / 2, L.teamLabelY, ideTexture(teams[team].key))
        .setDisplaySize(iconSize, iconSize);
      this.add
        .text(right ? edge - iconSize - 12 : edge + iconSize + 12, L.teamLabelY, teams[team].team.toUpperCase(), {
          fontFamily: SANS,
          fontSize: '22px',
          fontStyle: 'bold',
          color: THEME[team].text,
        })
        .setOrigin(right ? 1 : 0, 0.5)
        .setLetterSpacing(1);
      // Team passive from the IDE, under the name.
      this.add
        .text(edge, L.passiveY, `Passive: ${PASSIVES[teams[team].key].text}`, {
          fontFamily: SANS,
          fontSize: '15px',
          color: '#dfe1e5',
        })
        .setOrigin(right ? 1 : 0, 0.5);
    }
    this.add
      .text(640, L.vsY, 'VS', { fontFamily: SANS, fontSize: '112px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5);

    this.qrLayer = this.add.container(0, 0);
    this.cardLayer = this.add.container(0, 0);
    this.bottomLayer = this.add.container(0, 0);
    this.statusText = this.add
      .text(640, L.statusY, '', { fontFamily: MONO, fontSize: '13px', color: COLORS.muted, align: 'center' })
      .setOrigin(0.5);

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
  }

  update(): void {
    if (this.starting) return;
    if (this.autoStartAt !== null && this.time.now >= this.autoStartAt) {
      this.startRound();
      return;
    }
    this.drawBottom();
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
    this.lastBottom = '';
    this.drawBottom();
  }

  // ---------- static parts ----------

  private drawBackground(): void {
    const g = this.add.graphics();
    const W = 1280;
    const H = 720;
    g.fillStyle(THEME[1].bg, 1);
    g.fillRect(0, 0, W, H);
    g.fillStyle(THEME[0].bg, 1);
    g.fillPoints(
      [
        new Phaser.Math.Vector2(0, 0),
        new Phaser.Math.Vector2(L.splitTop, 0),
        new Phaser.Math.Vector2(L.splitBottom, H),
        new Phaser.Math.Vector2(0, H),
      ],
      true,
    );
  }

  /** "AIR ARENA" logo: team-colored gradient, glow, shine sweep, side rules, drop-in and slow breathing. */
  private drawTitle(): void {
    const T = L.title;
    const y = L.titleY;
    const title = this.add
      .text(640, y, 'AIR ARENA', { fontFamily: SANS, fontSize: `${T.size}px`, fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5)
      .setLetterSpacing(T.spacing)
      .setPadding(30, 24, 30, 30)
      .setShadow(0, 5, 'rgba(0,0,0,0.6)', 14, false, true)
      .setDepth(2);
    // pink side -> white -> blue side, like the background split
    const grad = title.context.createLinearGradient(30, 0, title.width - 30, 0);
    grad.addColorStop(0, '#FF5FA8');
    grad.addColorStop(0.5, '#ffffff');
    grad.addColorStop(1, '#4DA3FF');
    title.setFill(grad);
    title.preFX?.setPadding(24);
    title.preFX?.addGlow(0xffffff, 0.7, 0, false, 0.1, 12);
    title.preFX?.addShine(T.shineSpeed, 0.35, 4);

    // side rules with a diamond, in each team's color
    const rules = this.add.graphics().setDepth(1);
    const half = title.width / 2 - 30;
    for (const side of [-1, 1] as const) {
      const color = side < 0 ? 0xff318c : 0x087cfa;
      const inner = 640 + side * (half + T.ruleGap);
      const outer = inner + side * T.ruleLength;
      for (let i = 0; i < 12; i++) {
        // fading segments towards the outside
        const a = inner + ((outer - inner) * i) / 12;
        const b = inner + ((outer - inner) * (i + 1)) / 12;
        rules.lineStyle(3, color, 1 - i / 12);
        rules.lineBetween(a, y, b, y);
      }
      rules.fillStyle(color, 1);
      rules.fillPoints(
        [
          new Phaser.Math.Vector2(inner, y - 8),
          new Phaser.Math.Vector2(inner + side * 8, y),
          new Phaser.Math.Vector2(inner, y + 8),
          new Phaser.Math.Vector2(inner - side * 8, y),
        ],
        true,
      );
    }

    // drop in, then breathe
    title.setScale(1.6).setAlpha(0);
    rules.setAlpha(0);
    this.tweens.add({ targets: title, scale: 1, alpha: 1, duration: 650, ease: 'Back.Out' });
    this.tweens.add({ targets: rules, alpha: 1, duration: 500, delay: 400 });
    this.tweens.add({
      targets: title,
      scale: T.breathe,
      duration: 1800,
      delay: 700,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });
  }

  // ---------- player cards ----------

  private drawCards(): void {
    this.cardLayer.removeAll(true);
    const players = net.players();
    const offline = net.status !== 'online';

    for (let slot = 1; slot <= MAX_PLAYERS; slot++) {
      const team = teamFor(slot);
      const theme = THEME[team];
      const right = team === 1;
      const x = L.card.x[team];
      const y = L.card.y + Math.floor((slot - 1) / 2) * (L.card.height + L.card.gap);
      const cy = y + L.card.height / 2;
      const player = players.find((p) => p.id === slot);
      const character = characterFor(slot).name;

      const g = this.add.graphics();
      if (player) {
        g.fillStyle(theme.fill, 0.9);
        g.fillRoundedRect(x, y, L.card.width, L.card.height, 14);
        g.lineStyle(2.5, theme.border, 1);
        g.strokeRoundedRect(x, y, L.card.width, L.card.height, 14);
      } else {
        dashedRoundedRect(g, x, y, L.card.width, L.card.height, 14, theme.border, 0.45);
      }

      const ax = right ? x + L.card.width - 62 : x + 62;
      const slotColor = Phaser.Display.Color.HexStringToColor(COLORS.slots[slot - 1]).color;
      const avatar = addAvatar(this, avatarFor(slot), ax, cy, L.card.avatar, slotColor);
      const parts: Phaser.GameObjects.GameObject[] = [g, ...avatar];
      if (!player) {
        // dim the character until someone takes the slot
        const dim = this.add.graphics();
        dim.fillStyle(theme.bg, 0.65);
        dim.fillCircle(ax, cy, L.card.avatar + 3);
        parts.push(dim);
      }

      const tx = right ? x + L.card.width - 122 : x + 122;
      const origin = right ? 1 : 0;
      const name = this.add
        .text(tx, cy - 12, player ? player.name : 'Scan to join', {
          fontFamily: SANS,
          fontSize: player ? '28px' : '22px',
          fontStyle: player ? 'bold' : 'normal',
          color: player ? '#ffffff' : '#c9ccd6',
        })
        .setOrigin(origin, 0.5);
      const sub = this.add
        .text(tx, cy + 18, player ? `${character} · ready` : offline && slot > 2 ? `${character} · needs the server` : character, {
          fontFamily: SANS,
          fontSize: '15px',
          color: player ? '#dfe1e5' : '#8c8f99',
        })
        .setOrigin(origin, 0.5);
      this.cardLayer.add([...parts, name, sub]);
    }
  }

  // ---------- QR code ----------

  private drawQr(): void {
    const url = net.joinUrl();
    if (net.status === 'online' && net.room && url) {
      if (this.qrRoom === net.room) return;
      this.qrRoom = net.room;
      this.showQrPlaceholder('Generating QR…', net.room, url);
      void this.loadQr(net.room, url);
      return;
    }
    this.qrRoom = null;
    this.showQrPlaceholder(
      net.status === 'connecting' ? 'Connecting…' : 'Offline\nkeyboard 1v1\n\nWASD + L-Shift\nArrows + Enter',
      null,
      null,
    );
  }

  private async loadQr(room: string, url: string): Promise<void> {
    const key = `qr-${room}`;
    if (!this.textures.exists(key)) {
      let dataUrl: string;
      try {
        dataUrl = await QRCode.toDataURL(url, {
          margin: 0,
          width: L.qr.size * 2,
          color: { dark: '#111318', light: '#ffffff' },
        });
      } catch {
        if (this.alive && this.qrRoom === room) this.showQrPlaceholder('QR failed\nopen the URL', room, url);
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

  /** White rounded box with a dark rim, as in the sketch. */
  private qrBox(fill: number): Phaser.GameObjects.Graphics {
    const { x, y, size, pad } = L.qr;
    const box = this.add.graphics();
    const side = size + 2 * pad;
    box.fillStyle(0x1a1f33, 1);
    box.fillRoundedRect(x - side / 2 - 6, y - side / 2 - 6, side + 12, side + 12, 22);
    box.fillStyle(fill, 1);
    box.fillRoundedRect(x - side / 2, y - side / 2, side, side, 16);
    return box;
  }

  private codeTexts(room: string | null, url: string | null): Phaser.GameObjects.Text[] {
    if (!room) return [];
    const code = this.add
      .text(L.qr.x, L.codeY, room, { fontFamily: SANS, fontSize: '28px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5)
      .setLetterSpacing(6);
    const texts = [code];
    if (url) {
      texts.push(
        this.add
          .text(L.qr.x, L.urlY, url.replace(/^https?:\/\//, ''), { fontFamily: MONO, fontSize: '12px', color: '#8c8f99' })
          .setOrigin(0.5),
      );
    }
    return texts;
  }

  private showQrPlaceholder(message: string, room: string | null, url: string | null): void {
    this.qrLayer.removeAll(true);
    const box = this.qrBox(0x23283a);
    const text = this.add
      .text(L.qr.x, L.qr.y, message, { fontFamily: MONO, fontSize: '16px', color: '#c9ccd6', align: 'center' })
      .setOrigin(0.5);
    this.qrLayer.add([box, text, ...this.codeTexts(room, url)]);
  }

  private showQrImage(key: string, room: string, url: string): void {
    this.qrLayer.removeAll(true);
    const box = this.qrBox(0xffffff);
    const img = this.add.image(L.qr.x, L.qr.y, key).setDisplaySize(L.qr.size, L.qr.size);
    this.qrLayer.add([box, img, ...this.codeTexts(room, url)]);
  }

  // ---------- bottom row: start pill, round length, best today ----------

  private drawBottom(): void {
    let pill: string;
    let pillColor = 0xffffff;
    if (this.autoStartAt !== null) {
      const s = Math.max(1, Math.ceil((this.autoStartAt - this.time.now) / 1000));
      pill = `Starting in ${s}…`;
      pillColor = 0xfcf84a;
    } else {
      pill = net.players().length > 0 ? 'DASH or SPACE to start' : 'SPACE to start';
    }
    const best = loadArenaBest();
    const info = `${SINGULARITY.round} s fight   ·   ${best ? `Best today: ${best.name} ${best.score} pts` : 'No rounds yet today'}`;
    const key = `${pill}|${info}`;
    if (key === this.lastBottom) return;
    this.lastBottom = key;

    this.bottomLayer.removeAll(true);
    const label = this.add
      .text(0, L.bottomY, pill, { fontFamily: MONO, fontSize: '18px', fontStyle: 'bold', color: '#111318' })
      .setOrigin(0, 0.5);
    const infoText = this.add
      .text(0, L.bottomY, info, { fontFamily: MONO, fontSize: '18px', color: '#dfe1e5' })
      .setOrigin(0, 0.5);
    const padX = 16;
    const pillW = label.width + 2 * padX;
    const gap = 28;
    const left = 640 - (pillW + gap + infoText.width) / 2;
    const bg = this.add.graphics();
    bg.fillStyle(pillColor, 1);
    bg.fillRoundedRect(left, L.bottomY - 20, pillW, 40, 8);
    label.setX(left + padX);
    infoText.setX(left + pillW + gap);
    this.bottomLayer.add([bg, label, infoText]);
  }

  // ---------- status line (warnings, players, sound) ----------

  private drawStatus(): void {
    const parts: string[] = [];
    const host = location.hostname;
    const local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    if (local) parts.push("Opened on localhost: phones can't reach it, use the laptop's LAN IP");
    if (net.status === 'online') parts.push(`${net.players().length}/${MAX_PLAYERS} agents`);
    else if (net.status === 'connecting') parts.push('Connecting…');
    else parts.push('No server: keyboard 1v1');
    parts.push(sfx.isMuted ? 'sound off (M)' : 'M mutes sound');
    this.statusText.setText(parts.join('  ·  ')).setColor(local ? COLORS.danger : COLORS.muted);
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

/** Rounded rectangle outline drawn with dashes (empty slots). */
function dashedRoundedRect(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: number,
  alpha: number,
): void {
  const dash = 6;
  const gap = 5;
  g.lineStyle(1.5, color, alpha);
  const line = (x1: number, y1: number, x2: number, y2: number): void => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    for (let d = 0; d < len; d += dash + gap) {
      const e = Math.min(len, d + dash);
      g.lineBetween(x1 + ux * d, y1 + uy * d, x1 + ux * e, y1 + uy * e);
    }
  };
  line(x + r, y, x + w - r, y);
  line(x + w, y + r, x + w, y + h - r);
  line(x + w - r, y + h, x + r, y + h);
  line(x, y + h - r, x, y + r);
  // corners as short solid arcs
  const corners: [number, number, number][] = [
    [x + w - r, y + r, -Math.PI / 2],
    [x + w - r, y + h - r, 0],
    [x + r, y + h - r, Math.PI / 2],
    [x + r, y + r, Math.PI],
  ];
  for (const [cx, cy, a] of corners) {
    g.beginPath();
    g.arc(cx, cy, r, a, a + Math.PI / 2);
    g.strokePath();
  }
}
