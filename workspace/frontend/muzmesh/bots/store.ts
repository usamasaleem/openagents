'use client';
import * as React from 'react';
import { ApiError, workspaceApi } from '@/lib/api';
import { loadSections, saveSections, type SectionState } from '../rail/sections';
import { loadIcons, saveIcons, type JobIcon } from './jobs';
import { fromServerUnits, sameUnits, toServerUnits, worthImporting, wouldWipe, type ServerUnits } from './org-sync';

/**
 * One in-memory copy of each workspace's departments and bot icons, shared
 * by the sidebar, the drawer and the Departments page.
 *
 * Departments (names, order, members, manager bot, owner) live on the
 * server (alignment D2) so the whole team sees one org. This browser keeps a
 * copy for a fast first paint and for collapse state, which is never sent.
 * - Loaded when the first view that shows departments mounts, then checked
 *   every 30 seconds for other people's changes.
 * - If the server has none yet, this browser's departments are imported once.
 * - A save names the version it was based on; if someone else saved since,
 *   the server refuses it (409) and their version is shown instead.
 * - Nothing is saved until a load has succeeded, and a save that would empty
 *   departments the server still holds is refused.
 * Bot icons stay per browser.
 */
/** Per department: the bot that runs it and the boss (email) who owns it. */
export interface Lead { manager?: string | null; boss?: string | null; bossName?: string | null }
const LEADS = (ws: string) => `mm:leads:${ws}`;
function loadLeads(ws: string): Record<string, Lead> { try { return JSON.parse(localStorage.getItem(LEADS(ws)) || '{}'); } catch { return {}; } }

export type SyncError = 'load' | 'save' | 'wipe' | 'signin' | 'conflict' | null;
interface Snapshot { leads: Record<string, Lead>; delegating?: boolean; briefDraft?: string; sections: SectionState; icons: Record<string, JobIcon>; open: string | null; synced: boolean; syncError: SyncError }
const cache = new Map<string, Snapshot>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

function get(ws: string): Snapshot {
  let s = cache.get(ws);
  if (!s) { s = { sections: loadSections(ws), icons: loadIcons(ws), open: null, leads: loadLeads(ws), synced: false, syncError: null }; cache.set(ws, s); }
  return s;
}
function set(ws: string, patch: Partial<Snapshot>) {
  const next = { ...get(ws), ...patch };
  cache.set(ws, next);
  if (patch.sections) saveSections(ws, next.sections);
  if (patch.icons) saveIcons(ws, next.icons);
  if (patch.leads) try { localStorage.setItem(LEADS(ws), JSON.stringify(next.leads)); } catch { /* storage full or blocked */ }
  emit();
}

// ---- server sync -----------------------------------------------------------

const POLL_MS = 30_000;
const SAVE_MS = 600;
interface Sync { users: number; revision: number | null; server: ServerUnits | null; timer?: number; poll?: number; saving: boolean }
const syncs = new Map<string, Sync>();
const syncOf = (ws: string) => { let s = syncs.get(ws); if (!s) { s = { users: 0, revision: null, server: null, saving: false }; syncs.set(ws, s); } return s; };

function orgRequest<T>(ws: string, method: 'GET' | 'PUT', body?: object) {
  return workspaceApi.extensionRequest<T>(`/v1/muzmesh/org?${new URLSearchParams({ network: ws })}`,
    { method, body: body ? JSON.stringify({ network: ws, ...body }) : undefined });
}

function apply(ws: string, units: ServerUnits, revision: number) {
  const sync = syncOf(ws);
  const next = fromServerUnits(units, get(ws).sections);
  // Compare later edits with the server's version as this screen shows it
  // (core departments added), so showing it never counts as an edit.
  sync.server = toServerUnits(next.sections, next.leads); sync.revision = revision;
  set(ws, { ...next, synced: true });
}

async function load(ws: string) {
  const sync = syncOf(ws);
  if (sync.saving || sync.timer) return; // a save of ours is on its way; its answer is newer
  try {
    const res = await orgRequest<{ units: ServerUnits; revision: number }>(ws, 'GET');
    const units = res.units || {};
    if (sync.saving || sync.timer) return;
    if (sync.revision === res.revision) { if (get(ws).syncError === 'load') set(ws, { syncError: null }); return; }
    if (!Object.keys(units).length && sync.revision === null) {
      // First time anyone saves: bring this browser's departments over once.
      sync.revision = res.revision; sync.server = {};
      const local = toServerUnits(get(ws).sections, get(ws).leads);
      set(ws, { synced: true, syncError: null });
      if (worthImporting(local)) void save(ws);
      return;
    }
    apply(ws, units, res.revision);
    if (get(ws).syncError === 'load') set(ws, { syncError: null });
  } catch {
    if (sync.revision === null) set(ws, { syncError: 'load' }); // stays read-only until a load works
  }
}

