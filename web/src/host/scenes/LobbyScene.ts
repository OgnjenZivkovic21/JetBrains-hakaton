/*
 * Lobby (Role C), Singularity layout (images/skica_pocetna.png): diagonal pink / blue split,
 * title, Team Pink cards on the left, Team Blue mirrored on the right, VS + QR code + room code
 * in the middle, start hint and today's best round at the bottom.
 */
import Phaser from 'phaser';
import QRCode from 'qrcode';
import { AVATARS, COLORS, PASSIVES, SINGULARITY, UI } from '../game/config';
import { SCENES, type AgentInfo, type GameStartData } from '../game/types';
import { net } from '../net';
import { loadArenaBest } from '../ui/arenaBest';
import { ideTexture, newMatchup, preloadIcons } from '../game/matchup';
import { sfx } from '../ui/Sound';
import { addAvatar, avatarFor } from '../ui/avatars';
import { MAX_PLAYERS } from '../../shared/protocol';
import { characterFor, shuffleCharacters, teamFor } from '../../shared/characters';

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
  { glow: '#FF318C', border: 0xff4d9a, text: '#FF4D9A' },
  { glow: '#087CFA', border: 0x4d8dff, text: '#4D8DFF' },
] as const;
/** JetBrains New UI (dark) panel colors for the cards. */
const PANEL = { bg: 0x1e1f22, card: 0x2b2d30, border: 0x43454a, empty: 0x5a5d63, ready: 0x21d789 } as const;

/** Slots played by bots (kept between lobbies). A phone that joins into one takes it over. */
const botSlots = new Set<number>();

