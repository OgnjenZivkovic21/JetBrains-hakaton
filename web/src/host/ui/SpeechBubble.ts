/* Speech bubble (Role C): a rounded box with a tail that follows an agent. */
import Phaser from 'phaser';
import { ARENA, BANTER, UI } from '../game/config';
import type { AgentView } from '../game/types';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const PAD_X = 10;
const PAD_Y = 6;
const TAIL = 8;

export class SpeechBubble {
  readonly agent: AgentView;
  private readonly root: Phaser.GameObjects.Container;
  private readonly width: number;
  private readonly height: number;
  private timeLeft: number = BANTER.visible;
  private gone = false;

  constructor(scene: Phaser.Scene, agent: AgentView, line: string) {
    this.agent = agent;
    const text = line.length > BANTER.maxChars ? `${line.slice(0, BANTER.maxChars - 1)}…` : line;

    const label = scene.add.text(0, 0, text, { fontFamily: FONT, fontSize: '15px', color: '#1e1f22' }).setOrigin(0.5, 1);
    this.width = label.width + 2 * PAD_X;
    this.height = label.height + 2 * PAD_Y;
    label.setY(-TAIL - PAD_Y);

    const box = scene.add.graphics();
    const color = Phaser.Display.Color.HexStringToColor(agent.color).color;
    box.fillStyle(0xffffff, 0.96);
    box.fillRoundedRect(-this.width / 2, -TAIL - this.height, this.width, this.height, 8);
    box.lineStyle(2, color, 1);
    box.strokeRoundedRect(-this.width / 2, -TAIL - this.height, this.width, this.height, 8);
    box.fillStyle(0xffffff, 0.96);
    box.fillTriangle(-7, -TAIL - 1, 7, -TAIL - 1, 0, 0);
    box.lineStyle(2, color, 1);
    box.lineBetween(-7, -TAIL, 0, 0);
    box.lineBetween(7, -TAIL, 0, 0);

    this.root = scene.add.container(0, 0, [box, label]).setDepth(900);
    this.follow();
    this.root.setScale(0.6).setAlpha(0);
    scene.tweens.add({ targets: this.root, scale: 1, alpha: 1, duration: 140, ease: 'Back.Out' });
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
    if (this.timeLeft < 0.25) this.root.setAlpha(this.timeLeft / 0.25);
    return true;
  }

  destroy(): void {
    if (this.gone) return;
    this.gone = true;
    this.root.destroy();
  }

  private follow(): void {
    const half = this.width / 2;
    // The tail points at the agent; the box stays inside the arena horizontally.
    const x = Phaser.Math.Clamp(this.agent.x, half + 4, ARENA.width - half - 4);
    let y = this.agent.y - this.agent.radius - UI.bubbleGap - (this.agent.bubbleLift ?? 0);
    // Near the top edge, keep the box below the HUD strip.
    y = Math.max(y, ARENA.hudHeight + this.height + TAIL + 4);
    this.root.setPosition(x, y);
  }
}
