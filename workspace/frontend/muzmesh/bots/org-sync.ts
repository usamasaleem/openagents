import { withDepartments, type SectionState } from '../rail/sections';
import type { Lead } from './store';

/**
 * Departments live on the server (alignment D2). This file converts between
 * the server's record and the store's shape. The server keeps, per
 * department and in department order: its name, members, the manager bot
 * and the owner. Collapsing a department stays in this browser.
 */
export interface ServerUnit { name: string; manager: string | null; boss: string | null; boss_name: string | null; team: string[] }
export type ServerUnits = Record<string, ServerUnit>;

/** What this browser would save: one unit per department, in order. */
export function toServerUnits(state: SectionState, leads: Record<string, Lead>): ServerUnits {
  return Object.fromEntries(state.sections.map((sec) => {
    const team = Object.keys(state.assign).filter((a) => state.assign[a] === sec.id).sort();
    const lead = leads[sec.id] ?? {};
    const manager = lead.manager && team.includes(lead.manager) ? lead.manager : null; // the server requires it
    return [sec.id, { name: sec.name, manager, boss: lead.boss ?? null, boss_name: lead.boss ? lead.bossName ?? null : null, team }];
  }));
}

/** The server's departments as store state; collapse state comes from this browser. */
export function fromServerUnits(units: ServerUnits, local: SectionState): { sections: SectionState; leads: Record<string, Lead> } {
  const collapsed = new Map(local.sections.map((s) => [s.id, s.collapsed]));
  const assign: Record<string, string> = {};
  const leads: Record<string, Lead> = {};
  const sections = Object.entries(units).map(([id, u]) => {
    for (const a of u.team ?? []) if (!assign[a]) assign[a] = id;
    if (u.manager || u.boss) leads[id] = { manager: u.manager, boss: u.boss, bossName: u.boss_name };
    return { id, name: u.name, collapsed: collapsed.get(id) ?? true };
  });
  return { sections: withDepartments({ sections, assign }), leads };
}

const members = (units: ServerUnits) => Object.values(units).reduce((n, u) => n + (u.team?.length ?? 0), 0);

/**
 * True when saving `next` would empty departments the server still holds:
 * the shape a fresh or cleared browser produces. Such a save is refused.
 */
export function wouldWipe(server: ServerUnits | null, next: ServerUnits): boolean {
  return !!server && members(server) > 0 && members(next) === 0;
}

/** True when this browser has anything worth importing into an empty server. */
export function worthImporting(units: ServerUnits): boolean {
  return members(units) > 0 || Object.values(units).some((u) => u.boss);
}

/** Stable text for comparing two versions; key order is department order. */
export const sameUnits = (a: ServerUnits | null, b: ServerUnits | null) => JSON.stringify(a) === JSON.stringify(b);
