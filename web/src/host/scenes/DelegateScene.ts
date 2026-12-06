/*
 * Between the lobby and the arena: the JetBrains Air logo, as a face behind the stage, wonders which
 * agents it will delegate the task to, while two white gloves hold up each team's marbles (left glove
 * = team 0, right glove = team 1). It looks at one hand, then the other, then the gloves throw the
 * marbles into the arena and ArenaScene starts (its kickoff VS intro follows).
 * This is what Air does for real: it hands a task to AI agents (Claude, Codex, Gemini, Junie, …).
 * Timeline and layout: DELEGATE in game/config.ts. SPACE skips.
 */
import Phaser from 'phaser';
import { ARENA, DELEGATE as D, UI } from '../game/config';
import { currentMatchup, ideTexture } from '../game/matchup';
import { SCENES, type GameStartData } from '../game/types';
import { net } from '../net';
import { addAvatar, avatarFor } from '../ui/avatars';
import { sfx } from '../ui/Sound';
import { teamFor } from '../../shared/characters';

const SANS = '"Space Grotesk", "Inter", "Segoe UI", system-ui, sans-serif';
const LOGO_KEY = 'jb-air';
const GLOVE_BACK = 'glove-back';
const GLOVE_FRONT = 'glove-front';
const BG_KEY = 'delegate-bg';

/** Glove texture size and the point (in it) where the marbles rest: the middle of the palm. */
const GLOVE_OFFSET = 60;
const GLOVE = { w: 660, h: 360, palmX: 325 + GLOVE_OFFSET, palmY: 167 } as const;
const INK = '#191b26';

export class DelegateScene extends Phaser.Scene {
  private data0!: GameStartData;
  private done = false;
  private logo!: Phaser.GameObjects.Image;
  private logoScale = 1;
  private hands: Phaser.GameObjects.Container[] = [];
  private beams: Phaser.GameObjects.Graphics[] = [];
  private bubbleText!: Phaser.GameObjects.Text;
  private bubble!: Phaser.GameObjects.Container;

  constructor() {
    super(SCENES.delegate);
  }

  preload(): void {
    if (!this.textures.exists(LOGO_KEY)) this.load.image(LOGO_KEY, `${import.meta.env.BASE_URL}images/jb-air.png`);
  }

  create(data: GameStartData): void {
    this.data0 = { keyboard: data.keyboard, agents: [...data.agents] };
    this.done = false;
    this.hands = [];
    this.beams = [];
    makeGloveTextures(this);

    this.add.image(0, 0, makeBackground(this)).setOrigin(0);
    this.addLogo();
    this.addHands();
    this.addBubble();
    this.addCaptions();

    // Script: lines, looks, exit.
    for (const [at, text] of D.lines) this.time.delayedCall(at * 1000, () => this.say(text));
    for (const [at, team] of D.looks) this.time.delayedCall(at * 1000, () => this.lookAt(team));
    this.time.delayedCall(D.exit * 1000, () => this.exit());

    // SPACE skips (after the guard, so the SPACE that started the round doesn't skip it too).
    this.time.delayedCall(UI.inputGuard * 1000, () => {
      this.input.keyboard?.once('keydown-SPACE', () => this.startArena());
    });

    // A phone that joins now takes a bot's slot, like in the arena.
    if (!data.keyboard) {
      const off = net.on('playerJoined', (p) => {
        const agents = this.data0.agents.filter((a) => a.id !== p.id);
        agents.push({ id: p.id, name: p.name, color: p.color });
        this.data0.agents = agents.sort((a, b) => a.id - b.id);
      });
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
    }
  }

  update(time: number): void {
    // Gentle bobbing of the gloves, out of phase.
    const { amplitude, period } = D.hands.bob;
    this.hands.forEach((hand, t) => {
      const base = (hand.getData('baseY') as number) - (hand.getData('lift') as number);
      if (hand.getData('bob')) hand.y = base + Math.sin((time / 1000 / period) * Math.PI * 2 + t * Math.PI) * amplitude;
    });
  }

  // ---------- pieces ----------

