/**
 * Studio Floor rail grouping (muzmesh/STUDIO-FLOOR-PLAN.md, step 1).
 * The flat list of views becomes four destinations. Nothing is removed:
 * a view not listed here lands in Library, and views listed under `hidden`
 * stay reachable from the footer card and the ⌘K palette.
 */
export type RailGroupId = 'today' | 'floor' | 'spaces' | 'library';

export const RAIL_GROUPS: { id: RailGroupId; modes: string[] }[] = [
  { id: 'today', modes: ['ext:home', 'inbox'] },
  { id: 'floor', modes: ['ext:floor', 'agents', 'browser'] },
  { id: 'spaces', modes: ['threads', 'issues', 'ext:business', 'ext:team', 'ext:development'] },
  { id: 'library', modes: ['files', 'knowledge', 'skills', 'workflows', 'routines'] },
];

/** Reached from the usage card in the rail footer and from ⌘K. */
const HIDDEN = new Set(['ext:usage']);

export interface Grouped<T> { id: RailGroupId; items: T[] }

export function groupRailItems<T extends { mode: string }>(items: T[]): Grouped<T>[] {
  const groups = RAIL_GROUPS.map((g) => ({ id: g.id, items: [] as T[] }));
  for (const item of items) {
    if (HIDDEN.has(item.mode)) continue;
    const at = RAIL_GROUPS.findIndex((g) => g.modes.includes(item.mode));
    groups[at < 0 ? groups.length - 1 : at].items.push(item);
  }
  for (const [i, g] of groups.entries()) {
    const order = RAIL_GROUPS[i].modes;
    const rank = (m: string) => { const r = order.indexOf(m); return r < 0 ? order.length : r; };
    g.items.sort((a, b) => rank(a.mode) - rank(b.mode));
  }
  return groups.filter((g) => g.items.length > 0);
}

export function groupOfMode(mode: string): RailGroupId | undefined {
  return RAIL_GROUPS.find((g) => g.modes.includes(mode))?.id;
}
