/*
 * Secret ending teaser (Role C): after a normal round, before the result. A glitchy terminal
 * "anomaly found" screen tells the players that the game has a hidden ending and that the
 * JetBrains team at the booth knows how to unlock it: a reason to come and talk to us.
 * Then it hands the round's result on to ArenaResultScene. SPACE skips it.
 */
import Phaser from 'phaser';
import { SINGULARITY } from '../game/config';
import { SCENES, type RoundEndPayload } from '../game/types';
import { sfx } from '../ui/Sound';
import { music } from '../ui/Music';

const T = SINGULARITY.teaser;
const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const LOGO_KEY = 'jb-air';
const W = 1280;
const H = 720;
const MAGENTA = '#ff4fd8';
const CYAN = '#3ff2ff';

/** Terminal lines typed one after another (delay in s from the start). */
const LINES: { at: number; text: string; color: string }[] = [
  { at: 0.15, text: '> analyzing round...', color: '#8c8f96' },
  { at: 0.55, text: '> scanning agent logs...', color: '#8c8f96' },
  { at: 0.95, text: '> anomaly found: hidden endings (locked)', color: MAGENTA },
];

export class TeaserScene extends Phaser.Scene {
  private result!: RoundEndPayload;
  private openedAt = 0;
  private leaving = false;
  private glitch!: Phaser.GameObjects.Graphics;
  private titles: Phaser.GameObjects.Text[] = [];
  private bar!: Phaser.GameObjects.Graphics;
  private barLabel!: Phaser.GameObjects.Text;
  private lock!: Phaser.GameObjects.Container;

  constructor() {
    super(SCENES.teaser);
  }

  preload(): void {
    if (!this.textures.exists(LOGO_KEY)) this.load.image(LOGO_KEY, `${import.meta.env.BASE_URL}images/jb-air.png`);
  }

