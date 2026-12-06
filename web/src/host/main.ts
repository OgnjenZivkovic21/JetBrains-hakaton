/* Host entry (Role B): starts the network and Phaser. */
import Phaser from 'phaser';
import { ARENA } from './game/config';
import { net } from './net';
import { initAdmin } from './admin';
import { GameScene } from './scenes/GameScene';
import { LobbyScene } from './scenes/LobbyScene';
import { ResultScene } from './scenes/ResultScene';
import { ArenaScene } from './scenes/ArenaScene';
import { ArenaResultScene } from './scenes/ArenaResultScene';
import { ScoreboardScene } from './scenes/ScoreboardScene';
import { DelegateScene } from './scenes/DelegateScene';
import { TeaserScene } from './scenes/TeaserScene';

net.connect();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: ARENA.width,
  height: ARENA.height,
  backgroundColor: ARENA.background,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  // Singularity branch: the lobby starts ArenaScene; GameScene (co-op) stays registered.
  scene: [LobbyScene, GameScene, ResultScene, DelegateScene, ArenaScene, TeaserScene, ArenaResultScene, ScoreboardScene],
});

initAdmin(game);
