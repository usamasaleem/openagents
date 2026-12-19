/**
 * The sidebar's map of views (STUDIO-FLOOR-PLAN.md, "Direction update
 * 2026-12-18", updated by alignment D1 Option A 2026-12-19). On the surface: Brief the team,
 * Today, Chats, Work, Departments and Company (Team, Playbook). Every other view sits one level down, in a
 * Company row's menu or in More, and stays in the ⌘K palette.
 */
export type CompanyId = 'team' | 'playbook';

export const COMPANY: { id: CompanyId; modes: string[] }[] = [
  // The live agent wall (Floor) and the agents directory live under Team.
  { id: 'team', modes: ['ext:team', 'agents', 'ext:floor', 'connect'] },
  { id: 'playbook', modes: ['workflows', 'skills', 'knowledge', 'routines'] },
];

/** Opened by the Today row. */
export const TODAY_MODE = 'ext:home';

/** Reached from the sidebar's Departments, so not repeated in More. */
const IN_SIDEBAR = new Set(['ext:departments']);

/** Order of the More menu; views not listed follow in their rail order. */
const MORE_ORDER = ['files', 'inbox', 'ext:business', 'ext:development', 'browser', 'ext:usage'];

export interface Grouped<T> { id: CompanyId; items: T[] }

const rankIn = (order: string[]) => (m: string) => { const r = order.indexOf(m); return r < 0 ? order.length : r; };

/** Company rows with the views each one holds, main view first. Empty rows are dropped. */
export function companyGroups<T extends { mode: string }>(items: T[]): Grouped<T>[] {
  return COMPANY.map((g) => {
    const rank = rankIn(g.modes);
    return { id: g.id, items: items.filter((i) => g.modes.includes(i.mode)).sort((a, b) => rank(a.mode) - rank(b.mode)) };
  }).filter((g) => g.items.length > 0);
}

/** Everything not under a Company row, for the More menu. Today's view is listed too. */
export function moreItems<T extends { mode: string }>(items: T[]): T[] {
  const company = new Set(COMPANY.flatMap((g) => g.modes));
  const rank = rankIn(MORE_ORDER);
  return items.filter((i) => !company.has(i.mode) && !IN_SIDEBAR.has(i.mode))
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item.mode) - rank(b.item.mode) || a.index - b.index)
    .map((x) => x.item);
}

export function companyOfMode(mode: string): CompanyId | undefined {
  return COMPANY.find((g) => g.modes.includes(mode))?.id;
}
