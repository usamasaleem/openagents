'use client';
import * as React from 'react';
import { ApiError, workspaceApi } from '@/lib/api';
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

const members = (units: Record<string, ServerUnit>) => Object.values(units).reduce((n, u) => n + (u.team?.length ?? 0), 0);

/**
 * True when saving `next` would empty an org the server still holds: the
 * shape a fresh or cleared browser produces. Such a save is refused.
 */
export function wouldWipe(server: Record<string, ServerUnit> | null, next: Record<string, ServerUnit>): boolean {
  return !!server && members(server) > 0 && members(next) === 0;
}

/** Changes this soon after loading are the page settling (adopted server leads), not edits. */
const SETTLE_MS = 1000;

function orgRequest<T>(method: 'GET' | 'PUT', body?: unknown) {
  const network = workspaceApi.currentWorkspaceId();
  const q = new URLSearchParams({ network });
  return workspaceApi.extensionRequest<T>(`/v1/muzmesh/org?${q}`, { method, body: body ? JSON.stringify({ network, ...body }) : undefined });
}

/**
 * Keep the server's chain of command in step with the page: load it once
 * (so another browser's choices show up here), then save only changes made
 * here after that.
 *
 * Safety (alignment step 2, until departments live on the server, D2):
 * - nothing is saved unless the load succeeded, so a failed read can't
 *   overwrite the server with this browser's copy;
 * - what the page shows once loaded is the baseline, so opening the page
 *   never saves; only a later edit does;
 * - a save that would leave no bots in any department while the server has
 *   some is refused.
 */
export function useOrgSync(units: Unit<WorkspaceAgent>[], leads: Record<string, Lead>, setLead: (dept: string, lead: Lead) => unknown, bossName: (email: string | null) => string | null) {
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<'load' | 'save' | 'wipe' | 'signin' | null>(null);
  const server = React.useRef<Record<string, ServerUnit> | null>(null);
  const baseline = React.useRef<string | null>(null);
  const settleUntil = React.useRef(0);
  React.useEffect(() => {
    let live = true;
    orgRequest<{ units: Record<string, ServerUnit> }>('GET').then((res) => {
      if (!live) return;
      // The server wins for departments this browser has not set.
      for (const [id, u] of Object.entries(res.units || {})) {
        if (!leads[id] && (u.manager || u.boss)) setLead(id, { manager: u.manager, boss: u.boss });
      }
      server.current = res.units || {};
      settleUntil.current = Date.now() + SETTLE_MS;
      setLoaded(true);
    }).catch(() => { if (live) setError('load'); }); // stays unloaded: read-only
    return () => { live = false; };
  // Load once per mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const payload = JSON.stringify(toServer(units, bossName));
  React.useEffect(() => {
    if (!loaded || !units.length) return;
    if (baseline.current === null || Date.now() < settleUntil.current) { baseline.current = payload; return; }
    if (payload === baseline.current) return;
    const next = JSON.parse(payload) as Record<string, ServerUnit>;
    if (wouldWipe(server.current, next)) { setError('wipe'); return; }
    const timer = window.setTimeout(() => {
      orgRequest('PUT', { units: next }).then(() => { baseline.current = payload; server.current = next; setError(null); }).catch((e) => setError(e instanceof ApiError && e.status === 403 ? 'signin' : 'save')); // 403: bots and bare tokens can't save (D6)
    }, 600);
    return () => window.clearTimeout(timer);
  }, [payload, loaded, units.length]);
  return { error };
}
