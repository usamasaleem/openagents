'use client';
/** One shared, slowly refreshed read of "my computer" for every widget that shows it. */
import { useEffect, useSyncExternalStore } from 'react';
import { executionApi, type MyExecution } from './api';

const POLL_MS = 30_000;
interface Snap { data: MyExecution | null; error: boolean; loading: boolean }
let snap: Snap = { data: null, error: false, loading: false };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function set(next: Partial<Snap>) { snap = { ...snap, ...next }; listeners.forEach((l) => l()); }

export async function refreshExecution(): Promise<void> {
  set({ loading: true });
  try { set({ data: await executionApi.mine(), error: false, loading: false }); }
  catch { set({ error: true, loading: false }); }
}

export function useMyExecution() {
  useEffect(() => {
    void refreshExecution();
    if (!timer) timer = setInterval(() => { if (!document.hidden) void refreshExecution(); }, POLL_MS);
    return () => { if (listeners.size === 0 && timer) { clearInterval(timer); timer = null; } };
  }, []);
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => snap, () => snap);
}

/** Overall line for the composer chip. */
export function summarize(data: MyExecution | null): 'unknown' | 'no_device' | 'ready' | 'offline' | 'attention' {
  if (!data) return 'unknown';
  if (data.devices.length === 0) return 'no_device';
  if (data.providers.some((p) => p.canRun)) return 'ready';
  if (data.devices.every((d) => !d.online)) return 'offline';
  return 'attention';
}