async function save(ws: string) {
  const sync = syncOf(ws);
  sync.timer = undefined;
  if (sync.revision === null) return;
  const next = toServerUnits(get(ws).sections, get(ws).leads);
  if (sameUnits(next, sync.server)) return;
  if (wouldWipe(sync.server, next)) { set(ws, { syncError: 'wipe' }); return; }
  sync.saving = true;
  try {
    const res = await orgRequest<{ units: ServerUnits; revision: number }>(ws, 'PUT', { units: next, revision: sync.revision });
    sync.server = next; sync.revision = res.revision;
    if (get(ws).syncError) set(ws, { syncError: null });
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0;
    sync.saving = false;
    // Undo the edit on this screen so it doesn't look saved, then show the server's version.
    set(ws, { syncError: status === 403 ? 'signin' : status === 409 ? 'conflict' : 'save' });
    if (status === 409) { sync.revision = -1; await load(ws); }
    else if (sync.server && status === 403) apply(ws, sync.server, sync.revision ?? 0);
  } finally { sync.saving = false; }
}

/** Called after a local edit: save it soon, if it changed what the server keeps. */
function edited(ws: string) {
  const sync = syncOf(ws);
  if (sync.revision === null) return; // not loaded: the edit stays local until the server answers
  if (sync.timer) window.clearTimeout(sync.timer);
  sync.timer = window.setTimeout(() => void save(ws), SAVE_MS);
}

function join(ws: string) {
  const sync = syncOf(ws);
  if (sync.users++ === 0) {
    void load(ws);
    sync.poll = window.setInterval(() => { if (document.visibilityState !== 'hidden') void load(ws); }, POLL_MS);
  }
  return () => { if (--sync.users === 0 && sync.poll) { window.clearInterval(sync.poll); sync.poll = undefined; } };
}

/** For tests: forget all cached state. */
export function resetBotsStore() { cache.clear(); syncs.forEach((s) => { if (s.poll) window.clearInterval(s.poll); if (s.timer) window.clearTimeout(s.timer); }); syncs.clear(); }

const EMPTY: Snapshot = { sections: { sections: [], assign: {} }, icons: {}, open: null, leads: {}, synced: false, syncError: null };

/** Icons and department assignments only: no sync, so any number of avatars can use it. */
export function useBotIcons(workspaceId: string) {
  const snap = React.useSyncExternalStore(subscribe, () => (workspaceId ? get(workspaceId) : EMPTY), () => EMPTY);
  return { icons: snap.icons, assign: snap.sections.assign };
}

export function useBots(workspaceId: string) {
  const snap = React.useSyncExternalStore(subscribe, () => (workspaceId ? get(workspaceId) : EMPTY), () => EMPTY);
  React.useEffect(() => (workspaceId ? join(workspaceId) : undefined), [workspaceId]);
  return {
    ...snap,
    setBriefDraft: (briefDraft?: string) => workspaceId && set(workspaceId, { briefDraft }),
    setDelegating: (delegating: boolean) => workspaceId && set(workspaceId, { delegating }),
    setSections: (sections: SectionState) => { if (!workspaceId) return; set(workspaceId, { sections }); edited(workspaceId); },
    setIcon: (agentName: string, icon: JobIcon) => workspaceId && set(workspaceId, { icons: { ...get(workspaceId).icons, [agentName]: icon } }),
    /** Make a bot the manager of a department, or set who owns it. */
    setLead: (dept: string, lead: Lead) => { if (!workspaceId) return; set(workspaceId, { leads: { ...get(workspaceId).leads, [dept]: { ...get(workspaceId).leads[dept], ...lead } } }); edited(workspaceId); }, // live store: several calls in one tick all land
    /** The department the Departments page shows; null shows them all. */
    setOpen: (open: string | null) => workspaceId && set(workspaceId, { open }),
  };
}
