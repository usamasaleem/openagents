import { workspaceApi } from '@/lib/api';

export interface Site {
  id: string; name: string; liveUrl: string; testUrl: string | null;
  repo: string | null; owner: string | null; notes: string;
}
export type SiteFields = Omit<Site, 'id'>;
export interface Check { up: boolean; code: number | null; ms: number | null; problem?: string }
export interface Change { message: string; author: string; at: string | null; url: string | null }
export interface SiteStatus {
  live: Check | null; test: Check | null;
  changes: { ok: boolean; items: Change[]; problem?: string } | null;
}
export interface SiteList { sites: Site[]; enabled: boolean; canEdit: boolean }

function request<T>(suffix = '', method = 'GET', body?: unknown) {
  const q = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
  return workspaceApi.extensionRequest<T>(`/v1/muzmesh/websites${suffix}?${q}`,
    { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

export const websitesApi = {
  list: () => request<SiteList>(),
  status: (id: string) => request<SiteStatus>(`/${encodeURIComponent(id)}/status`),
  add: (fields: SiteFields) => request<{ site: Site }>('', 'POST', fields),
  edit: (id: string, fields: SiteFields) => request<{ site: Site }>(`/${encodeURIComponent(id)}`, 'PUT', fields),
  remove: (id: string) => request<{ ok: boolean }>(`/${encodeURIComponent(id)}`, 'DELETE'),
};

/** "up" / "down" / "none" for a check, so the page and tests agree. */
export function health(check: Check | null | undefined): 'up' | 'down' | 'none' {
  if (!check) return 'none';
  return check.up ? 'up' : 'down';
}

/** The address without https:// for display. */
export const shortUrl = (url: string) => url.replace(/^https:\/\//, '').replace(/\/$/, '');
