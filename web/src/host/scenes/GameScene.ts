/* Game scene (Role B). CP0 placeholder: arena background, SPACE ends the round. */
import Phaser from 'phaser';
import { ARENA, COLORS, SCORING, targetFor } from '../game/config';
import { SCENES, type GameStartData, type RoundEndPayload } from '../game/types';

export class GameScene extends Phaser.Scene {
  constructor() {
    super(SCENES.game);
  }

  create(data: GameStartData): void {
    this.drawArena();
    const players = data.keyboard ? SCORING.keyboardPlayers : data.agents.length;
    this.add
      .text(ARENA.width / 2, ARENA.height / 2, `Game with ${data.agents.length} agents\nSPACE ends`, {
        fontSize: '48px',
        color: COLORS.text,
        align: 'center',
      })
      .setOrigin(0.5);
    this.input.keyboard?.once('keydown-SPACE', () => {
      const result: RoundEndPayload = {
        agents: data.agents.map((a) => ({ ...a, stats: { committed: 0, bugsSquashed: 0, featuresShipped: 0, tokensDropped: 0 } })),
        progress: 0,
        target: targetFor(players),
      };
      this.scene.start(SCENES.result, result);
    });
  }

  /** Faint code-editor grid below the HUD strip. */
  private drawArena(): void {
    const g = this.add.graphics();
    g.lineStyle(1, ARENA.gridColor, 1);
    for (let x = 0; x <= ARENA.width; x += ARENA.gridSize) g.lineBetween(x, ARENA.hudHeight, x, ARENA.height);
    for (let y = ARENA.hudHeight; y <= ARENA.height; y += ARENA.gridSize) g.lineBetween(0, y, ARENA.width, y);
  }
}
