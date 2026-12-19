import { workspaceApi } from '@/lib/api';

export interface BriefRec { id: string; title: string; why: string; nextAction: string; department: string; urgency: string; supported: boolean; agent?: string }
export interface BriefGoal { id: string; title: string; target: number | null; unit: string; progress: number; deadline: string | null; department: string }
export interface BriefRun { name: string; agent: string; at: string | null; paused?: boolean }
export interface BriefSkip extends BriefRun { reason: string; message: string }
export interface BriefDue { id: string; number: number | null; title: string; due: string; overdue: boolean; assignee: string | null }
export interface Briefing {
  weeklyDelivery?: boolean | null;
  weekly?: { dispatches: number; skips: number };
  generatedAt: string; decide: BriefRec[]; openRecommendations: number; goals: BriefGoal[];
  leads: { board: boolean; new: number; open: number; latest: { id: string; number: number | null; title: string }[] };
  sites: { name: string; liveUrl: string; down: string[]; watched: boolean }[];
  ran: BriefRun[]; skipped: BriefSkip[]; nextRuns: BriefRun[]; due: BriefDue[];
}

export const briefingApi = {
  setWeeklyDelivery: (enabled: boolean, locale: string) => workspaceApi.extensionRequest<{ enabled: boolean }>(
    `/v1/muzmesh/briefing/weekly?${new URLSearchParams({ network: workspaceApi.currentWorkspaceId() })}`,
    { method: 'PUT', body: JSON.stringify({ enabled, locale: locale.startsWith('zh') ? 'zh-CN' : 'en-US' }) }),

  read: () => workspaceApi.extensionRequest<Briefing>(
    `/v1/muzmesh/briefing?${new URLSearchParams({ network: workspaceApi.currentWorkspaceId() })}`, { method: 'GET' }),
};

/** Goal progress as a whole percentage, or null when the goal has no target. */
export function percent(g: Pick<BriefGoal, 'target' | 'progress'>): number | null {
  if (!g.target || g.target <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((g.progress / g.target) * 100)));
}

/** Plain words for why a routine didn't start. */
export function skipWords(reason: string): string {
  return ({
    stopped: 'everything is stopped', paused: 'the agent is paused', quiet_hours: 'quiet hours',
    budget: 'daily run limit reached', device_offline: 'the computer was offline', signed_out: 'the AI account is signed out',
  } as Record<string, string>)[reason] ?? reason.replace(/_/g, ' ');
}

export function when(iso: string | null, now = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}
