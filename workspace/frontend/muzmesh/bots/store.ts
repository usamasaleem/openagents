'use client';
import * as React from 'react';
import { loadSections, saveSections, type SectionState } from '../rail/sections';
import { loadIcons, saveIcons, type JobIcon } from './jobs';

/**
 * One in-memory copy of each workspace's departments and bot icons, shared
 * by the sidebar and the Departments page so a change in one shows in the
 * other at once. Saved to localStorage on every change.
 */
/** Per department: the bot that runs it and the boss (email) who owns it. */
export interface Lead { manager?: string | null; boss?: string | null }
const LEADS = (ws: string) => `mm:leads:${ws}`;
function loadLeads(ws: string): Record<string, Lead> { try { return JSON.parse(localStorage.getItem(LEADS(ws)) || '{}'); } catch { return {}; } }

interface Snapshot { leads: Record<string, Lead>; delegating?: boolean; sections: SectionState; icons: Record<string, JobIcon>; open: string | null }
const cache = new Map<string, Snapshot>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

function get(ws: string): Snapshot {
  let s = cache.get(ws);
  if (!s) { s = { sections: loadSections(ws), icons: loadIcons(ws), open: null, leads: loadLeads(ws) }; cache.set(ws, s); }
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

const EMPTY: Snapshot = { sections: { sections: [], assign: {} }, icons: {}, open: null, leads: {} };

export function useBots(workspaceId: string) {
  const snap = React.useSyncExternalStore(subscribe, () => (workspaceId ? get(workspaceId) : EMPTY), () => EMPTY);
  return {
    ...snap,
    setDelegating: (delegating: boolean) => workspaceId && set(workspaceId, { delegating }),
    setSections: (sections: SectionState) => workspaceId && set(workspaceId, { sections }),
    setIcon: (agentName: string, icon: JobIcon) => workspaceId && set(workspaceId, { icons: { ...get(workspaceId).icons, [agentName]: icon } }),
    /** Make a bot the manager of a department, or set who owns it. */
    setLead: (dept: string, lead: Lead) => workspaceId && set(workspaceId, { leads: { ...get(workspaceId).leads, [dept]: { ...get(workspaceId).leads[dept], ...lead } } }), // live store: several calls in one tick all land
    /** The department the Departments page shows; null shows them all. */
    setOpen: (open: string | null) => workspaceId && set(workspaceId, { open }),
  };
}
