/* Singularity mode awards: one per agent, same rules as awards.ts but with PvP stats. */
import type { AgentId, AgentResult, PvpStats } from './game/types';

type PvpStat = Exclude<keyof PvpStats, 'team'>;

export const ARENA_AWARDS: readonly { name: string; stat: PvpStat; unit: string }[] = [
  { name: 'Merge Master', stat: 'committed', unit: 'tokens committed' },
  { name: 'Pickpocket', stat: 'spilled', unit: 'tokens knocked out' },
  { name: 'Force Pusher', stat: 'dashHits', unit: 'dash hits' },
  { name: 'Hallucinator', stat: 'falls', unit: 'hallucinations' },
];

export const ARENA_TEAM_PLAYER = 'Team Player';

/** Each award goes to the best agent without an award yet (skipped at 0). Ties: more committed. */
export function arenaAwards(agents: AgentResult[]): Record<AgentId, string> {
  const awards: Record<AgentId, string> = {};
  const value = (a: AgentResult, stat: PvpStat): number => a.pvp?.[stat] ?? 0;
  for (const award of ARENA_AWARDS) {
    let best: AgentResult | undefined;
    for (const agent of agents) {
      if (awards[agent.id] !== undefined) continue;
      if (!best) {
        best = agent;
        continue;
      }
      const va = value(agent, award.stat);
      const vb = value(best, award.stat);
      if (va > vb || (va === vb && value(agent, 'committed') > value(best, 'committed'))) best = agent;
    }
    if (best && value(best, award.stat) > 0) awards[best.id] = award.name;
  }
  for (const agent of agents) awards[agent.id] ??= ARENA_TEAM_PLAYER;
  return awards;
}

export function arenaAwardReason(award: string, agent: AgentResult): string {
  const def = ARENA_AWARDS.find((a) => a.name === award);
  const p = agent.pvp;
  if (def && p) return `${p[def.stat]} ${def.unit}`;
  return p ? `${p.committed} committed · ${p.dashHits} hits` : '';
}
