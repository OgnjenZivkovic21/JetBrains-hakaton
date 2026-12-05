/* Power-ups (Role C). STUB: implement CLAUDE.md section 2.8. */
import type Phaser from 'phaser';
import type { AgentView, PowerUpKind } from './types';

/**
 * GameScene calls update() every frame during the sprint. On pickup, call grant(agent, kind):
 * GameScene passes a function that sets the effect on the real Agent (Role B applies the effects).
 */
export class PowerUps {
  constructor(_scene: Phaser.Scene, _grant: (agent: AgentView, kind: PowerUpKind) => void) {}

  update(_dt: number, _elapsed: number, _agents: readonly AgentView[]): void {}
}
