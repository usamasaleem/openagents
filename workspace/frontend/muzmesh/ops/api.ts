import { workspaceApi } from '@/lib/api';

export interface ErrorItem {
  id: string; source: 'server' | 'browser'; kind: string; message: string; stack: string | null;
  path: string | null; requestId: string | null; count: number; firstAt: string | null; lastAt: string | null;
}
export interface DayMetrics { day: string; people: number; agents: number; runs: number; skips: number }
export interface Metrics { days: number; series: DayMetrics[]; totals: Omit<DayMetrics, 'day'> & { errors: number } }
export interface Retention {
  messageDays: number | null; minDays: number; wouldDelete: number; updatedBy: string | null;
  lastRunAt: string | null; lastDeleted: number | null; previewDays?: number; previewDelete?: number;
}

const BASE = '/v1/muzmesh/ops';
const network = () => encodeURIComponent(workspaceApi.currentWorkspaceId?.() || '');
const json = (method: string, body?: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
});

export const listErrors = async () => workspaceApi.extensionRequest<{ errors: ErrorItem[] }>(`${BASE}/errors?network=${network()}`);
export const getMetrics = async (days = 14) => workspaceApi.extensionRequest<Metrics>(`${BASE}/metrics?network=${network()}&days=${days}`);
export const getRetention = async (preview?: number) =>
  workspaceApi.extensionRequest<Retention>(`${BASE}/retention?network=${network()}${preview ? `&preview=${preview}` : ''}`);
export const setRetention = async (messageDays: number | null) =>
  workspaceApi.extensionRequest<Retention>(`${BASE}/retention?network=${network()}`, json('PUT', { messageDays }));
export const reportError = async (e: { kind: string; message: string; stack?: string; path?: string }) =>
  workspaceApi.extensionRequest(`${BASE}/errors?network=${network()}`, json('POST', e));

/** One report per distinct message per page load, at most 10, never the query string. */
export function makeReporter(send: typeof reportError, limit = 10) {
  const seen = new Set<string>();
  return (kind: string, message: string, stack?: string) => {
    const key = `${kind}:${message}`;
    if (!message || seen.has(key) || seen.size >= limit || !workspaceApi.currentWorkspaceId?.()) return false;
    seen.add(key);
    send({ kind: kind.slice(0, 120), message: message.slice(0, 2000), stack: stack?.slice(0, 8000),
      path: typeof location === 'undefined' ? undefined : location.pathname.slice(0, 300) }).catch(() => {});
    return true;
  };
}
