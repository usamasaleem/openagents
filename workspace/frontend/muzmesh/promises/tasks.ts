'use client';
import * as React from 'react';
import { workspaceApi } from '@/lib/api';
import type { WorkspaceIssue } from '@/lib/types';

interface TaskFeed { issues: WorkspaceIssue[] | null; error: string }
const feeds = new Map<string, { state: TaskFeed; subs: Set<() => void>; timer: number | null; load: () => Promise<void> }>();

/** One poll per workspace, however many views read it (rail count, Today, What we owe). */
function feedFor(ws: string) {
  let feed = feeds.get(ws);
  if (feed) return feed;
  const f = {
    state: { issues: null, error: '' } as TaskFeed,
    subs: new Set<() => void>(),
    timer: null as number | null,
    load: async () => {
      try {
        const all: WorkspaceIssue[] = [];
        let offset: number | null = 0;
        for (let page = 0; page < 4 && offset !== null; page++) {
          const res: { issues: WorkspaceIssue[]; next_offset: number | null } = await workspaceApi.listIssues({ offset });
          all.push(...res.issues);
          offset = res.next_offset;
        }
        f.state = { issues: all, error: '' };
      } catch (e) { f.state = { ...f.state, error: e instanceof Error ? e.message : String(e) }; }
      f.subs.forEach((fn) => fn());
    },
  };
  feeds.set(ws, f);
  return f;
}

/** Every task (a few pages is plenty for a small team), refreshed every 20s while anything reads it. */
export function useTasks() {
  const ws = workspaceApi.currentWorkspaceId();
  const feed = feedFor(ws);
  const state = React.useSyncExternalStore(
    React.useCallback((fn: () => void) => {
      feed.subs.add(fn);
      if (feed.timer === null) { void feed.load(); feed.timer = window.setInterval(() => void feed.load(), 20000); }
      return () => {
        feed.subs.delete(fn);
        if (!feed.subs.size && feed.timer !== null) { window.clearInterval(feed.timer); feed.timer = null; }
      };
    }, [feed]),
    () => feed.state,
    () => feed.state,
  );
  return { issues: state.issues, error: state.error, reload: () => void feed.load() };
}

/** Mark a promise kept: close its task, as the signed-in person. Used by What we owe and Today. */
export function keepPromise(issueId: string, me: { id: string; name: string }) {
  return workspaceApi.updateIssue(issueId, { status: 'closed', source: `human:${me.id}`, source_name: me.name });
}