  private addLogo(): void {
    const L = D.logo;
    // Soft halo behind the face.
    const halo = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    for (let i = 8; i > 0; i--) {
      halo.fillStyle(L.glow, 0.035);
      halo.fillCircle(L.x, L.y, L.size * 0.35 + i * 22);
    }
    this.tweens.add({ targets: halo, alpha: { from: 0.6, to: 1 }, duration: 1300, yoyo: true, repeat: -1, ease: 'Sine.InOut' });

    this.logo = this.add.image(L.x, L.y, LOGO_KEY).setDisplaySize(L.size, L.size).setTintFill(0xeef0f8);
    this.logo.preFX?.setPadding(24);
    this.logo.preFX?.addGlow(L.glow, 4, 0, false, 0.1, 14);
    this.logoScale = this.logo.scale;
    this.logo.setScale(0).setAlpha(0);
    this.tweens.add({ targets: this.logo, scale: this.logoScale, alpha: 1, duration: L.in * 1000, ease: 'Back.Out' });
    // Slow floating, like it's thinking.
    this.tweens.add({ targets: this.logo, y: L.y - 6, duration: 1500, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  }

  private addHands(): void {
    const H = D.hands;
    for (const team of [0, 1] as const) {
      const x = H.x[team];
      // Light beam from the face to the hand it is considering.
      const beam = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      beam.fillStyle(0xffffff, 0.07);
      beam.fillTriangle(D.logo.x, D.logo.y, x - 190, H.y + 30, x + 190, H.y + 30);
      beam.fillStyle(0xffffff, 0.06);
      beam.fillEllipse(x, H.y + 10, 400, 120);
      this.beams.push(beam);

      const hand = this.add.container(x, ARENA.height + 260);
      hand.setData({ baseY: H.y, lift: 0, bob: false });
      const flip = team === 1;
      const ox = flip ? -(GLOVE.w - GLOVE.palmX) : -GLOVE.palmX;
      hand.add(this.add.image(ox, -GLOVE.palmY, GLOVE_BACK).setOrigin(0).setFlipX(flip));

      const members = this.data0.agents.filter((a) => teamFor(a.id) === team);
      const M = D.marble;
      members.forEach((agent, i) => {
        const mx = (i - (members.length - 1) / 2) * M.spacing * (flip ? -1 : 1);
        const color = Phaser.Display.Color.HexStringToColor(agent.color).color;
        const marble = this.add.container(mx, 0, addAvatar(this, avatarFor(agent.id), 0, 0, M.radius, color));
        // A thick team-colored rim, like the balls in the arena.
        const rim = this.add.graphics();
        rim.lineStyle(5, color, 1);
        rim.strokeCircle(0, 0, M.radius);
        rim.fillStyle(0xffffff, 0.35);
        rim.fillEllipse(-M.radius * 0.35, -M.radius * 0.45, M.radius * 0.6, M.radius * 0.32);
        marble.add(rim);
        // Little settle wobble after the hand lands.
        marble.setAngle(Phaser.Math.Between(-10, 10));
        this.tweens.add({
          targets: marble,
          angle: 0,
          y: { from: -18, to: 0 },
          duration: 420,
          delay: (H.in + H.inDuration) * 1000 + i * 70 + team * 120,
          ease: 'Bounce.Out',
        });
        hand.add(marble);
      });
      hand.add(this.add.image(ox, -GLOVE.palmY, GLOVE_FRONT).setOrigin(0).setFlipX(flip));
      this.hands.push(hand);

      this.tweens.add({
        targets: hand,
        y: H.y,
        duration: H.inDuration * 1000,
        delay: (H.in + team * 0.12) * 1000,
        ease: 'Back.Out',
        onComplete: () => hand.setData('bob', true),
      });
    }
  }

  private addBubble(): void {
    const B = D.bubble;
    const g = this.add.graphics();
    g.fillStyle(0xffffff, 1);
    g.lineStyle(5, 0x191b26, 1);
    g.fillRoundedRect(-B.width / 2, -B.height / 2, B.width, B.height, 26);
    g.strokeRoundedRect(-B.width / 2, -B.height / 2, B.width, B.height, 26);
    // Tail toward the face.
    const tailY = B.height / 2;
    g.fillTriangle(-22, tailY - 4, 22, tailY - 4, 4, tailY + 30);
    g.lineStyle(5, 0x191b26, 1);
    g.lineBetween(-22, tailY, 4, tailY + 30);
    g.lineBetween(22, tailY, 4, tailY + 30);
    this.bubbleText = this.add
      .text(0, 0, '', { fontFamily: SANS, fontSize: '28px', fontStyle: 'bold', color: INK, align: 'center' })
      .setOrigin(0.5);
    this.bubble = this.add.container(B.x, B.y, [g, this.bubbleText]).setDepth(D.depthFront).setScale(0).setAlpha(0);
  }

  private addCaptions(): void {
    const ides = currentMatchup();
    for (const team of [0, 1] as const) {
      const x = D.hands.x[team];
      const names = this.data0.agents
        .filter((a) => teamFor(a.id) === team)
        .map((a) => a.name)
        .join('  ·  ');
      const title = this.add
        .text(x + 20, D.captions.titleY, ides[team].team, { fontFamily: SANS, fontSize: '24px', fontStyle: 'bold', color: '#ffffff' })
        .setOrigin(0.5);
      const icon = this.add
        .image(x + 20 - title.width / 2 - 24, D.captions.titleY, ideTexture(ides[team].key))
        .setDisplaySize(32, 32);
      const players = this.add
        .text(x, D.captions.namesY, names, { fontFamily: SANS, fontSize: '17px', color: '#c3c6d4' })
        .setOrigin(0.5);
      const all = [title, icon, players];
      all.forEach((o) => o.setAlpha(0).setDepth(D.depthFront));
      this.tweens.add({ targets: all, alpha: 1, duration: 400, delay: (D.hands.in + D.hands.inDuration) * 1000 });
    }
    const caption = this.add
      .text(D.logo.x, D.logo.y + D.logo.size / 2 + 34, D.caption, {
        fontFamily: SANS,
        fontSize: '16px',
        color: '#9a9db0',
      })
      .setOrigin(0.5)
      .setAlpha(0);
    this.tweens.add({ targets: caption, alpha: 1, duration: 500, delay: D.logo.in * 1000 });
  }

  // ---------- script ----------

  /** Types a line into the speech bubble; the face pulses as it "talks". */
  private say(text: string): void {
    if (this.done) return;
    if (this.bubble.alpha === 0) {
      this.tweens.add({ targets: this.bubble, scale: 1, alpha: 1, duration: 260, ease: 'Back.Out' });
    } else {
      this.tweens.add({ targets: this.bubble, scale: { from: 0.94, to: 1 }, duration: 180, ease: 'Back.Out' });
    }
    this.bubbleText.setText('');
    let shown = 0;
    this.time.addEvent({
      delay: 1000 / D.bubble.typeRate,
      repeat: text.length - 1,
      callback: () => {
        shown++;
        this.bubbleText.setText(text.slice(0, shown));
        const ch = text[shown - 1];
        if (ch !== ' ' && shown % 2 === 0) {
          sfx.talk();
          this.tweens.add({
            targets: this.logo,
            scaleX: this.logoScale * (1 + D.logo.talkPulse),
            scaleY: this.logoScale * (1 - D.logo.talkPulse * 0.6),
            duration: 50,
            yoyo: true,
          });
        }
      },
    });
  }

  /** The face leans toward one glove (that hand lifts into the light), or back to the middle. */
  private lookAt(team: 0 | 1 | null): void {
    if (this.done) return;
    const { lean, hands } = D;
    const dir = team === null ? 0 : team === 0 ? -1 : 1;
    this.tweens.add({
      targets: this.logo,
      x: D.logo.x + dir * lean.x,
      angle: dir * lean.angle,
      duration: lean.duration * 1000,
      ease: 'Sine.InOut',
    });
    this.hands.forEach((hand, t) => {
      const picked = team === t;
      this.tweens.add({ targets: this.beams[t], alpha: picked || team === null ? (picked ? 1 : 0.55) : 0, duration: 250 });
      this.tweens.add({
        targets: hand,
        scale: picked ? hands.pick.scale : 1,
        duration: lean.duration * 1000,
        ease: 'Back.Out',
      });
      // Lift is read by update() on top of the bob.
      this.tweens.addCounter({
        from: hand.getData('lift') as number,
        to: picked ? hands.pick.lift : 0,
        duration: lean.duration * 1000,
        ease: 'Sine.Out',
        onUpdate: (tw) => hand.setData('lift', tw.getValue()),
      });
    });
    if (team !== null) sfx.spawn();
  }

  /** The gloves throw the marbles toward the middle, the screen flashes white, the arena starts. */
  private exit(): void {
    if (this.done) return;
    sfx.whoosh();
    this.tweens.add({ targets: this.bubble, alpha: 0, scale: 0.8, duration: 200 });
    this.hands.forEach((hand, t) => {
      hand.setData('bob', false);
      this.tweens.add({
        targets: hand,
        x: ARENA.width / 2 + (t === 0 ? -150 : 150),
        y: D.hands.y - 120,
        angle: t === 0 ? 16 : -16,
        scale: 1.15,
        duration: 380,
        ease: 'Back.In',
      });
    });
    this.tweens.add({ targets: this.logo, scale: this.logoScale * 1.35, alpha: 0, duration: 500, ease: 'Quad.In' });
    const fade = (D.duration - D.exit) * 1000;
    this.time.delayedCall(Math.max(0, fade - 300), () => this.cameras.main.fadeOut(300, 255, 255, 255));
    this.time.delayedCall(fade, () => this.startArena());
  }

  private startArena(): void {
    if (this.done) return;
    this.done = true;
    this.scene.start(SCENES.arena, this.data0);
  }
}

// ---------- textures ----------

/** Dark stage: a violet glow behind the face, darker corners. */
function makeBackground(scene: Phaser.Scene): string {
  if (scene.textures.exists(BG_KEY)) return BG_KEY;
  const W = ARENA.width;
  const H = ARENA.height;
  const tex = scene.textures.createCanvas(BG_KEY, W, H);
  if (!tex) return BG_KEY;
  const ctx = tex.getContext();
  ctx.fillStyle = '#07070c';
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(D.logo.x, D.logo.y, 30, D.logo.x, D.logo.y, 720);
  g.addColorStop(0, '#2a1f4a');
  g.addColorStop(0.45, '#120f22');
  g.addColorStop(1, 'rgba(7,7,12,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Faint dot grid, like the Air logo's dots.
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  for (let y = 18; y < H; y += 36) for (let x = 18; x < W; x += 36) {
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  tex.refresh();
  return BG_KEY;
}

/** The left glove in two layers: behind and in front of the marbles (the right glove is its mirror). */
function makeGloveTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists(GLOVE_BACK) && scene.textures.exists(GLOVE_FRONT)) return;
  const back = scene.textures.createCanvas(GLOVE_BACK, GLOVE.w, GLOVE.h);
  const front = scene.textures.createCanvas(GLOVE_FRONT, GLOVE.w, GLOVE.h);
  if (!back || !front) return;
  drawGloveBack(back.getContext());
  drawGloveFront(front.getContext());
  back.refresh();
  front.refresh();
}

const OUTLINE = 6;

type Ctx = CanvasRenderingContext2D;
type Pt = readonly [number, number];

function gloveGradient(ctx: Ctx, y0: number, y1: number, top = '#ffffff', bottom = '#c8ccda'): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
}

/** Fills the current path and outlines it in ink. */
function fillInk(ctx: Ctx, fill: CanvasGradient): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = OUTLINE;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.stroke();
}

