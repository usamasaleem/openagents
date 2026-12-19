import type { WorkspaceIssue } from '@/lib/types';

/** Where a promise stands. "kept" = done; "loose" = no date yet, so not a promise. */
export type PromiseState = 'late' | 'today' | 'risk' | 'track' | 'kept' | 'loose';

export interface Promise_ {
  issue: WorkspaceIssue;
  /** Who is waiting on it: a client, an audience, or Muzmesh itself. */
  forWhom: string;
  internal: boolean;
  /** The "Done when:" line from the description, if any. */
  doneWhen: string | null;
  state: PromiseState;
  /** Whole days until the due date; negative when late; null without a date. */
  days: number | null;
}

export const HOME = 'Muzmesh';
const FOR = /^for:\s*(.+)$/i;
const DONE = /^\s*done when:\s*(.+)$/im;

/** Parse a YYYY-MM-DD date as a local calendar day. */
function day(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/**
 * Read a task as a promise. Nothing new is stored: "for whom" comes from a
 * `for:<name>` label, the acceptance test from a "Done when:" line, and the
 * state from the existing status and due date.
 */
export function toPromise(issue: WorkspaceIssue, now = new Date()): Promise_ {
  const label = (issue.labels ?? []).map((l) => FOR.exec(l)?.[1]?.trim()).find(Boolean);
  const forWhom = label || HOME;
  const doneWhen = DONE.exec(issue.description ?? '')?.[1]?.trim() || null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const days = issue.due_date ? Math.round((day(issue.due_date) - today) / 864e5) : null;
  let state: PromiseState;
  if (issue.status === 'closed') state = 'kept';
  else if (days === null) state = 'loose';
  else if (days < 0) state = 'late';
  else if (days === 0) state = 'today';
  // Close to the date and nobody has started, or someone paused it.
  else if (issue.status === 'paused' || (days <= 2 && issue.status === 'open')) state = 'risk';
  else state = 'track';
  return { issue, forWhom, internal: forWhom.toLowerCase() === HOME.toLowerCase(), doneWhen, state, days };
}

const RANK: Record<PromiseState, number> = { late: 0, today: 1, risk: 2, track: 3, loose: 4, kept: 5 };

/** Most urgent first, then the nearest date. */
export function byUrgency(a: Promise_, b: Promise_): number {
  return RANK[a.state] - RANK[b.state] || (a.days ?? 1e9) - (b.days ?? 1e9);
}

export const needsAttention = (p: Promise_) => p.state === 'late' || p.state === 'today' || p.state === 'risk';

/** Group by who is waiting on them: clients first (most at risk first), Muzmesh last. */
export function byRecipient(list: Promise_[]): { name: string; internal: boolean; list: Promise_[] }[] {
  const groups = new Map<string, Promise_[]>();
  for (const p of list) groups.set(p.forWhom, [...(groups.get(p.forWhom) ?? []), p]);
  return [...groups.entries()]
    .map(([name, items]) => ({ name, internal: items[0].internal, list: items.sort(byUrgency) }))
    .sort((a, b) => Number(a.internal) - Number(b.internal)
      || b.list.filter(needsAttention).length - a.list.filter(needsAttention).length
      || a.name.localeCompare(b.name));
}
