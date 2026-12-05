/* Result screen (Role C). STUB. */
import Phaser from 'phaser';
import { COLORS } from '../game/config';
import { SCENES, type RoundEndPayload } from '../game/types';

export class ResultScene extends Phaser.Scene {
  constructor() {
    super(SCENES.result);
  }

  create(data: RoundEndPayload): void {
    const pct = Math.round((100 * data.progress) / data.target);
    this.add.text(640, 360, `Round over: ${pct}%\nSPACE`, { fontSize: '48px', color: COLORS.text, align: 'center' }).setOrigin(0.5);
    this.input.keyboard?.once('keydown-SPACE', () => this.scene.start(SCENES.lobby));
  }
}
