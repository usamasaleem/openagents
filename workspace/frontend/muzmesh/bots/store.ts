'use client';
import * as React from 'react';
import { loadSections, saveSections, type SectionState } from '../rail/sections';
import { loadIcons, saveIcons, type JobIcon } from './jobs';

/**
 * One in-memory copy of each workspace's departments and bot icons, shared
 * by the sidebar and the Departments page so a change in one shows in the
 * other at once. Saved to localStorage on every change.
 */
interface Snapshot { sections: SectionState; icons: Record<string, JobIcon>; open: string | null }
const cache = new Map<string, Snapshot>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

function get(ws: string): Snapshot {
  let s = cache.get(ws);
  if (!s) { s = { sections: loadSections(ws), icons: loadIcons(ws), open: null }; cache.set(ws, s); }
  return s;
}
function set(ws: string, patch: Partial<Snapshot>) {
  const next = { ...get(ws), ...patch };
  cache.set(ws, next);
  if (patch.sections) saveSections(ws, next.sections);
  if (patch.icons) saveIcons(ws, next.icons);
  emit();
}

const EMPTY: Snapshot = { sections: { sections: [], assign: {} }, icons: {}, open: null };

export function useBots(workspaceId: string) {
  const snap = React.useSyncExternalStore(subscribe, () => (workspaceId ? get(workspaceId) : EMPTY), () => EMPTY);
  return {
    ...snap,
    setSections: (sections: SectionState) => workspaceId && set(workspaceId, { sections }),
    setIcon: (agentName: string, icon: JobIcon) => workspaceId && set(workspaceId, { icons: { ...snap.icons, [agentName]: icon } }),
    /** The department the Departments page shows; null shows them all. */
    setOpen: (open: string | null) => workspaceId && set(workspaceId, { open }),
  };
}
