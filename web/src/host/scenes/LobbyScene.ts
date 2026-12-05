/* Lobby (Role C). STUB: SPACE starts a keyboard round. */
import Phaser from 'phaser';
import { COLORS } from '../game/config';
import { SCENES, type GameStartData } from '../game/types';

export class LobbyScene extends Phaser.Scene {
  constructor() {
    super(SCENES.lobby);
  }

  create(): void {
    this.add.text(640, 360, 'Context Rush\nPress SPACE', { fontSize: '48px', color: COLORS.text, align: 'center' }).setOrigin(0.5);
    this.input.keyboard?.once('keydown-SPACE', () => {
      const data: GameStartData = {
        keyboard: true,
        agents: [
          { id: 1, name: 'WASD', color: COLORS.slots[0] },
          { id: 2, name: 'Arrows', color: COLORS.slots[1] },
        ],
      };
      this.scene.start(SCENES.game, data);
    });
  }
}
