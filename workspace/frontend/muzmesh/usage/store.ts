'use client';
/**
 * Shared client cache for compact usage widgets (composer, sidebar, agent
 * profile, agent directory). One request per key is shared across every
 * mounted widget, refreshed on a slow poll while someone is looking, and
 * invalidated after a manual refresh or visibility change.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { workspaceApi } from '@/lib/api';
import { usageApi } from './api';
import type { UsageWidget } from './types';

const POLL_MS = 60_000;

interface AgentEntry {
  widget: UsageWidget | null;
  fetchedAt: number;
  loading: boolean;
  error: boolean;
}

interface Snapshot {
  workspace: string;
  general: AgentEntry;
  byAgent: ReadonlyMap<string, AgentEntry>;
}

const EMPTY_ENTRY: AgentEntry = { widget: null, fetchedAt: 0, loading: false, error: false };
let snapshot: Snapshot = {
  workspace: '',
  general: EMPTY_ENTRY,
  byAgent: new Map(),
};

const listeners = new Set<() => void>();
const inflight = new Map<string, Promise<void>>();
let timer: ReturnType<typeof setInterval> | null = null;
let activeKeys = new Map<string, number>();
let subscribers = 0;

const currentWorkspace = () => workspaceApi.currentWorkspaceId?.() ?? '';
const configured = () => !!workspaceApi.isConfigured?.() && typeof usageApi.getUsageWidget === 'function';

function publish(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) listener();
}

function entryFor(agent?: string | null): AgentEntry {
  if (!agent) return snapshot.general;
  return snapshot.byAgent.get(agent) || EMPTY_ENTRY;
}

function setEntry(agent: string | null | undefined, entry: AgentEntry) {
  if (!agent) {
    publish({ general: entry });
    return;
  }
  const next = new Map(snapshot.byAgent);
  next.set(agent, entry);
  publish({ byAgent: next });
}

/** Load (or refresh) the widget for the whole workspace or one agent. */
export function loadUsageWidget(agent?: string | null, { force = false } = {}): Promise<void> {
  if (!configured()) return Promise.resolve();
  const workspace = currentWorkspace();
  if (!workspace) return Promise.resolve();
  if (snapshot.workspace !== workspace) {
    snapshot = { workspace, general: EMPTY_ENTRY, byAgent: new Map() };
  }
  const key = agent ? `agent:${agent}` : 'general';
  const existing = entryFor(agent);
  if (!force && existing.widget && Date.now() - existing.fetchedAt < 5000) return Promise.resolve();
  const pending = inflight.get(key);
  if (pending) return pending;
  setEntry(agent, { ...existing, loading: true, error: false });
  const request = usageApi.getUsageWidget(agent || undefined)
    .then((widget) => {
      if (currentWorkspace() !== workspace) return;
      setEntry(agent, { widget, fetchedAt: Date.now(), loading: false, error: false });
    })
    .catch(() => {
      if (currentWorkspace() !== workspace) return;
      const prev = entryFor(agent);
      setEntry(agent, { ...prev, loading: false, error: !prev.widget });
    })
    .finally(() => { inflight.delete(key); });
  inflight.set(key, request);
  return request;
}

/** Drop cached widgets and reload the ones someone is watching. */
export function invalidateUsage() {
  const workspace = currentWorkspace();
  const agents = Array.from(activeKeys.keys()).filter((k) => k.startsWith('agent:')).map((k) => k.slice(6));
  snapshot = { workspace, general: EMPTY_ENTRY, byAgent: new Map() };
  for (const listener of listeners) listener();
  if (activeKeys.has('general')) void loadUsageWidget(null, { force: true });
  for (const agent of agents) void loadUsageWidget(agent, { force: true });
}

function startPolling() {
  if (timer || typeof window === 'undefined') return;
  timer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    for (const key of activeKeys.keys()) {
      if (key === 'general') void loadUsageWidget(null);
      else void loadUsageWidget(key.slice(6));
    }
  }, POLL_MS);
}

function stopPolling() {
  if (timer) { clearInterval(timer); timer = null; }
}

function onVisible() {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    for (const key of activeKeys.keys()) {
      if (key === 'general') void loadUsageWidget(null);
      else void loadUsageWidget(key.slice(6));
    }
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (subscribers === 0 && typeof window !== 'undefined') {
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
  }
  subscribers += 1;
  startPolling();
  return () => {
    listeners.delete(listener);
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0) {
      stopPolling();
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onVisible);
        document.removeEventListener('visibilitychange', onVisible);
      }
    }
  };
}

export function useUsageWidget(agent?: string | null) {
  const key = agent ? `agent:${agent}` : 'general';
  const state = useSyncExternalStore(
    subscribe,
    () => entryFor(agent),
    () => EMPTY_ENTRY,
  );
  // Workspace identity can change without a remount (switch workspace).
  const workspace = currentWorkspace();
  useEffect(() => {
    activeKeys.set(key, (activeKeys.get(key) || 0) + 1);
    if (snapshot.workspace !== workspace) {
      snapshot = { workspace, general: EMPTY_ENTRY, byAgent: new Map() };
    }
    void loadUsageWidget(agent);
    return () => {
      const count = (activeKeys.get(key) || 1) - 1;
      if (count <= 0) activeKeys.delete(key);
      else activeKeys.set(key, count);
    };
  }, [agent, key, workspace]);
  const refresh = useCallback(() => loadUsageWidget(agent, { force: true }), [agent]);
  return { widget: state.widget, loading: state.loading, error: state.error, refresh };
}
