/*
 * Typed game event bus (CLAUDE.md section 7).
 * Core gameplay (Role B) emits; UI/banter/awards (Role C) and net (Role A) listen.
 * Extend it, don't bypass it.
 */
import Phaser from 'phaser';
import type { AgentId, AgentInfo, MilestoneName, RoundEndPayload } from './types';

export interface GameEvents {
  // --- section 7 ---
  tokenPicked: { agentId: AgentId; dropped: boolean; droppedBy?: AgentId };
  contextFull: { agentId: AgentId };
  /** Emitted when an agent finishes a commit (leaves the zone or runs empty). amount = tokens drained. */
  committed: { agentId: AgentId; amount: number };
  /** dropped = number of tokens the agent lost. */
  hit: { agentId: AgentId; dropped: number };
  squash: { agentId: AgentId };
  collide: { agentA: AgentId; agentB: AgentId };
  featureShipped: { name: string; agentIds: AgentId[] };
  progress: { value: number; target: number };
  milestone: { name: MilestoneName };
  crunch: Record<string, never>;
  codeReview: Record<string, never>;
  roundEnd: RoundEndPayload;

  // --- extensions ---
  /** Kickoff begins. Net sends `start`, banter says intro lines. */
  roundStart: { agents: AgentInfo[] };
  /** Agent state for the phone counter. Emit on change; net throttles to 5 Hz per player. */
  agentState: { agentId: AgentId; carried: number; max: number; dashReady: boolean };
  /** Round clock, emitted every frame during kickoff and sprint. remaining in seconds. */
  timer: { phase: 'kickoff' | 'sprint'; remaining: number };

  // --- Singularity mode ---
  /** Team scores changed: agentId left `points` tokens in its own goal. */
  teamScore: { scores: [number, number]; team: 0 | 1; points: number; agentId: AgentId };
  /** A dash connected: attacker hit victim, knocking `spilled` tokens out of it. */
  dashHit: { attacker: AgentId; victim: AgentId; hp: number; spilled: number };
  /** Both teams are in the commit zone (true: nobody commits) or the conflict ended (false). */
  mergeConflict: { active: boolean };
  /** An agent walked (or was pushed) into a hallucination field and is stunned. */
  fieldStun: { agentId: AgentId };
  /** Commit zone task: a new one started (done false) or it was completed (done true; the zone moves). */
  commitTask: { name: string; need: number; done: boolean; team?: 0 | 1; agentId?: AgentId };
}

export type GameEventName = keyof GameEvents;

class GameEventBus {
  private readonly emitter = new Phaser.Events.EventEmitter();

  emit<K extends GameEventName>(event: K, payload: GameEvents[K]): void {
    this.emitter.emit(event, payload);
  }

  /** Subscribes and returns an unsubscribe function. Always unsubscribe on scene shutdown. */
  on<K extends GameEventName>(event: K, handler: (payload: GameEvents[K]) => void): () => void {
    this.emitter.on(event, handler);
    return () => {
      this.emitter.off(event, handler);
    };
  }
}

export const bus = new GameEventBus();

/** Helper: unsubscribes all handlers when the scene shuts down. */
export function onScene<K extends GameEventName>(
  scene: Phaser.Scene,
  event: K,
  handler: (payload: GameEvents[K]) => void,
): void {
  const off = bus.on(event, handler);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
}
