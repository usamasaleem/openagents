import { workspaceApi } from '@/lib/api';

export interface Duty {
  agent: string; responsibilities: string; paused: boolean;
  quietStart: number | null; quietEnd: number | null; timezone: string;
  dailyRunLimit: number | null; runsToday: number | null; allowedTargets: string[];
  escalateTo: string | null; updatedBy: string | null; updatedAt: string | null;
}
export type DutyInput = Omit<Duty, 'agent' | 'runsToday' | 'updatedBy' | 'updatedAt'>;

export interface ActivityItem {
  kind: 'run' | 'skip'; id: string; started_at: number; status: string; summary: string | null;
}

const BASE = '/v1/muzmesh/employees';
const network = () => encodeURIComponent(workspaceApi.currentWorkspaceId?.() || '');
const json = (method: string, body?: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
});

export const listDuties = async () =>
  workspaceApi.extensionRequest<{ duties: Duty[]; stopped: boolean }>(`${BASE}/duties?network=${network()}`);
export const saveDuty = async (agent: string, input: DutyInput) =>
  workspaceApi.extensionRequest<Duty>(`${BASE}/duties/${encodeURIComponent(agent)}?network=${network()}`, json('PUT', input));
export const removeDuty = async (agent: string) =>
  workspaceApi.extensionRequest(`${BASE}/duties/${encodeURIComponent(agent)}?network=${network()}`, json('DELETE'));
export const getStop = async () =>
  workspaceApi.extensionRequest<{ stopped: boolean; by: string | null; reason: string | null }>(`${BASE}/stop?network=${network()}`);
export const setStop = async (stopped: boolean, reason?: string) =>
  workspaceApi.extensionRequest<{ stopped: boolean }>(`${BASE}/stop?network=${network()}`, json('PUT', { stopped, reason }));
export const routineActivity = async (id: string) =>
  workspaceApi.extensionRequest<{ activity: ActivityItem[]; routineStatus: string }>(`${BASE}/routines/${encodeURIComponent(id)}/activity?network=${network()}`);
export const cancelRun = async (id: string) =>
  workspaceApi.extensionRequest(`${BASE}/routines/${encodeURIComponent(id)}/cancel?network=${network()}`, json('POST'));

/** The run in progress, if the newest thing that happened is a run still waiting for its answer. */
export function runInProgress(activity: ActivityItem[]): ActivityItem | null {
  const first = activity[0];
  return first && first.kind === 'run' && first.status === 'waiting' ? first : null;
}

/** Skips worth showing: the most recent few, newest first. */
export function recentSkips(activity: ActivityItem[], n = 3): ActivityItem[] {
  return activity.filter((a) => a.kind === 'skip').slice(0, n);
}

export const blankDuty = (): DutyInput => ({
  responsibilities: '', paused: false, quietStart: null, quietEnd: null,
  timezone: (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) || 'UTC',
  dailyRunLimit: null, allowedTargets: ['personal'], escalateTo: null,
});
