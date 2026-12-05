/* Host entry (Role B): starts the network and Phaser. */
import Phaser from 'phaser';
import { ARENA } from './game/config';
import { net } from './net';
import { GameScene } from './scenes/GameScene';
import { LobbyScene } from './scenes/LobbyScene';
import { ResultScene } from './scenes/ResultScene';

net.connect();

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: ARENA.width,
  height: ARENA.height,
  backgroundColor: ARENA.background,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [LobbyScene, GameScene, ResultScene],
});
