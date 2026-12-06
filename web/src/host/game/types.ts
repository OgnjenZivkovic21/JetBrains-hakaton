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
  /** Singularity mode: played by the host's AI (game/Bot.ts) instead of a phone or keyboard. */
  bot?: boolean;
}

export interface AgentStats {
  committed: number;
  bugsSquashed: number;
  featuresShipped: number;
  tokensDropped: number;
}

/** Singularity mode stats. */
export interface PvpStats {
  team: 0 | 1;
  /** Tokens left in the own goal (= points for the team). */
  committed: number;
  /** Tokens this agent knocked out of enemies with dash hits. */
  spilled: number;
  dashHits: number;
  /** Times stunned by a hallucination field. */
  falls: number;
}

export interface AgentResult extends AgentInfo {
  stats: AgentStats;
  /** Set in Singularity mode. */
  pvp?: PvpStats;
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
  /** Extra px between the agent and its speech bubble (HP bar / stun indicator in Singularity mode). */
  readonly bubbleLift?: number;
}

/** Scene keys. */
export const SCENES = {
  lobby: 'Lobby',
  game: 'Game',
  result: 'Result',
  /** Singularity mode (experiment). */
  arena: 'Arena',
  /** Between the lobby and the arena: the Air face picks its champions. */
  delegate: 'Delegate',
  /** After a normal round: teases the secret ending (ask at the booth), then the result. */
  teaser: 'Teaser',
  arenaResult: 'ArenaResult',
  /** Today's scoreboard: after the result screen, and from the lobby. */
  scoreboard: 'Scoreboard',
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
  /** Singularity mode: team scores and the winner (null = draw). */
  teams?: {
    scores: [number, number];
    winner: 0 | 1 | null;
    /** Secret ending: this agent hallucinated SINGULARITY.secretWin.falls times and won it for its team. */
    secret?: { agentId: AgentId; name: string; falls: number };
  };
  /** Award per agent; when set, net.ts sends these instead of assignAwards(). */
  awards?: Record<AgentId, string>;
}
