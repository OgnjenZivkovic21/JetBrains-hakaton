/* Feature crates (Role C). STUB: implement CLAUDE.md section 2.7. */
import type Phaser from 'phaser';
import type { AgentId, AgentView } from './types';

export interface ShippedFeature {
  name: string;
  agentIds: AgentId[];
}

/**
 * GameScene calls update() every frame during the sprint. When a crate is shipped it returns it once;
 * GameScene then adds FEATURES.progress, updates stats and emits `featureShipped`.
 */
export class Features {
  constructor(_scene: Phaser.Scene) {}

  update(_dt: number, _elapsed: number, _agents: readonly AgentView[], _playerCount: number): ShippedFeature | null {
    return null;
  }
}
