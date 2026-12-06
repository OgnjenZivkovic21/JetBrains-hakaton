/* Speech bubble (Role C): a rounded box with a tail that follows an agent. */
import Phaser from 'phaser';
import { ARENA, BANTER, UI } from '../game/config';
import type { AgentView } from '../game/types';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const PAD_X = 10;
const PAD_Y = 6;
const TAIL = 8;

/** Optional per-scene tuning (Singularity mode): a circle bubbles must not cover, and a shorter visible time. */
export interface BubbleTuning {
  avoid: { x: number; y: number; r: number } | null;
  visible: number;
}

export class SpeechBubble {
  /** Set by a scene that wants it (the arena), reset on shutdown. */
  static tuning: BubbleTuning | null = null;

  readonly agent: AgentView;
  private readonly root: Phaser.GameObjects.Container;
  private readonly above: Phaser.GameObjects.Graphics;
  private readonly below: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private flipped = false;
  private readonly width: number;
  private readonly height: number;
  private timeLeft: number = SpeechBubble.tuning?.visible ?? BANTER.visible;
  private gone = false;

  constructor(scene: Phaser.Scene, agent: AgentView, line: string) {
    this.agent = agent;
    const text = line.length > BANTER.maxChars ? `${line.slice(0, BANTER.maxChars - 1)}…` : line;

    const label = scene.add.text(0, 0, text, { fontFamily: FONT, fontSize: '15px', color: '#1e1f22' }).setOrigin(0.5, 1);
    this.width = label.width + 2 * PAD_X;
    this.height = label.height + 2 * PAD_Y;
    label.setY(-TAIL - PAD_Y);
    this.label = label;

    const color = Phaser.Display.Color.HexStringToColor(agent.color).color;
    // Two shapes: box above the ball (tail down) and box below it (tail up), used when the top is blocked.
    this.above = this.drawBox(scene, color, 1);
    this.below = this.drawBox(scene, color, -1).setVisible(false);

    this.root = scene.add.container(0, 0, [this.above, this.below, label]).setDepth(900);
    this.follow();
    this.root.setScale(0.6);
    scene.tweens.add({ targets: this.root, scale: 1, duration: 140, ease: 'Back.Out' });
  }

  get done(): boolean {
    return this.gone;
  }

  /** Call every frame; returns false once the bubble is finished. */
  update(dt: number): boolean {
    if (this.gone) return false;
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.destroy();
      return false;
    }
    this.follow();
    // Pop out by shrinking (no see-through gray fade).
    if (this.timeLeft < 0.15) this.root.setScale(Math.max(0.01, this.timeLeft / 0.15));
    return true;
  }

  destroy(): void {
    if (this.gone) return;
    this.gone = true;
    this.root.destroy();
  }

  private drawBox(scene: Phaser.Scene, color: number, dir: 1 | -1): Phaser.GameObjects.Graphics {
    // dir 1: box above the anchor, tail pointing down; dir -1: mirrored below the anchor.
    const g = scene.add.graphics();
    const top = dir === 1 ? -TAIL - this.height : TAIL;
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(-this.width / 2, top, this.width, this.height, 8);
    g.lineStyle(2, color, 1);
    g.strokeRoundedRect(-this.width / 2, top, this.width, this.height, 8);
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(-7, -dir * (TAIL + 1), 7, -dir * (TAIL + 1), 0, 0);
    g.lineStyle(2, color, 1);
    g.lineBetween(-7, -dir * TAIL, 0, 0);
    g.lineBetween(7, -dir * TAIL, 0, 0);
    return g;
  }

  private follow(): void {
    const half = this.width / 2;
    // The tail points at the agent; the box stays inside the arena horizontally.
    const x = Phaser.Math.Clamp(this.agent.x, half + 4, ARENA.width - half - 4);
    let y = this.agent.y - this.agent.radius - UI.bubbleGap - (this.agent.bubbleLift ?? 0);
    // Near the top edge, keep the box below the HUD strip.
    y = Math.max(y, ARENA.hudHeight + this.height + TAIL + 4);
    // Blocked above (e.g. the commit zone): show the bubble under the ball instead, below its name.
    const avoid = SpeechBubble.tuning?.avoid;
    const flip =
      !!avoid && rectHitsCircle(x - half, y - TAIL - this.height, this.width, this.height, avoid.x, avoid.y, avoid.r);
    if (flip !== this.flipped) {
      this.flipped = flip;
      this.above.setVisible(!flip);
      this.below.setVisible(flip);
      this.label.setOrigin(0.5, flip ? 0 : 1).setY(flip ? TAIL + PAD_Y : -TAIL - PAD_Y);
    }
    if (flip) y = Math.min(this.agent.y + this.agent.radius + UI.bubbleBelow, ARENA.height - this.height - TAIL - 4);
    this.root.setPosition(x, y);
  }
}

function rectHitsCircle(rx: number, ry: number, rw: number, rh: number, cx: number, cy: number, r: number): boolean {
  const nx = Phaser.Math.Clamp(cx, rx, rx + rw);
  const ny = Phaser.Math.Clamp(cy, ry, ry + rh);
  return Math.hypot(cx - nx, cy - ny) < r;
}
