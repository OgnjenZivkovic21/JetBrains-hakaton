/*
 * Singularity mode: floating numbers above the balls (world space, they zoom with the camera).
 * "+1" small and cyan on a pickup, "−6" big and red when a dash knocks tokens out, "+12" green on a commit.
 */
import Phaser from 'phaser';
import { SINGULARITY } from '../game/config';
import { onScene } from '../game/events';
import type { AgentId, AgentView } from '../game/types';

const P = SINGULARITY.juice.popups;
const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';

export class Popups {
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly agentById: (id: AgentId) => AgentView | undefined,
  ) {
    onScene(scene, 'tokenPicked', ({ agentId }) => this.show(agentId, '+1', '#7ff5ff', P.pickup));
    onScene(scene, 'dashHit', ({ victim, spilled }) => {
      if (spilled > 0) this.show(victim, `−${spilled}`, '#ff4d6a', P.hit);
    });
    onScene(scene, 'committed', ({ agentId, amount }) => this.show(agentId, `+${amount}`, '#21d789', P.commit));
  }

  private show(id: AgentId, label: string, color: string, size: number): void {
    const agent = this.agentById(id);
    if (!agent) return;
    const x = agent.x + Phaser.Math.Between(-12, 12);
    const y = agent.y - agent.radius - 30;
    const text = this.scene.add
      .text(x, y, label, { fontFamily: FONT, fontSize: `${size}px`, fontStyle: 'bold', color })
      .setOrigin(0.5)
      .setStroke('#111318', Math.max(4, size / 6))
      .setDepth(950)
      .setScale(0.5);
    this.scene.tweens.add({ targets: text, scale: 1, duration: 140, ease: 'Back.Out' });
    this.scene.tweens.add({
      targets: text,
      y: y - P.rise,
      alpha: 0,
      delay: P.time * 400,
      duration: P.time * 600,
      ease: 'Sine.In',
      onComplete: () => text.destroy(),
    });
  }
}
