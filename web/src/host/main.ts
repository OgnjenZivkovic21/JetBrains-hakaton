import Phaser from 'phaser';
import { LobbyScene } from './scenes/LobbyScene';

// Minimal host bootstrap for the QR + lobby slice (Role B will add GameScene/ResultScene).
new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  backgroundColor: '#1e1f22',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 1280,
    height: 720,
  },
  scene: [LobbyScene],
});
