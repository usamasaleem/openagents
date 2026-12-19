'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { teamRequest, type Overview } from '../team/api';
import type { Change, Stage } from './model';

export type Route = { id?: string; stage?: Stage; discuss?: boolean; brief?: string };
let destination: Route | undefined;
export function navigate(route: Route) {
  destination = route;
}
export function consumeRoute() {
  const r = destination;
  destination = undefined;
  return r;
}

/** A change to a project's tasks, notes or linked chats (the old Team board's actions). */
export type TeamAction = { action: 'task' | 'advance' | 'notes' | 'link' | 'unlink'; value: string; email?: string };

/**
 * Projects live on the server and are shared with the people added to them.
 * Guests (not signed in) are asked to sign in: browser-only projects were
 * removed (alignment D7) because nobody else could see them.
 */
export function useProjects() {
  const { workspace, currentUser } = useWorkspace();
  const signIn = !currentUser.isAuthenticated;
  const key = JSON.stringify([workspace?.workspaceId, currentUser.id]);
  const [value, setValue] = useState<{ key: string; data: Overview }>();
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const data = value?.key === key ? value.data : undefined;
  const refresh = useCallback(async () => {
    if (!workspace?.workspaceId || signIn) return;
    const current = ++generation.current;
    try {
      const fresh = await teamRequest<Overview>();
      if (current === generation.current) {
        setValue({ key, data: fresh });
        setLoadError('');
      }
    } catch (e) {
      if (current === generation.current) {
        const status = (e as { status?: number }).status;
        const denied = status === 401 || status === 403 || status === 404;
        if (denied) setValue(undefined);
        setLoadError(
          denied
            ? 'Check your workspace membership and sign in again.'
            : 'Could not refresh projects. Check your connection and retry.',
        );
      }
    }
  }, [workspace?.workspaceId, signIn, key]);

  useEffect(() => {
    if (busy) return;
    void refresh();
    const run = () => {
      if (!document.hidden) void refresh();
    };
    const timer = signIn ? undefined : window.setInterval(run, 10000);
    window.addEventListener('focus', run);
    return () => {
      ++generation.current;
      clearInterval(timer);
      window.removeEventListener('focus', run);
    };
  }, [refresh, busy]);

  async function write(
    p: Overview['projects'][number] | undefined,
    args: { name: string; brief: string } | { work: Change } | { member: string; role: string } | TeamAction,
  ) {
    if (busy || !data?.editable) return;
    setBusy(true);
    setError('');
    ++generation.current;
    try {
      let id = p?.id;
      if ('name' in args) {
        id = (await teamRequest<{ id: string }>('', 'POST', args)).id;
      } else if (p) {
        await teamRequest('/' + p.id, 'PATCH', {
          revision: p.revision,
          ...('work' in args
            ? { action: 'work', work: args.work }
            : 'action' in args
              ? args
              : { action: 'access', email: args.member, value: args.role }),
        });
      }
      return id;
    } catch (e) {
      const status = (e as { status?: number })?.status;
      setError(
        status === 409
          ? 'Someone else updated this project. Review the latest version and try again.'
          : status === 403
            ? 'You do not have permission for this action.'
            : status === 422
              ? 'Check the assignment, inputs and required approvals.'
              : 'Save failed. Check your connection and retry.',
      );
    } finally {
      setBusy(false);
    }
  }
  return { data, signIn, error: error || loadError, busy, write, refresh, clearError: () => setError('') };
}
