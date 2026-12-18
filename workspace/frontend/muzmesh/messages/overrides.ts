/**
 * Muzmesh renames of upstream strings (STUDIO-FLOOR-PLAN.md, "Direction update
 * 2026-12-18"): business words on the surface. Applied over the merged
 * catalogue in lib/i18n/messages/index.ts, so upstream text stays untouched.
 * Keys must exist upstream; a typo here is a type error.
 */
import type { Messages } from '@/lib/i18n/messages/en-US';

type DeepPartial<T> = { [K in keyof T]?: T[K] extends string ? string : DeepPartial<T[K]> };
export type MessageOverrides = DeepPartial<Messages>;

export const muzmeshOverridesEnUS: MessageOverrides = {
  views: {
    threads: 'Conversations',
    issues: 'Tasks',
    workflows: 'Playbooks',
    routines: 'Every day / every week',
    knowledge: 'Playbook',
    skills: 'Playbook skills',
  },
  search: { groupThreads: 'Conversations' },
  palette: { newThread: 'Brief the team' },
};

export const muzmeshOverridesZhCN: MessageOverrides = {
  views: {
    threads: '对话',
    issues: '任务',
    workflows: '工作手册',
    routines: '每天 / 每周',
    knowledge: '手册',
    skills: '手册技能',
  },
  search: { groupThreads: '对话' },
  palette: { newThread: '给团队布置任务' },
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Returns a copy of `base` with `over` laid on top, key by key. */
export function applyOverrides<T>(base: T, over: unknown): T {
  if (!isObject(base) || !isObject(over)) return (over ?? base) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObject(v) && isObject(out[k]) ? applyOverrides(out[k], v) : v;
  return out as T;
}
