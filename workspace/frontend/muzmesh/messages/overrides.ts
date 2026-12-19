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
    threads: 'Chats', // one word with the rail and thread list (alignment step 2)
    issues: 'Tasks',
    workflows: 'Playbooks',
    routines: 'Schedules',
    knowledge: 'Knowledge',
    skills: 'Skills',
  },
  search: { groupThreads: 'Chats' },
  workflows: { newWorkflow: 'New playbook' }, // matches the Playbooks name (alignment step 7)
  palette: { newThread: 'Brief the team' },
  // Chat groups are personal folders; "Projects" means the shared launch work.
  threads: { title: 'Chats', newThread: 'New chat', sort: 'Sort chats' },
  threadProjects: {
    projectsView: 'Folders', searchAll: 'Searching across all folders', all: 'All folders', unorganized: 'Not in a folder',
    create: 'New folder', rename: 'Rename folder', grouped: 'Group by folder', move: 'Move to folder', actions: 'Folder actions',
    remove: 'Remove folder', removeHint: 'Your chats stay and go back to Not in a folder. Nothing is deleted.',
    empty: 'Drop a chat here, or use its menu to move it into this folder.', personal: 'Your folders · saved in this browser',
    personalHint: 'Only you see these folders. Who can open each chat stays the same.',
  },
};

export const muzmeshOverridesZhCN: MessageOverrides = {
  views: {
    threads: '对话',
    issues: '任务',
    workflows: '工作手册',
    routines: '定时任务',
    knowledge: '知识',
    skills: '技能',
  },
  search: { groupThreads: '对话' },
  workflows: { newWorkflow: '新建工作手册' },
  palette: { newThread: '给团队布置任务' },
  threads: { title: '对话', newThread: '新对话', sort: '对话排序' },
  threadProjects: {
    projectsView: '文件夹', searchAll: '在所有文件夹中搜索', all: '所有文件夹', unorganized: '未归入文件夹',
    create: '新建文件夹', rename: '重命名文件夹', grouped: '按文件夹分组', move: '移到文件夹', actions: '文件夹操作',
    remove: '删除文件夹', removeHint: '对话会保留，回到未归入文件夹。不会删除任何内容。',
    empty: '把对话拖到这里，或用它的菜单移入此文件夹。', personal: '你的文件夹 · 仅保存在此浏览器',
    personalHint: '只有你能看到这些文件夹。每个对话的访问权限不变。',
  },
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
