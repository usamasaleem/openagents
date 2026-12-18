'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { teamRequest, type Overview } from '../team/api';
import { guest, localChange, localProject, type Change, type Active, type Stage } from './model';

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

function localData(key: string): Overview {
  return {
    email: guest,
    editable: true,
    channels: {},
    projects: JSON.parse(localStorage.getItem(key) || '[]'),
  };
}

export function useProjects() {
  const { workspace, currentUser } = useWorkspace();
  const local = !currentUser.isAuthenticated;
  const key = local
    ? 'mm.projects.guest.' + workspace?.workspaceId
    : JSON.stringify([workspace?.workspaceId, currentUser.id]);
  const [value, setValue] = useState<{ key: string; data: Overview }>();
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const data = value?.key === key ? value.data : undefined;
  const refresh = useCallback(async () => {
    if (!workspace?.workspaceId) return;
    const current = ++generation.current;
    try {
      const fresh = local ? localData(key) : await teamRequest<Overview>();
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
          local
            ? 'Could not read browser storage.'
            : denied
              ? 'Check your workspace membership and sign in again.'
              : 'Could not refresh projects. Check your connection and retry.',
        );
      }
    }
  }, [workspace?.workspaceId, local, key]);

  useEffect(() => {
    if (busy) return;
    void refresh();
    const run = () => {
      if (!document.hidden) void refresh();
    };
    const timer = local ? undefined : window.setInterval(run, 10000);
    window.addEventListener('focus', run);
    window.addEventListener('storage', run);
    return () => {
      ++generation.current;
      clearInterval(timer);
      window.removeEventListener('focus', run);
      window.removeEventListener('storage', run);
    };
  }, [refresh, busy]);

  async function write(
    p: Overview['projects'][number] | undefined,
    args: { name: string; brief: string } | { work: Change } | { member: string; role: string },
  ) {
    if (busy || !data?.editable) return;
    setBusy(true);
    setError('');
    ++generation.current;
    try {
      let id = p?.id;
      if (local) {
        const fresh = localData(key);
        if ('name' in args) {
          const item = localProject(args.name, args.brief);
          fresh.projects.unshift(item);
          id = item.id;
        } else if (p && 'work' in args) {
          const index = fresh.projects.findIndex((x) => x.id === p.id);
          if (fresh.projects[index]?.revision !== p.revision) throw { status: 409 };
          fresh.projects[index] = localChange(p as Active, args.work);
        } else throw Error('Unsupported local operation');
        localStorage.setItem(key, JSON.stringify(fresh.projects));
        setValue({ key, data: fresh });
      } else if ('name' in args) {
        id = (await teamRequest<{ id: string }>('', 'POST', args)).id;
      } else if (p) {
        await teamRequest('/' + p.id, 'PATCH', {
          revision: p.revision,
          ...('work' in args
            ? { action: 'work', work: args.work }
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
              : local
                ? 'Could not save. Check available browser storage.'
                : 'Save failed. Check your connection and retry.',
      );
    } finally {
      setBusy(false);
    }
  }
  return { data, local, error: error || loadError, busy, write, refresh, clearError: () => setError('') };
}
