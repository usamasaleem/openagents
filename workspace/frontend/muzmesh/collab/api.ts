'use client';
/** Thread delegations and who is here. Shared, polled reads: many widgets, one request. */
import { useCallback, useSyncExternalStore } from 'react';
import { workspaceApi } from '@/lib/api';

export type DelegationStatus = 'open' | 'overdue' | 'done' | 'failed' | 'cancelled' | 'blocked';

export interface Delegation {
  key: string;
  messageId: string;
  parentKey: string | null;
  depth: number;
  from: string;
  to: string;
  fromPerson?: boolean;
  request: string | null;
  expected: string | null;
  status: DelegationStatus;
  blockedReason: string | null;
  createdAt: number;
  targetOffline?: boolean;
}

export interface Person { email: string; name: string }

interface Poll<T> { value: T; listeners: Set<() => void>; timer?: ReturnType<typeof setInterval> }
const polls = new Map<string, Poll<unknown>>();

/** Polls while at least one component is subscribed and the tab is visible. */
function usePolled<T>(key: string | null, empty: T, load: () => Promise<T>, ms: number): T {
  const subscribe = useCallback((listener: () => void) => {
    if (!key) return () => {};
    const poll = (polls.get(key) ?? polls.set(key, { value: empty, listeners: new Set() }).get(key)!) as Poll<T>;
    const refresh = async () => {
      if (document.visibilityState === 'hidden' || !workspaceApi.isConfigured?.()) return;
      try {
        const value = await load();
        if (JSON.stringify(value) === JSON.stringify(poll.value)) return;
        poll.value = value;
        poll.listeners.forEach((notify) => notify());
      } catch { /* Keep the last reading; the next tick retries. */ }
    };
    poll.listeners.add(listener);
    if (!poll.timer) {
      poll.timer = setInterval(refresh, ms);
      void refresh();
    }
    return () => {
      poll.listeners.delete(listener);
      if (!poll.listeners.size) { clearInterval(poll.timer); poll.timer = undefined; }
    };
    // `empty` and `load` are stable per key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ms]);
  return useSyncExternalStore(subscribe, () => (key ? (polls.get(key)?.value as T) : undefined) ?? empty, () => empty);
}

const NO_TASKS: Delegation[] = [];
const NOBODY: Person[] = [];
const network = () => workspaceApi.currentWorkspaceId?.() ?? '';

export function useDelegations(channel: string | null | undefined): Delegation[] {
  const key = channel && !channel.startsWith('dm:') && network() ? `tasks:${network()}:${channel}` : null;
  return usePolled(key, NO_TASKS, async () => (await workspaceApi.extensionRequest<{ delegations?: Delegation[] }>(
    `/v1/muzmesh/collab/delegations?${new URLSearchParams({ network: network(), channel: channel! })}`,
  )).delegations ?? NO_TASKS, 10_000);
}

/** Also the heartbeat that lists you as here. */
export function usePresence(): Person[] {
  const key = network() ? `presence:${network()}` : null;
  return usePolled(key, NOBODY, async () => (await workspaceApi.extensionRequest<{ people?: Person[] }>(
    `/v1/muzmesh/collab/presence?${new URLSearchParams({ network: network() })}`, { method: 'POST' },
  )).people ?? NOBODY, 30_000);
}
