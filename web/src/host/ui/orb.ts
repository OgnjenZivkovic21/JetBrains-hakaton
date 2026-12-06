/* Token orb texture (glow + core, white so it can be tinted). */
import Phaser from 'phaser';

/** White token orb (glow + core) as a texture, tinted per use. */
export function orbTexture(scene: Phaser.Scene): string {
  const key = 'commit-orb';
  if (scene.textures.exists(key)) return key;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  g.fillStyle(0xffffff, 0.3);
  g.fillCircle(12, 12, 12);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(12, 12, 6);
  g.generateTexture(key, 24, 24);
  g.destroy();
  return key;
}