/** Puffy finger: a thick round-capped curve with an outline. */
function tube(ctx: Ctx, p: readonly [Pt, Pt, Pt, Pt], width: number, fill: CanvasGradient): void {
  ctx.lineCap = 'round';
  for (const [lw, style] of [
    [width + OUTLINE * 2, INK],
    [width, fill],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(...p[0]);
    ctx.bezierCurveTo(...p[1], ...p[2], ...p[3]);
    ctx.lineWidth = lw;
    ctx.strokeStyle = style;
    ctx.stroke();
  }
}

/** Crease or shine line: straight (2 points) or curved through a control point (3 points). rgb as "r,g,b". */
function crease(ctx: Ctx, pts: readonly Pt[], alpha = 0.42, width = 3.5, rgb = '25,27,38'): void {
  ctx.beginPath();
  ctx.moveTo(...pts[0]);
  if (pts.length === 3) ctx.bezierCurveTo(...pts[1], ...pts[1], ...pts[2]);
  else ctx.lineTo(...pts[1]);
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.strokeStyle = `rgba(${rgb},${alpha})`;
  ctx.stroke();
}

/** Path of the palm and thumb as one shape (no outline between them). */
function palmPath(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(130, 252);
  ctx.bezierCurveTo(200, 284, 360, 282, 432, 260); // underside (back of the hand)
  ctx.bezierCurveTo(446, 254, 444, 232, 424, 224); // rounded end under the fingers
  ctx.bezierCurveTo(370, 210, 262, 206, 206, 196); // palm top, a slight dip for the marbles
  ctx.bezierCurveTo(186, 192, 178, 170, 180, 142); // thumb, inner side
  ctx.bezierCurveTo(182, 112, 174, 86, 152, 84);
  ctx.bezierCurveTo(130, 82, 122, 104, 126, 128); // thumb tip
  ctx.bezierCurveTo(130, 160, 118, 190, 110, 212); // thumb back
  ctx.bezierCurveTo(104, 230, 112, 246, 130, 252);
  ctx.closePath();
}

/**
 * Left glove seen from the side, palm up, fingers toward the middle of the screen.
 * Behind the marbles: the cuff, the ring finger, the palm with the thumb; in front of them the
 * middle and index fingers curling up over the last marble. Drawn at GLOVE_OFFSET so the cuff fits.
 */
function drawGloveBack(ctx: Ctx): void {
  ctx.translate(GLOVE_OFFSET, 0);
  // Soft shadow under the hand.
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.filter = 'blur(12px)';
  ctx.beginPath();
  ctx.ellipse(320, 300, 190, 16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Cuff: a flared band from the wrist toward the bottom corner, with a thick rolled rim.
  ctx.save();
  ctx.translate(120, 240);
  ctx.rotate(0.64);
  ctx.beginPath();
  ctx.moveTo(-40, -12);
  ctx.bezierCurveTo(-44, 14, -52, 36, -58, 54);
  ctx.lineTo(58, 54);
  ctx.bezierCurveTo(52, 36, 44, 14, 40, -12);
  ctx.closePath();
  fillInk(ctx, gloveGradient(ctx, -10, 60, '#ffffff', '#d6dbeb'));
  crease(ctx, [[-12, 4], [-16, 40]], 0.35);
  crease(ctx, [[12, 4], [16, 40]], 0.35);
  const rim = (width: number, style: string | CanvasGradient): void => {
    ctx.beginPath();
    ctx.moveTo(-60, 54);
    ctx.bezierCurveTo(-20, 66, 20, 66, 60, 54);
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.strokeStyle = style;
    ctx.stroke();
  };
  rim(24 + OUTLINE * 2, INK);
  rim(24, gloveGradient(ctx, 42, 78, '#ffffff', '#d1d6e8'));
  crease(ctx, [[-50, 50], [0, 58], [50, 50]], 0.9, 3.5, '255,255,255');
  ctx.restore();

  // Ring finger, behind: its tip peeks out above the others.
  tube(ctx, [[470, 224], [522, 220], [540, 172], [520, 128]], 34, gloveGradient(ctx, 110, 240));
  crease(ctx, [[510, 138], [521, 147], [533, 140]], 0.4, 3);

  // Palm and thumb.
  palmPath(ctx);
  fillInk(ctx, gloveGradient(ctx, 80, 285));
  crease(ctx, [[134, 138], [152, 146], [172, 138]], 0.4); // thumb joint
  crease(ctx, [[140, 98], [146, 92], [156, 92]], 0.9, 4, '255,255,255'); // shine on the thumb
  for (const dy of [0, 11, 22]) crease(ctx, [[214, 236 + dy * 0.6], [300, 244 + dy], [380, 238 + dy * 0.6]], 0.3, 3); // stitches
  crease(ctx, [[222, 206], [310, 213], [396, 216]], 0.8, 4, '255,255,255'); // shine on the palm edge
}

function drawGloveFront(ctx: Ctx): void {
  ctx.translate(GLOVE_OFFSET, 0);
  // Middle finger, then the index finger nearest to us, curling up over the last marble.
  tube(ctx, [[430, 248], [514, 250], [540, 194], [512, 148]], 40, gloveGradient(ctx, 140, 270));
  crease(ctx, [[503, 158], [516, 168], [530, 161]], 0.4);
  tube(ctx, [[400, 244], [494, 272], [520, 214], [482, 172]], 46, gloveGradient(ctx, 150, 285));
  crease(ctx, [[472, 182], [486, 192], [502, 186]], 0.4);
}
