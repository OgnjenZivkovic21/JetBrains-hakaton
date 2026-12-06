/*
 * Singularity mode: team intro before the fight. Both IDE logos fill the screen with "VS" between
 * them on a background made from the logos' colors; then the logos glide into the HUD corners next
 * to the team names and the fight starts. Plays during the kickoff (SINGULARITY.kickoff seconds).
 */
import Phaser from 'phaser';
import { ARENA } from '../game/config';
import { ideTexture, type Ide } from '../game/matchup';
import { sfx } from './Sound';

const SANS = '"Space Grotesk", "Inter", "Segoe UI", system-ui, sans-serif';

/** Timeline in seconds and layout in logical pixels. */
export const INTRO = {
  popIn: 0.45,
  glideAt: 1.6,
  glide: 0.75,
  bigSize: 260,
  bigY: 330,
  bigX: [330, 950],
  nameY: 500,
  /** Where the logos end up: the HUD corners. */
  hudSize: 38,
  hudX: [34, ARENA.width - 34],
  depth: 2000,
} as const;

export class TeamIntro {
  /** The logos after the glide, kept as the HUD's team icons. */
  readonly logos: [Phaser.GameObjects.Image, Phaser.GameObjects.Image];

  constructor(
    scene: Phaser.Scene,
    teams: readonly [Ide, Ide],
    /** Called when the logos land in the corners (show the HUD team names). */
    onLanded: () => void,
  ) {
    const bgKey = makeBackground(scene, teams);
    const bg = scene.add.image(0, 0, bgKey).setOrigin(0).setDepth(INTRO.depth);
    const vs = scene.add
      .text(ARENA.width / 2, INTRO.bigY, 'VS', { fontFamily: SANS, fontSize: '140px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5)
      .setDepth(INTRO.depth + 1)
      .setShadow(0, 6, '#000000', 18, false, true)
      .setScale(0.3)
      .setAlpha(0);

    const hudScale = INTRO.hudSize / INTRO.bigSize;
    this.logos = [0, 1].map((t) =>
      scene.add
        .image(INTRO.bigX[t], INTRO.bigY, ideTexture(teams[t].key))
        .setDisplaySize(INTRO.bigSize, INTRO.bigSize)
        .setDepth(INTRO.depth + 2),
    ) as [Phaser.GameObjects.Image, Phaser.GameObjects.Image];
    const fullScale = this.logos[0].scale;
    const names = [0, 1].map((t) =>
      scene.add
        .text(INTRO.bigX[t], INTRO.nameY, teams[t].team, { fontFamily: SANS, fontSize: '40px', fontStyle: 'bold', color: '#ffffff' })
        .setOrigin(0.5)
        .setStroke('#000000', 6)
        .setDepth(INTRO.depth + 1)
        .setAlpha(0),
    );

    // Pop in.
    sfx.countdown(false);
    this.logos.forEach((logo, t) => {
      logo.setScale(0).setAngle(t === 0 ? -20 : 20);
      scene.tweens.add({ targets: logo, scale: fullScale, angle: 0, duration: INTRO.popIn * 1000, delay: t * 120, ease: 'Back.Out' });
    });
    scene.tweens.add({ targets: vs, scale: 1, alpha: 1, duration: INTRO.popIn * 1000, delay: 240, ease: 'Back.Out' });
    scene.tweens.add({ targets: names, alpha: 1, duration: 300, delay: 300 });

    // Glide into the corners, fade the rest.
    scene.time.delayedCall(INTRO.glideAt * 1000, () => {
      sfx.spawn();
      this.logos.forEach((logo, t) => {
        scene.tweens.add({
          targets: logo,
          x: INTRO.hudX[t],
          y: ARENA.hudHeight / 2,
          scale: fullScale * hudScale,
          duration: INTRO.glide * 1000,
          ease: 'Cubic.InOut',
          onComplete: () => {
            logo.setDepth(1001);
            if (t === 1) onLanded();
          },
        });
      });
      scene.tweens.add({
        targets: [bg, vs, ...names],
        alpha: 0,
        duration: INTRO.glide * 900,
        ease: 'Quad.In',
        onComplete: () => {
          bg.destroy();
          vs.destroy();
          names.forEach((n) => n.destroy());
        },
      });
    });
  }
}

/** Background from the two logos' palettes: diagonal split, linear gradients, glow behind each logo. */
export function makeBackground(scene: Phaser.Scene, teams: readonly [Ide, Ide]): string {
  const key = `intro-bg-${teams[0].key}-${teams[1].key}`;
  if (scene.textures.exists(key)) return key;
  const W = ARENA.width;
  const H = ARENA.height;
  const tex = scene.textures.createCanvas(key, W, H);
  if (!tex) return key;
  const ctx = tex.getContext();
  const split = [735, 545];

  const side = (t: 0 | 1): void => {
    const p = teams[t].palette;
    ctx.save();
    ctx.beginPath();
    if (t === 0) {
      ctx.moveTo(0, 0);
      ctx.lineTo(split[0], 0);
      ctx.lineTo(split[1], H);
      ctx.lineTo(0, H);
    } else {
      ctx.moveTo(split[0], 0);
      ctx.lineTo(W, 0);
      ctx.lineTo(W, H);
      ctx.lineTo(split[1], H);
    }
    ctx.closePath();
    ctx.clip();
    const g = t === 0 ? ctx.createLinearGradient(0, 0, split[0], H) : ctx.createLinearGradient(W, 0, split[1], H);
    g.addColorStop(0, p[0]);
    g.addColorStop(0.55, p[1]);
    g.addColorStop(1, p[2]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // darken for contrast with the logos and white text
    ctx.fillStyle = 'rgba(10, 10, 18, 0.55)';
    ctx.fillRect(0, 0, W, H);
    // soft glow in the logo's first color behind it
    const glow = ctx.createRadialGradient(INTRO.bigX[t], INTRO.bigY, 20, INTRO.bigX[t], INTRO.bigY, 300);
    glow.addColorStop(0, hexA(p[0], 0.55));
    glow.addColorStop(1, hexA(p[0], 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  };
  side(0);
  side(1);
  // bright seam on the diagonal
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(split[0], 0);
  ctx.lineTo(split[1], H);
  ctx.stroke();
  tex.refresh();
  return key;
}

function hexA(hex: string, alpha: number): string {
  const c = Phaser.Display.Color.HexStringToColor(hex);
  return `rgba(${c.red}, ${c.green}, ${c.blue}, ${alpha})`;
}