  create(result: RoundEndPayload): void {
    this.result = result;
    this.openedAt = this.time.now;
    this.leaving = false;
    music.play('off');
    sfx.glitch();

    this.add.rectangle(0, 0, W, H, 0x07070b).setOrigin(0);
    this.scanlines();
    this.glitch = this.add.graphics().setDepth(5);

    // terminal lines, typed
    LINES.forEach((line, i) => {
      const t = this.add.text(120, 92 + i * 30, '', { fontFamily: FONT, fontSize: '20px', color: line.color });
      this.time.delayedCall(line.at * 1000, () => this.type(t, line.text, 18));
    });

    // big RGB-split title
    const style = { fontFamily: FONT, fontSize: '92px', fontStyle: 'bold' };
    const red = this.add.text(W / 2, 300, 'SECRET ENDINGS', { ...style, color: MAGENTA }).setOrigin(0.5).setAlpha(0);
    const cyan = this.add.text(W / 2, 300, 'SECRET ENDINGS', { ...style, color: CYAN }).setOrigin(0.5).setAlpha(0);
    const white = this.add.text(W / 2, 300, 'SECRET ENDINGS', { ...style, color: '#ffffff' }).setOrigin(0.5).setAlpha(0);
    red.setBlendMode(Phaser.BlendModes.ADD);
    cyan.setBlendMode(Phaser.BlendModes.ADD);
    this.titles = [red, cyan, white];
    this.time.delayedCall(1500, () => {
      sfx.mystery();
      this.cameras.main.shake(260, 0.006);
      for (const t of this.titles) {
        t.setAlpha(1);
        this.tweens.add({ targets: t, scale: { from: 1.25, to: 1 }, duration: 380, ease: 'Back.Out' });
      }
    });

    // padlock, pulsing
    this.lock = this.padlock(W / 2, 430).setAlpha(0);
    this.time.delayedCall(1900, () => {
      this.tweens.add({ targets: this.lock, alpha: 1, duration: 250 });
      this.tweens.add({ targets: this.lock, scale: { from: 1, to: 1.08 }, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    });

    const sub = this.add
      .text(W / 2, 508, 'This game has hidden endings. Nobody unlocked one this round.', {
        fontFamily: FONT,
        fontSize: '24px',
        color: '#dfe1e5',
      })
      .setOrigin(0.5)
      .setAlpha(0);
    this.time.delayedCall(2300, () => this.tweens.add({ targets: sub, alpha: 1, duration: 300 }));

    // call to action: come and ask
    const cta = this.add.container(W / 2, 590).setAlpha(0);
    const box = this.add.graphics();
    box.fillStyle(0x16161d, 1).fillRoundedRect(-450, -42, 900, 84, 18);
    box.lineStyle(3, 0xff4fd8, 1).strokeRoundedRect(-450, -42, 900, 84, 18);
    const logo = this.textures.exists(LOGO_KEY) ? this.add.image(-400, 0, LOGO_KEY) : null;
    if (logo) logo.setScale(56 / Math.max(logo.width, logo.height));
    const ask = this.add
      .text(logo ? 30 : 0, 0, 'Ask the JetBrains team at the booth how to unlock them', {
        fontFamily: FONT,
        fontSize: '24px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);
    cta.add(logo ? [box, logo, ask] : [box, ask]);
    this.time.delayedCall(2900, () => {
      sfx.glitch();
      this.tweens.add({ targets: cta, alpha: 1, y: { from: 610, to: 590 }, duration: 350, ease: 'Quad.Out' });
      this.tweens.add({ targets: cta, scale: { from: 1, to: 1.03 }, duration: 600, yoyo: true, repeat: -1, delay: 400 });
    });

    // countdown to the results
    this.bar = this.add.graphics();
    this.barLabel = this.add
      .text(W / 2, H - 34, '', { fontFamily: FONT, fontSize: '15px', color: '#8c8f96' })
      .setOrigin(0.5);

    this.input.keyboard?.on('keydown-SPACE', () => {
      if ((this.time.now - this.openedAt) / 1000 >= T.skipAfter) this.next();
    });
  }

  update(time: number): void {
    const t = (time - this.openedAt) / 1000;
    if (t >= T.seconds) {
      this.next();
      return;
    }
    // title jitter: the colored copies split apart, more in short bursts
    const burst = Math.sin(t * 7) > 0.85 || t < 1.9;
    const amp = burst ? 7 : 2;
    const [red, cyan, white] = this.titles;
    red.setPosition(W / 2 - amp + Math.random() * 2, 300 + (Math.random() - 0.5) * amp);
    cyan.setPosition(W / 2 + amp - Math.random() * 2, 300 + (Math.random() - 0.5) * amp);
    white.setPosition(W / 2, 300);
    white.setAlpha(white.alpha > 0 ? (burst && Math.random() < 0.15 ? 0.55 : 1) : 0);

    // glitch blocks: heavy at the start, then rare flickers
    this.glitch.clear();
    const blocks = t < 0.7 ? 14 : burst ? 4 : 0;
    for (let i = 0; i < blocks; i++) {
      const color = Phaser.Utils.Array.GetRandom([0xff4fd8, 0x3ff2ff, 0xffffff, 0x087cfa]);
      this.glitch.fillStyle(color, 0.08 + Math.random() * 0.25);
      this.glitch.fillRect(Math.random() * W, Math.random() * H, 40 + Math.random() * 360, 3 + Math.random() * 16);
    }

    // progress to the results
    const left = Math.max(0, T.seconds - t);
    const k = left / T.seconds;
    this.bar.clear();
    this.bar.fillStyle(0x2b2d31, 1).fillRect(W / 2 - 200, H - 58, 400, 4);
    this.bar.fillStyle(0xff4fd8, 1).fillRect(W / 2 - 200, H - 58, 400 * k, 4);
    this.barLabel.setText(`results in ${Math.ceil(left)}…`);
  }

  private next(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start(SCENES.arenaResult, this.result);
  }

  /** Types `text` into `target`, one character every `ms`. */
  private type(target: Phaser.GameObjects.Text, text: string, ms: number): void {
    let i = 0;
    this.time.addEvent({
      delay: ms,
      repeat: text.length - 1,
      callback: () => {
        i++;
        target.setText(text.slice(0, i) + (i < text.length ? '_' : ''));
      },
    });
  }

  /** Faint CRT scanlines and a dark vignette. */
  private scanlines(): void {
    const g = this.add.graphics().setDepth(10);
    g.fillStyle(0x000000, 0.22);
    for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
    const v = this.add.graphics().setDepth(9);
    for (let i = 0; i < 12; i++) {
      v.lineStyle(26, 0x000000, 0.05 + i * 0.012);
      v.strokeRect(-i * 13, -i * 13, W + i * 26, H + i * 26);
    }
  }

  /** A padlock drawn with graphics, glowing magenta. */
  private padlock(x: number, y: number): Phaser.GameObjects.Container {
    const g = this.add.graphics();
    g.lineStyle(10, 0xff4fd8, 1);
    g.beginPath();
    g.arc(0, -18, 24, Math.PI, 0, false);
    g.strokePath();
    g.lineBetween(-24, -18, -24, -2);
    g.lineBetween(24, -18, 24, -2);
    g.fillStyle(0xff4fd8, 1).fillRoundedRect(-38, -4, 76, 56, 10);
    g.fillStyle(0x07070b, 1).fillCircle(0, 18, 8).fillRect(-3, 20, 6, 16);
    const glow = this.add.circle(0, 10, 70, 0xff4fd8, 0.14);
    return this.add.container(x, y, [glow, g]);
  }
}
