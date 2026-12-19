'use client';
import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Plus, X } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useT } from '@/lib/i18n';
import { useWorkspace } from '@/lib/workspace-context';
import { useWaitingBots } from '../chats/use-need';
import { teamRequest, type Overview, type Project } from '../team/api';
import type { TeamAction } from './data';
import c from './projects.module.css';

/** Where links used to be kept, per browser, before they moved to the server. */
const legacyKey = (ws: string, id: string) => `mm:project-chats:${ws}:${id}`;

/** Server channel keys for chat ids this browser had linked; unknown or private chats are skipped. */
export function legacyLinks(saved: string[], channels: Overview['channels'], linked: string[]): string[] {
  const byName = new Map(Object.entries(channels).map(([key, ch]) => [ch.name, key]));
  return [...new Set(saved.map((id) => byName.get(id)).filter((k): k is string => !!k && !linked.includes(k)))];
}

/**
 * A project's chats: the workspace threads linked to it, each with what it
 * needs. Links are stored on the project on the server, so every member sees
 * the same list; only the owner links or unlinks. Links this browser kept
 * before are moved to the server once, when the owner opens the project.
 */
export function ProjectChats({ project, data, write, refresh }: {
  project: Project; data: Overview;
  write: (p: Project, args: TeamAction) => Promise<string | undefined>;
  refresh: () => Promise<void>;
}) {
  const t = useT();
  const { workspace, sessions, setCurrentSessionId, activeSessionIds, unreadSessionIds } = useWorkspace();
  const { openView, setThreadFilter, openMobileDetail } = useLayout();
  const waiting = useWaitingBots();
  const [picking, setPicking] = useState(false);
  const owner = project.role === 'owner';
  const ws = workspace?.workspaceId || '';

  const moved = useRef(false);
  useEffect(() => {
    if (!owner || moved.current || !ws) return;
    moved.current = true;
    let saved: string[] = [];
    try { saved = JSON.parse(localStorage.getItem(legacyKey(ws, project.id)) || '[]'); } catch { /* unreadable: nothing to move */ }
    const keys = legacyLinks(saved, data.channels, project.threads);
    if (!saved.length) return;
    void (async () => {
      // One at a time: each save bumps the project's revision.
      let revision = project.revision;
      try {
        for (const value of keys) revision = (await teamRequest<{ revision: number }>('/' + project.id, 'PATCH', { revision, action: 'link', value })).revision;
        localStorage.removeItem(legacyKey(ws, project.id));
      } catch { /* kept in this browser; tried again next time */ }
      if (keys.length) await refresh();
    })();
  }, [owner, ws, project, data.channels, refresh]);

  const linked = project.threads.map((key) => ({ key, ...data.channels[key] })).filter((x) => x.name);
  const free = Object.entries(data.channels).filter(([key]) => !project.threads.includes(key));
  const open = (id: string) => { setCurrentSessionId(id); openView('threads'); setThreadFilter('all'); openMobileDetail(); };
  const people = (id: string) => sessions.find((x) => x.sessionId === id)?.participants ?? [];
  const state = (id: string) => (people(id).some((p) => waiting.has(p)) || unreadSessionIds.has(id) ? 'needs' : activeSessionIds.has(id) ? 'working' : null);

  return (
    <div className={c.chats}>
      <div className={c.chatsHead}>
        <span>{t('projectChats.title')}</span>
        {owner && <button type="button" onClick={() => setPicking((v) => !v)} aria-expanded={picking}><Plus size={14} />{t('projectChats.link')}</button>}
      </div>
      {picking && !free.length && <p className={c.chatsNone}>{t('projectChats.nothing')}</p>}
      {picking && free.length > 0 && (
        <select autoFocus aria-label={t('projectChats.pick')} value="" onChange={(e) => {
          if (e.target.value) void write(project, { action: 'link', value: e.target.value });
          setPicking(false);
        }}>
          <option value="">{t('projectChats.pick')}</option>
          {free.map(([key, ch]) => <option key={key} value={key}>{ch.title}</option>)}
        </select>
      )}
      {linked.length === 0 && !picking && <p className={c.chatsNone}>{t('projectChats.none')}</p>}
      {linked.map((x) => {
        const st = state(x.name);
        return (
          <div key={x.key} className={c.chatRow}>
            <button type="button" className={c.chatOpen} onClick={() => open(x.name)}>
              <MessageSquare size={14} /><span>{x.title}</span>
              {st && <small data-state={st}>{t(`projectChats.${st}`)}</small>}
            </button>
            {owner && <button type="button" className={c.chatUnlink} onClick={() => void write(project, { action: 'unlink', value: x.key })} aria-label={t('projectChats.unlink', { name: x.title })}><X size={13} /></button>}
          </div>
        );
      })}
    </div>
  );
}
