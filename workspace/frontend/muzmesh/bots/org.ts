import type { BotState } from './jobs';
import type { Lead } from './store';

/** One department in the chain of command: boss -> manager bot -> team bots. */
export interface Unit<A> {
  id: string;
  name: string;
  manager: A | null;
  team: A[];
  boss: string | null;
  working: number;
  waiting: number;
  offline: number;
}

/**
 * Split each department into its manager bot and the team under it. A saved
 * manager that left the department is ignored, so the chart never lies.
 */
export function orgChart<A extends { agentName: string }>(
  groups: { id: string; name: string; list: A[] }[],
  leads: Record<string, Lead>,
  stateOf: (a: A) => BotState,
): Unit<A>[] {
  return groups.map((g) => {
    const lead = leads[g.id] ?? {};
    const manager = g.list.find((a) => a.agentName === lead.manager) ?? null;
    const team = g.list.filter((a) => a !== manager);
    const n = (st: BotState) => g.list.filter((a) => stateOf(a) === st).length;
    return { id: g.id, name: g.name, manager, team, boss: lead.boss ?? null, working: n('working'), waiting: n('needs-yes'), offline: n('offline') };
  });
}

/** The departments a boss owns. */
export const unitsOf = <A,>(units: Unit<A>[], email: string) => units.filter((u) => u.boss?.toLowerCase() === email.toLowerCase());
