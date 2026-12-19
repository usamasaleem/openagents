import { workspaceApi } from '@/lib/api';

export type Department = 'sales' | 'marketing' | 'design' | 'development' | 'company';
export type Level = 'low' | 'medium' | 'high';
export const DEPARTMENTS: Department[] = ['sales', 'marketing', 'design', 'development', 'company'];

export interface Profile {
  summary?: string; offer?: string; pricing?: string; capacity?: string; idealClient?: string;
  markets?: string; strengths?: string; weaknesses?: string; competitors?: string; notes?: string;
  updated?: number; updatedBy?: string;
}
export interface Goal {
  id: string; title: string; why: string; target: number | null; unit: string; progress: number;
  deadline: string | null; department: Department; status: 'active' | 'paused' | 'done' | 'dropped';
  autonomy: 'suggest' | 'prepare' | 'internal';
}
export interface Recommendation {
  id: string; title: string; why: string; nextAction: string; department: Department;
  source: 'agent' | 'person'; by: string; evidence: { text: string; url: string | null }[]; supported: boolean;
  value: string; urgency: Level; confidence: Level; uncertainties: string; goalId: string | null;
  status: 'new' | 'snoozed' | 'approved' | 'rejected' | 'dismissed' | 'expired';
  routines?: { name: string; agent: string; message: string; hour: number; minute: number; days: number[] }[];
  routineIds?: string[];
  created: number; note?: string; taskId?: string; decidedBy?: string;
}
export interface Brain { enabled: boolean; canDecide: boolean; profile: Profile; goals: Goal[]; recommendations: Recommendation[] }

function request<T>(suffix = '', method = 'GET', body?: unknown) {
  const q = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
  return workspaceApi.extensionRequest<T>(`/v1/muzmesh/brain${suffix}?${q}`,
    { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

export const brainApi = {
  read: () => request<Brain>(),
  saveProfile: (p: Profile) => request<{ profile: Profile }>('/profile', 'PUT', p),
  addGoal: (g: Partial<Goal>) => request<{ goal: Goal }>('/goals', 'POST', g),
  editGoal: (id: string, g: Partial<Goal>) => request<{ goal: Goal }>(`/goals/${encodeURIComponent(id)}`, 'PUT', g),
  removeGoal: (id: string) => request<{ ok: boolean }>(`/goals/${encodeURIComponent(id)}`, 'DELETE'),
  propose: (r: Partial<Recommendation>) => request<{ recommendation: Recommendation }>('/recommendations', 'POST', r),
  decide: (id: string, action: 'approve' | 'reject' | 'dismiss' | 'snooze' | 'reopen', extra: { note?: string; taskId?: string; days?: number } = {}) =>
    request<{ recommendation: Recommendation }>(`/recommendations/${encodeURIComponent(id)}/decide`, 'POST', { action, ...extra }),
};

/** The org chart's department lead for a recommendation's department (org unit ids differ: development = dev). */
export async function departmentLeads(): Promise<Partial<Record<Department, string>>> {
  const q = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
  try {
    const r = await workspaceApi.extensionRequest<{ units: Record<string, { manager?: string | null }> }>(`/v1/muzmesh/org?${q}`);
    const unit = (k: string) => r.units?.[k]?.manager || undefined;
    return { sales: unit('sales'), marketing: unit('marketing'), design: unit('design'), development: unit('dev') ?? unit('development') };
  } catch { return {}; }
}

/** The task a person gets when they approve: everything from the card, nothing retyped. */
export function taskFrom(r: Recommendation): { title: string; description: string } {
  const lines = [
    r.why, '', `Next action: ${r.nextAction}`,
    r.value && `Expected value: ${r.value}`,
    r.evidence.length ? `Evidence:\n${r.evidence.map(e => `- ${e.text}${e.url ? ` (${e.url})` : ''}`).join('\n')}` : '',
    r.uncertainties && `Uncertain: ${r.uncertainties}`,
    '', `From a recommendation by ${r.by} (${r.department}), approved in the Company brain.`,
  ];
  return { title: r.title, description: lines.filter((l): l is string => typeof l === 'string').join('\n').replace(/\n{3,}/g, '\n\n').trim() };
}

export const pct = (g: Goal) => (g.target ? Math.min(100, Math.round((g.progress / g.target) * 100)) : null);
