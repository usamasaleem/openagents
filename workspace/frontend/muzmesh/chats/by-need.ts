/**
 * Chats by need (TasteSkill 2.6 "start inside the task"): the chat list is
 * grouped by what each conversation needs, not only by time. A row moves on
 * its own as its state changes.
 */
import type { ConversationRow } from '@/lib/conversation-list';

export type Need = 'needs' | 'working' | 'week' | 'earlier';
export const NEEDS: Need[] = ['needs', 'working', 'week', 'earlier'];

export interface NeedContext {
  unread: (id: string) => boolean;
  mentions: (id: string) => number;
  running: (id: string) => boolean;
  /** Bot names currently waiting for a yes. */
  waiting: Set<string>;
  now: number;
}

const WEEK = 7 * 24 * 3600 * 1000;
const botsIn = (row: ConversationRow): string[] =>
  row.kind === 'thread' ? row.thread.participants ?? [] : row.dm.agents.map((a) => a.replace(/^openagents:/, ''));

export function needOf(row: ConversationRow, ctx: NeedContext): Need {
  if (ctx.mentions(row.id) > 0 || botsIn(row).some((b) => ctx.waiting.has(b))) return 'needs';
  if (row.kind === 'thread' && ctx.running(row.id)) return 'working';
  if (ctx.unread(row.id)) return 'needs';
  return ctx.now - row.time < WEEK ? 'week' : 'earlier';
}

/** Rows split into non-empty buckets, in the fixed order of NEEDS, each keeping its input order. */
export function byNeed(rows: ConversationRow[], ctx: NeedContext): { need: Need; rows: ConversationRow[] }[] {
  const out = new Map<Need, ConversationRow[]>(NEEDS.map((n) => [n, []]));
  for (const r of rows) out.get(needOf(r, ctx))!.push(r);
  return NEEDS.map((need) => ({ need, rows: out.get(need)! })).filter((g) => g.rows.length);
}
