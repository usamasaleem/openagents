import { workspaceApi } from '@/lib/api';

export type Module = 'sales' | 'design' | 'marketing';
export type Role = 'owner' | 'member' | 'viewer';

export interface BizRecord {
  id: string; project: string; module: Module; title: string; stage: string;
  assignee: string | null; due: string | null; createdBy: string; revision: number; role: Role;
  details: string; links: string[];
  feedback: { by: string; at: string; text: string }[];
  history: { actor: string; action: string; at: string; stage?: string }[];
  threads: { name: string; title: string }[];
}
export interface BizProject { id: string; name: string; role: Role; owner: string; people: string[] }
export interface BizOverview {
  modules: Record<Module, string[]>; closed: string[];
  projects: BizProject[]; records: BizRecord[]; email: string;
}
export interface BizReport {
  projects: { id: string; name: string; stages: Partial<Record<Module, Record<string, number>>>;
    tasks: { todo: number; review: number; done: number } }[];
  allocation: Record<string, number>;
  approvals: { kind: string; id?: string; project: string; title: string; by: string | null }[];
  overdue: { id: string; project: string; module: Module; title: string; due: string; assignee: string | null }[];
  activity: { project: string; actor: string; action: string; at: string; title: string; stage?: string | null }[];
}

export function bizRequest<T>(suffix = '', method = 'GET', body?: unknown, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({ network: workspaceApi.currentWorkspaceId(), ...extra });
  return workspaceApi.extensionRequest<T>(`/v1/muzmesh/business${suffix}?${q}`,
    { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

/** Past review needs the project owner; "lost" stays open to members. */
export function needsApproval(stages: string[], from: string, to: string) {
  const review = stages.indexOf('review');
  const gated = (s: string) => s !== 'lost' && stages.indexOf(s) > review;
  return gated(to) && !gated(from);
}
