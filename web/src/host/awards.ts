/* Award assignment (Role C). STUB: implement CLAUDE.md section 2.10. */
import type { AgentId, AgentResult } from './game/types';

export function assignAwards(agents: AgentResult[]): Record<AgentId, string> {
  const awards: Record<AgentId, string> = {};
  for (const agent of agents) awards[agent.id] = 'Team Player';
  return awards;
}
