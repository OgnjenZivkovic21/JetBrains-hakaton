/* Banter lines and speech bubbles (Role C). STUB. */
import type Phaser from 'phaser';
import type { AgentId, AgentView } from './game/types';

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
