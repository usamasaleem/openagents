'use client';
import * as React from 'react';
import { workspaceApi } from '@/lib/api';
import type { WorkspaceIssue } from '@/lib/types';

/** Load every task (a few pages is plenty for a small team) and refresh every 20s. */
export function useTasks() {
  const [issues, setIssues] = React.useState<WorkspaceIssue[] | null>(null);
  const [error, setError] = React.useState('');
  const [rev, setRev] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const all: WorkspaceIssue[] = [];
        let offset: number | null = 0;
        for (let page = 0; page < 4 && offset !== null; page++) {
          const res: { issues: WorkspaceIssue[]; next_offset: number | null } = await workspaceApi.listIssues({ offset });
          all.push(...res.issues);
          offset = res.next_offset;
        }
        if (live) { setIssues(all); setError(''); }
      } catch (e) { if (live) setError(e instanceof Error ? e.message : String(e)); }
    };
    void load();
    const timer = window.setInterval(load, 20000);
    return () => { live = false; window.clearInterval(timer); };
  }, [rev]);
  return { issues, error, reload: () => setRev((r) => r + 1) };
}
