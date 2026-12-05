/* Game scene (Role B). STUB. */
import Phaser from 'phaser';
import { COLORS } from '../game/config';
import { SCENES, type GameStartData, type RoundEndPayload } from '../game/types';

export class GameScene extends Phaser.Scene {
  constructor() {
    super(SCENES.game);
  }

  create(data: GameStartData): void {
    this.add.text(640, 360, `Game with ${data.agents.length} agents\nSPACE ends`, { fontSize: '48px', color: COLORS.text, align: 'center' }).setOrigin(0.5);
    this.input.keyboard?.once('keydown-SPACE', () => {
      const result: RoundEndPayload = {
        agents: data.agents.map((a) => ({ ...a, stats: { committed: 0, bugsSquashed: 0, featuresShipped: 0, tokensDropped: 0 } })),
        progress: 0,
        target: 160,
      };
      this.scene.start(SCENES.result, result);
    });
  }
}
