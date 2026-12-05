/* Banter lines and speech bubbles (Role C). STUB. */
import type Phaser from 'phaser';
import type { AgentId, AgentView } from './game/types';

/**
 * Agreed banter triggers (CP0) and the bus event each one comes from:
 *
 * | trigger        | source                                                        |
 * | -------------- | ------------------------------------------------------------- |
 * | roundStart     | `roundStart` (every agent says an intro line during kickoff)  |
 * | streak         | derived: 5 `tokenPicked` by one agent within 2 s              |
 * | contextFull    | `contextFull`                                                 |
 * | commit         | `committed` with amount >= COMMIT.banterMinAmount             |
 * | hit            | `hit`                                                         |
 * | squash         | `squash`                                                      |
 * | collide        | `collide` ({name} = the other agent)                          |
 * | steal          | derived: `tokenPicked` with droppedBy !== agentId ({name})    |
 * | featureShipped | `featureShipped` ({name} = another shipper)                   |
 * | milestone      | `milestone` (random agent speaks)                             |
 * | crunch         | `crunch` (random agent speaks)                                |
 * | roundEnd       | result screen, via pickLine()                                 |
 *
 * Chance per trigger: BANTER.chance in game/config.ts.
 */
export type BanterTrigger =
  | 'roundStart' | 'streak' | 'contextFull' | 'commit' | 'hit' | 'squash' | 'collide'
  | 'steal' | 'featureShipped' | 'milestone' | 'crunch' | 'roundEnd';

/** Random line for a trigger, `{name}` replaced with otherName. */
export function pickLine(_trigger: BanterTrigger, _otherName?: string): string {
  return '';
}

/**
 * Created by GameScene. Listens to the event bus itself and shows speech bubbles
 * above agents, with rate limiting. Unsubscribes on scene shutdown.
 */
export class Banter {
  constructor(
    _scene: Phaser.Scene,
    _agentById: (id: AgentId) => AgentView | undefined,
    _allAgents: () => readonly AgentView[],
  ) {}
}
