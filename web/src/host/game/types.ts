/*
 * Shared host-side types: the contract between roles A, B and C.
 * Change only after telling the other roles (see AGENTS-BRIEF.md).
 */

/** Agent id = player slot 1..4 (keyboard players use 1 and 2). */
export type AgentId = number;

export type PowerUpKind = 'coffee' | 'tests' | 'magnet';
export type MilestoneName = 'MVP' | 'Beta' | 'Release';

export interface AgentInfo {
  id: AgentId;
  name: string;
  /** CSS hex color, e.g. "#FF318C". */
  color: string;
}

export interface AgentStats {
  committed: number;
  bugsSquashed: number;
  featuresShipped: number;
  tokensDropped: number;
}

export interface AgentResult extends AgentInfo {
  stats: AgentStats;
}

/**
 * Read-mostly view of an agent, implemented by Role B's Agent class.
 * Role C (banter, features, power-ups) uses only this.
 */
export interface AgentView {
  readonly id: AgentId;
  readonly name: string;
  readonly color: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly carried: number;
  readonly dashing: boolean;
  /** Remaining seconds of each power-up effect (0 = inactive). PowerUps.ts sets these on pickup. */
  readonly powerups: Record<PowerUpKind, number>;
}

/** Scene keys. */
export const SCENES = {
  lobby: 'Lobby',
  game: 'Game',
  result: 'Result',
} as const;

/** Data passed from LobbyScene to GameScene via scene.start(SCENES.game, data). */
export interface GameStartData {
  agents: AgentInfo[];
  /** True when no phones are connected and keyboard players are used (counts as 2 players). */
  keyboard: boolean;
}

/** Data passed from GameScene to ResultScene; same as the roundEnd event payload. */
export interface RoundEndPayload {
  agents: AgentResult[];
  /** Project progress points (can exceed target). */
  progress: number;
  target: number;
}
