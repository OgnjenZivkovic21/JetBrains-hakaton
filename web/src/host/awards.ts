/* Award assignment (Role C), CLAUDE.md section 2.10. */
import type { AgentId, AgentResult, AgentStats } from './game/types';

export const TEAM_PLAYER = 'Team Player';

/** Awards in assignment order, each with the stat it rewards. */
export const AWARDS: readonly { name: string; stat: keyof AgentStats; unit: string }[] = [
  { name: 'MVP Agent', stat: 'committed', unit: 'committed' },
  { name: 'QA Hero', stat: 'bugsSquashed', unit: 'bugs squashed' },
  { name: 'Pair Programmer', stat: 'featuresShipped', unit: 'features shipped' },
  { name: 'Hallucinator', stat: 'tokensDropped', unit: 'tokens dropped' },
];

/**
 * Each agent gets exactly one award. In order, each award goes to the best agent
 * without an award yet; skipped if the best value is 0. Ties: higher `committed`,
 * then lower id (deterministic, so host and net agree). The rest get Team Player.
 */
export function assignAwards(agents: AgentResult[]): Record<AgentId, string> {
  const awards: Record<AgentId, string> = {};
  for (const award of AWARDS) {
    let best: AgentResult | undefined;
    for (const agent of agents) {
      if (awards[agent.id] !== undefined) continue;
      if (!best || better(agent, best, award.stat)) best = agent;
    }
    if (best && best.stats[award.stat] > 0) awards[best.id] = award.name;
  }
  for (const agent of agents) awards[agent.id] ??= TEAM_PLAYER;
  return awards;
}

/** Short reason for an award, e.g. "34 committed". */
export function awardReason(award: string, stats: AgentStats): string {
  const def = AWARDS.find((a) => a.name === award);
  return def ? `${stats[def.stat]} ${def.unit}` : `${stats.committed} committed`;
}

function better(a: AgentResult, b: AgentResult, stat: keyof AgentStats): boolean {
  if (a.stats[stat] !== b.stats[stat]) return a.stats[stat] > b.stats[stat];
  if (a.stats.committed !== b.stats.committed) return a.stats.committed > b.stats.committed;
  return a.id < b.id;
}