export class LobbyScene extends Phaser.Scene {
  private qrLayer!: Phaser.GameObjects.Container;
  private cardLayer!: Phaser.GameObjects.Container;
  /** Slots shown as joined last time the cards were drawn, and when each new one joined (it pops in). */
  private shownSlots = new Set<number>();
  private readonly joinedAt = new Map<number, number>();
  /** "Scan to join" texts and dashed borders of empty slots, pulsed in update(). */
  private emptyPulse: { setAlpha(value: number): unknown }[] = [];
  private bottomLayer!: Phaser.GameObjects.Container;
  private statusText!: Phaser.GameObjects.Text;
  /** Room code whose QR code is currently shown (or being generated). */
  private qrRoom: string | null = null;
  /** Link shown in the QR code (it changes when the server's public URL arrives). */
  private qrUrl: string | null = null;
  private alive = false;
  /** Scene time (ms) when the auto-start fires, or null if no countdown is running. */
  /** Players who pressed READY on their phone this lobby. */
  private readonly ready = new Set<number>();
  /** Scene time when the "3 2 1" countdown started (everyone ready), or null. */
  private countdownAt: number | null = null;
  private lastCountdown = 0;
  private vsText!: Phaser.GameObjects.Text;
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
    this.ready.clear();
    this.countdownAt = null;
    this.lastBottom = '';
    this.openedAt = this.time.now;
    this.starting = false;
    // Players still connected from the last round are already "shown": only new joins pop in.
    this.shownSlots = new Set(net.players().map((p) => p.id));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.alive = false;
    });

    net.backToLobby();

    this.drawBackground();
    this.drawTitle();
    // A new random pair of IDE projects for every round.
    const teams = newMatchup();
    // New random AI for every slot each lobby, so the same slot isn't always the same character.
    shuffleCharacters();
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
    // "VS", replaced by the 3 2 1 countdown once everyone is ready.
    this.vsText = this.add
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
      net.on('playerJoined', (p) => {
        sfx.join();
        // The phone took a bot's slot: the bot moves to another free slot (same team if possible).
        if (botSlots.delete(p.id)) this.addBot(teamFor(p.id));
        // A new agent is not ready yet: any running countdown stops until everyone is ready again.
        this.checkReady();
        this.refresh();
      }),
      net.on('playerLeft', (p) => {
        this.ready.delete(p.id);
        this.checkReady();
        this.refresh();
      }),
      net.on('action', (id) => this.toggleReady(id)),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => offs.forEach((off) => off()));

    this.input.keyboard?.on('keydown-SPACE', () => this.requestStart());
    this.input.keyboard?.on('keydown-B', () => this.addBot());
    this.input.keyboard?.on('keydown-N', () => this.removeBot());
    this.drawScoreboardButton();
    // Bots whose slot is now a phone's move elsewhere.
    for (const slot of [...botSlots]) {
      if (!this.canBot(slot)) {
        botSlots.delete(slot);
        this.addBot(teamFor(slot));
      }
    }

    this.refresh();
  }

  update(): void {
    if (this.starting) return;
    // Empty slots breathe gently so passers-by notice them.
    const k = 0.5 + 0.5 * Math.sin(this.time.now / 450);
    for (const o of this.emptyPulse) o.setAlpha(0.45 + 0.55 * k);
    if (this.countdownAt !== null) {
      const left = SINGULARITY.readyCountdown - (this.time.now - this.countdownAt) / 1000;
      if (left <= 0) {
        this.startRound();
        return;
      }
      const n = Math.ceil(left);
      if (n !== this.lastCountdown) {
        this.lastCountdown = n;
        sfx.countdown(false);
        this.vsText.setText(String(n)).setColor('#FCF84A');
        this.tweens.add({ targets: this.vsText, scale: { from: 1.6, to: 1 }, duration: 350, ease: 'Back.Out' });
      }
    }
    this.drawBottom();
  }

  /**
   * Phone READY button (the action button) toggles ready / not ready; un-readying stops the countdown.
   * Ignored right after the lobby opens (buttons still held from the last round).
   */
  private toggleReady(id: number): void {
    if (this.starting || this.time.now - this.openedAt < UI.inputGuard * 1000) return;
    if (!net.players().some((p) => p.id === id)) return;
    if (this.ready.has(id)) {
      this.ready.delete(id);
      sfx.descoped();
    } else {
      this.ready.add(id);
      sfx.spawn();
    }
    this.checkReady();
    this.refresh();
  }

  // ---------- bots ----------

  /** A bot can sit in a slot no phone has (offline, slots 1 and 2 are the keyboard players). */
  private canBot(slot: number): boolean {
    if (net.players().some((p) => p.id === slot)) return false;
    return net.status === 'online' || slot > 2;
  }

  /** B: adds a bot to the smaller team (or the given one), in its first free slot. */
  private addBot(team?: 0 | 1): void {
    if (this.starting) return;
    const size = (t: number): number => {
      let n = 0;
      for (let s = 1; s <= MAX_PLAYERS; s++) if (teamFor(s) === t && (botSlots.has(s) || !this.canBot(s))) n++;
      return n;
    };
    const order: number[] = team !== undefined ? [team, 1 - team] : size(0) <= size(1) ? [0, 1] : [1, 0];
    for (const t of order) {
      for (let slot = 1; slot <= MAX_PLAYERS; slot++) {
        if (teamFor(slot) !== t || botSlots.has(slot) || !this.canBot(slot)) continue;
        botSlots.add(slot);
        sfx.spawn();
        this.checkReady();
        this.refresh();
        return;
      }
    }
  }

  /** N: removes the last bot. */
  private removeBot(): void {
    if (this.starting || botSlots.size === 0) return;
    botSlots.delete(Math.max(...botSlots));
    sfx.descoped();
    this.checkReady();
    this.refresh();
  }

  /** Click on an empty slot adds a bot there; click on a bot removes it. */
  private toggleBot(slot: number): void {
    if (this.starting) return;
    if (botSlots.delete(slot)) sfx.descoped();
    else if (this.canBot(slot)) {
      botSlots.add(slot);
      sfx.spawn();
    } else return;
    this.checkReady();
    this.refresh();
  }

  /** Starts the countdown when 2+ agents are all ready; stops it as soon as that is no longer true. */
  private checkReady(): void {
    // Bots are always ready; at least one phone must be there and ready to start on its own.
    const players = net.players();
    const all = players.length >= 1 && players.length + botSlots.size >= 2 && players.every((p) => this.ready.has(p.id));
    if (all && this.countdownAt === null) {
      this.countdownAt = this.time.now;
      this.lastCountdown = 0;
    } else if (!all && this.countdownAt !== null) {
      this.countdownAt = null;
      this.tweens.killTweensOf(this.vsText);
      this.vsText.setText('VS').setColor('#ffffff').setScale(1);
      sfx.descoped();
    }
  }

  /** Top-right button (click or S) that opens today's scoreboard. */
  private drawScoreboardButton(): void {
    const open = (): void => {
      if (this.starting || this.countdownAt !== null) return;
      this.starting = true;
      this.scene.start(SCENES.scoreboard, {});
    };
    const label = this.add
      .text(1250, 30, '🏆 Scoreboard  [S]', { fontFamily: SANS, fontSize: '16px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(1, 0.5);
    const bg = this.add.graphics();
    const draw = (hover: boolean): void => {
      bg.clear();
      bg.fillStyle(hover ? 0x3574f0 : 0x2b2d30, 0.9);
      bg.fillRoundedRect(label.x - label.width - 14, 12, label.width + 28, 36, 8);
      bg.lineStyle(1, 0x5a5d63, 1);
      bg.strokeRoundedRect(label.x - label.width - 14, 12, label.width + 28, 36, 8);
    };
    draw(false);
    label.setDepth(1);
    const hit = this.add
      .zone(label.x - label.width / 2, 30, label.width + 28, 36)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => draw(true))
      .on('pointerout', () => draw(false))
      .on('pointerdown', open);
    void hit;
    this.input.keyboard?.on('keydown-S', open);
  }

  /** SPACE: the host starts right away (keyboard play, or to skip waiting). */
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

  /** Flat dark surface (JetBrains style) with the team colors only as soft glows and a thin diagonal seam. */
  private drawBackground(): void {
    const key = 'lobby-bg';
    if (!this.textures.exists(key)) {
      const W = 1280;
      const H = 720;
      const tex = this.textures.createCanvas(key, W, H);
      if (tex) {
        const ctx = tex.getContext();
        ctx.fillStyle = '#18191c';
        ctx.fillRect(0, 0, W, H);
        const glow = (x: number, color: string): void => {
          const c = Phaser.Display.Color.HexStringToColor(color);
          const g = ctx.createRadialGradient(x, H * 0.55, 0, x, H * 0.55, W * 0.6);
          g.addColorStop(0, `rgba(${c.red}, ${c.green}, ${c.blue}, 0.3)`);
          g.addColorStop(1, `rgba(${c.red}, ${c.green}, ${c.blue}, 0)`);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W, H);
        };
        glow(0, THEME[0].glow);
        glow(W, THEME[1].glow);
        // faint dot grid
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        for (let x = 20; x < W; x += 40) for (let y = 20; y < H; y += 40) ctx.fillRect(x, y, 1.5, 1.5);
        // thin diagonal seam (keeps the "versus" energy)
        const seam = ctx.createLinearGradient(L.splitTop, 0, L.splitBottom, H);
        seam.addColorStop(0, 'rgba(255,255,255,0)');
        seam.addColorStop(0.5, 'rgba(255,255,255,0.18)');
        seam.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = seam;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(L.splitTop, 0);
        ctx.lineTo(L.splitBottom, H);
        ctx.stroke();
        tex.refresh();
      }
    }
    this.add.image(0, 0, key).setOrigin(0);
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
    this.tweens.killTweensOf(this.cardLayer.list);
    this.cardLayer.removeAll(true);
    this.emptyPulse = [];
    const players = net.players();
    const offline = net.status !== 'online';
    for (const p of players) if (!this.shownSlots.has(p.id)) this.joinedAt.set(p.id, this.time.now);
    this.shownSlots = new Set(players.map((p) => p.id));
    const POP = 450;

    for (let slot = 1; slot <= MAX_PLAYERS; slot++) {
      const team = teamFor(slot);
      const theme = THEME[team];
      const right = team === 1;
      const x = L.card.x[team];
      const y = L.card.y + Math.floor((slot - 1) / 2) * (L.card.height + L.card.gap);
      const cy = y + L.card.height / 2;
      const player = players.find((p) => p.id === slot);
      const bot = !player && botSlots.has(slot);
      const character = characterFor(slot).name;

      // IDE panel card: dark gray, thin border, team color only as a strip on the outer edge.
      const g = this.add.graphics();
      if (player) {
        const isReady = this.ready.has(slot);
        g.fillStyle(PANEL.card, 0.96);
        g.fillRoundedRect(x, y, L.card.width, L.card.height, 10);
        g.lineStyle(isReady ? 2 : 1, isReady ? PANEL.ready : PANEL.border, 1);
        g.strokeRoundedRect(x, y, L.card.width, L.card.height, 10);
        g.fillStyle(theme.border, 1);
        g.fillRect(right ? x + L.card.width - 5 : x, y + 12, 5, L.card.height - 24);
      } else if (bot) {
        g.fillStyle(PANEL.card, 0.8);
        g.fillRoundedRect(x, y, L.card.width, L.card.height, 10);
        g.lineStyle(1, PANEL.border, 1);
        g.strokeRoundedRect(x, y, L.card.width, L.card.height, 10);
        g.fillStyle(theme.border, 0.5);
        g.fillRect(right ? x + L.card.width - 5 : x, y + 12, 5, L.card.height - 24);
      } else {
        g.fillStyle(PANEL.bg, 0.55);
        g.fillRoundedRect(x, y, L.card.width, L.card.height, 10);
        dashedRoundedRect(g, x, y, L.card.width, L.card.height, 10, PANEL.empty, 0.7);
        this.emptyPulse.push(g);
      }

      const ax = right ? x + L.card.width - 62 : x + 62;
      const slotColor = Phaser.Display.Color.HexStringToColor(COLORS.slots[slot - 1]).color;
      const avatar = addAvatar(this, avatarFor(slot), ax, cy, L.card.avatar, slotColor);
      const parts: Phaser.GameObjects.GameObject[] = [g, ...avatar];
      if (!player && !bot) {
        // dim the character until someone takes the slot
        const dim = this.add.graphics();
        dim.fillStyle(PANEL.bg, 0.6);
        dim.fillCircle(ax, cy, L.card.avatar + 3);
        parts.push(dim);
      }

      const tx = right ? x + L.card.width - 122 : x + 122;
      const origin = right ? 1 : 0;
      const name = this.add
        .text(tx, cy - 12, player ? player.name : bot ? SINGULARITY.bots.names[slot - 1] : 'Scan to join', {
          fontFamily: bot ? MONO : SANS,
          fontSize: player ? '28px' : bot ? '24px' : '22px',
          fontStyle: player || bot ? 'bold' : 'normal',
          color: player ? '#ffffff' : bot ? '#b8c4ff' : '#c9ccd6',
        })
        .setOrigin(origin, 0.5);
      const sub = this.add
        .text(
          tx,
          cy + 18,
          player
            ? `${character} · ${this.ready.has(slot) ? '✓ READY' : 'press READY'}`
            : bot
              ? `${character} · BOT (click to remove)`
              : offline && slot <= 2
                ? `${character} · keyboard player`
                : `${character} · click to add a bot`,
          {
            fontFamily: SANS,
            fontSize: '15px',
            fontStyle: player && this.ready.has(slot) ? 'bold' : 'normal',
            color: player ? (this.ready.has(slot) ? '#21D789' : '#dfe1e5') : '#8c8f99',
          },
        )
        .setOrigin(origin, 0.5);
      if (!player && !bot) this.emptyPulse.push(name);
      if (!player) {
        const zone = this.add
          .zone(x + L.card.width / 2, cy, L.card.width, L.card.height)
          .setInteractive({ useHandCursor: true })
          .on('pointerdown', () => this.toggleBot(slot));
        parts.push(zone);
      }
      // A slot that was just taken pops in: drops from above with a bounce and a white flash.
      // (A redraw during the pop continues it from where it was.)
      const age = player ? this.time.now - (this.joinedAt.get(slot) ?? -Infinity) : Infinity;
      if (age < POP) {
        const left = POP - age;
        const p = age / POP;
        const slotBox = this.add.container(0, 0, [...parts, name, sub]);
        this.cardLayer.add(slotBox);
        slotBox.setY(-24 * (1 - p)).setAlpha(p);
        this.tweens.add({ targets: slotBox, y: 0, alpha: 1, duration: left, ease: 'Back.Out' });
        const flash = this.add.graphics();
        flash.fillStyle(0xffffff, 0.8 * (1 - p));
        flash.fillRoundedRect(x, y, L.card.width, L.card.height, 10);
        this.cardLayer.add(flash);
        this.tweens.add({ targets: flash, alpha: 0, duration: left });
        continue;
      }
      this.cardLayer.add([...parts, name, sub]);
    }
  }

  // ---------- QR code ----------

  private drawQr(): void {
    const url = net.joinUrl();
    if (net.status === 'online' && net.room && url) {
      if (this.qrRoom === net.room && this.qrUrl === url) return;
      this.qrRoom = net.room;
      this.qrUrl = url;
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
    const players = net.players();
    if (this.countdownAt !== null) {
      pill = 'Everyone ready!';
      pillColor = 0x21d789;
    } else if (players.length === 0) {
      pill = 'SPACE to start';
    } else if (players.length + botSlots.size === 1) {
      pill = 'Waiting for a 2nd agent';
    } else {
      const r = players.filter((p) => this.ready.has(p.id)).length;
      pill = `Ready ${r}/${players.length} · press READY`;
      pillColor = 0xfcf84a;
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
    // With a public URL (players on other networks) the QR code doesn't use this page's address.
    const local = !net.publicUrl && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]');
    if (local) parts.push("Opened on localhost: phones can't reach it, use the laptop's LAN IP");
    if (net.status === 'online') parts.push(`${net.players().length + botSlots.size}/${MAX_PLAYERS} agents`);
    else if (net.status === 'connecting') parts.push('Connecting…');
    else parts.push('No server: keyboard 1v1');
    parts.push(botSlots.size > 0 ? `${botSlots.size} bot${botSlots.size === 1 ? '' : 's'} · B / N add / remove` : 'B adds a bot');
    parts.push(sfx.isMuted ? 'sound off (M)' : 'M mutes sound');
    this.statusText.setText(parts.join('  ·  ')).setColor(local ? COLORS.danger : COLORS.muted);
  }

  // ---------- start ----------

  private startRound(): void {
    if (this.starting) return;
    this.starting = true;
    const phones = net.players();
    const humans: GameStartData =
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
    // Bots fill their slots; one whose slot a keyboard player uses moves to a free slot of its team.
    const taken = new Set(humans.agents.map((a) => a.id));
    const bots: AgentInfo[] = [];
    for (const want of [...botSlots].sort((a, b) => a - b)) {
      let slot: number | undefined = want;
      if (taken.has(slot)) {
        slot = undefined;
        for (let s = 1; s <= MAX_PLAYERS; s++) {
          if (teamFor(s) === teamFor(want) && !taken.has(s) && !botSlots.has(s)) {
            slot = s;
            break;
          }
        }
      }
      if (slot === undefined) continue;
      taken.add(slot);
      bots.push({ id: slot, name: SINGULARITY.bots.names[slot - 1], color: COLORS.slots[slot - 1], bot: true });
    }
    const data: GameStartData = { ...humans, agents: [...humans.agents, ...bots].sort((a, b) => a.id - b.id) };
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
