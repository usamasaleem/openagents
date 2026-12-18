'use client';
import * as React from 'react';
import { workspaceApi } from '@/lib/api';
import type { WorkspaceAgent } from '@/lib/types';
import type { Unit } from './org';
import type { Lead } from './store';

/** What the server keeps per department, so bots can be told their role. */
export interface ServerUnit { name: string; manager: string | null; boss: string | null; boss_name: string | null; team: string[] }

export function toServer(units: Unit<WorkspaceAgent>[], bossName: (email: string | null) => string | null): Record<string, ServerUnit> {
  return Object.fromEntries(units.map((u) => [u.id, {
    name: u.name,
    manager: u.manager?.agentName ?? null,
    boss: u.boss,
    boss_name: bossName(u.boss),
    team: [...(u.manager ? [u.manager] : []), ...u.team].map((a) => a.agentName),
  }]));
}

function orgRequest<T>(method: 'GET' | 'PUT', body?: unknown) {
  const network = workspaceApi.currentWorkspaceId();
  const q = new URLSearchParams({ network });
  return workspaceApi.extensionRequest<T>(`/v1/muzmesh/org?${q}`, { method, body: body ? JSON.stringify({ network, ...body }) : undefined });
}

/**
 * Keep the server's chain of command in step with the page: load it once
 * (so another browser's choices show up here), then save whenever it changes.
 */
export function useOrgSync(units: Unit<WorkspaceAgent>[], leads: Record<string, Lead>, setLead: (dept: string, lead: Lead) => unknown, bossName: (email: string | null) => string | null) {
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState(false);
  const last = React.useRef('');
  React.useEffect(() => {
    let live = true;
    orgRequest<{ units: Record<string, ServerUnit> }>('GET').then((res) => {
      if (!live) return;
      // The server wins for departments this browser has not set.
      for (const [id, u] of Object.entries(res.units || {})) {
        if (!leads[id] && (u.manager || u.boss)) setLead(id, { manager: u.manager, boss: u.boss });
      }
      last.current = JSON.stringify(res.units || {});
      setLoaded(true);
    }).catch(() => { if (live) { setError(true); setLoaded(true); } });
    return () => { live = false; };
  // Load once per mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const payload = JSON.stringify(toServer(units, bossName));
  React.useEffect(() => {
    if (!loaded || payload === last.current || !units.length) return;
    const timer = window.setTimeout(() => {
      orgRequest('PUT', { units: JSON.parse(payload) }).then(() => { last.current = payload; setError(false); }).catch(() => setError(true));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [payload, loaded, units.length]);
  return { error };
}
