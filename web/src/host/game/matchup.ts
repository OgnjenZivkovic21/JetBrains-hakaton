/*
 * Singularity mode: teams are IDE projects, picked at random each time the lobby opens.
 * Team 0 plays on the pink side (odd slots), team 1 on the blue side (even slots).
 * Icons live in web/public/icons (normalized to 256 x 256 PNG).
 */
import Phaser from 'phaser';

export type IdeKey = 'intellij' | 'clion' | 'goland' | 'pycharm' | 'rider' | 'webstorm';

export interface Ide {
  key: IdeKey;
  /** Team name shown in the lobby, HUD and result. */
  team: string;
  /** Colors taken from the logo, used for the intro background. */
  palette: readonly [string, string, string];
}

export const IDES: readonly Ide[] = [
  { key: 'intellij', team: 'IntelliJ Project', palette: ['#FE315D', '#F97A12', '#087CFA'] },
  { key: 'clion', team: 'CLion Project', palette: ['#21D789', '#FF318C', '#009AE5'] },
  { key: 'goland', team: 'GoLand Project', palette: ['#087CFA', '#B74AF7', '#3BEA62'] },
  { key: 'pycharm', team: 'PyCharm Project', palette: ['#21D789', '#FCF84A', '#07C3F2'] },
  { key: 'rider', team: 'Rider Project', palette: ['#DD1265', '#FDB60D', '#087CFA'] },
  { key: 'webstorm', team: 'WebStorm Project', palette: ['#07C3F2', '#087CFA', '#FCF84A'] },
];

export function ideTexture(key: IdeKey): string {
  return `ide-${key}`;
}

export function ideByKey(key: IdeKey): Ide {
  return IDES.find((i) => i.key === key) ?? IDES[0];
}

let current: [Ide, Ide] = [IDES[0], IDES[1]];

/** Picks two different IDEs at random for the next round. */
export function newMatchup(): [Ide, Ide] {
  const [a, b] = Phaser.Utils.Array.Shuffle([...IDES]);
  current = [a, b];
  return current;
}

export function currentMatchup(): [Ide, Ide] {
  return current;
}

/** Queues all icon textures (agents and IDEs) that are not loaded yet. Call from a scene's preload(). */
export function preloadIcons(scene: Phaser.Scene): void {
  const base = `${import.meta.env.BASE_URL}icons`;
  for (const ide of IDES) {
    const key = ideTexture(ide.key);
    if (!scene.textures.exists(key)) scene.load.image(key, `${base}/ides/${ide.key}.png`);
  }
  for (const agent of ['claude', 'codex', 'gemini', 'copilot', 'junie', 'deepseek']) {
    const key = `agent-${agent}`;
    if (!scene.textures.exists(key)) scene.load.image(key, `${base}/agents/${agent}.png`);
  }
}
