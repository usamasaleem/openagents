'use client';
import { useEffect, useState } from 'react';
import { MessageSquare, Plus, X } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useT } from '@/lib/i18n';
import { useWorkspace } from '@/lib/workspace-context';
import { useWaitingBots } from '../chats/use-need';
import c from './projects.module.css';

const key = (ws: string, id: string) => `mm:project-chats:${ws}:${id}`;

/**
 * A project room's chats (concept 4): the conversations about this project,
 * each with what it needs. Links are kept in this browser until projects
 * store them on the server.
 */
export function ProjectChats({ projectId }: { projectId: string }) {
  const t = useT();
  const { workspace, sessions, setCurrentSessionId, activeSessionIds, unreadSessionIds } = useWorkspace();
  const { openView, setThreadFilter, openMobileDetail } = useLayout();
  const waiting = useWaitingBots();
  const ws = workspace?.workspaceId || '';
  const [ids, setIds] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  useEffect(() => { try { setIds(JSON.parse(localStorage.getItem(key(ws, projectId)) || '[]')); } catch { setIds([]); } }, [ws, projectId]);
  const save = (next: string[]) => { setIds(next); try { localStorage.setItem(key(ws, projectId), JSON.stringify(next)); } catch { /* private mode */ } };

  const usable = sessions.filter((x) => x.status !== 'deleted' && x.status !== 'archived' && !x.sessionId.startsWith('task:'));
  const linked = ids.map((id) => usable.find((x) => x.sessionId === id)).filter((x): x is NonNullable<typeof x> => !!x);
  const open = (id: string) => { setCurrentSessionId(id); openView('threads'); setThreadFilter('all'); openMobileDetail(); };
  const state = (id: string, people: string[]) =>
    people.some((p) => waiting.has(p)) || unreadSessionIds.has(id) ? 'needs' : activeSessionIds.has(id) ? 'working' : null;

  return (
    <div className={c.chats}>
      <div className={c.chatsHead}>
        <span>{t('projectChats.title')}</span>
        <button type="button" onClick={() => setPicking((v) => !v)} aria-expanded={picking}><Plus size={14} />{t('projectChats.link')}</button>
      </div>
      {picking && !usable.some((x) => !ids.includes(x.sessionId)) && <p className={c.chatsNone}>{t('projectChats.nothing')}</p>}
      {picking && usable.some((x) => !ids.includes(x.sessionId)) && (
        <select autoFocus aria-label={t('projectChats.pick')} value="" onChange={(e) => { if (e.target.value) save([...ids, e.target.value]); setPicking(false); }}>
          <option value="">{t('projectChats.pick')}</option>
          {usable.filter((x) => !ids.includes(x.sessionId)).map((x) => <option key={x.sessionId} value={x.sessionId}>{x.title || x.sessionId}</option>)}
        </select>
      )}
      {linked.length === 0 && !picking && <p className={c.chatsNone}>{t('projectChats.none')}</p>}
      {linked.map((x) => {
        const st = state(x.sessionId, x.participants ?? []);
        return (
          <div key={x.sessionId} className={c.chatRow}>
            <button type="button" className={c.chatOpen} onClick={() => open(x.sessionId)}>
              <MessageSquare size={14} /><span>{x.title || x.sessionId}</span>
              {st && <small data-state={st}>{t(`projectChats.${st}`)}</small>}
            </button>
            <button type="button" className={c.chatUnlink} onClick={() => save(ids.filter((i) => i !== x.sessionId))} aria-label={t('projectChats.unlink', { name: x.title || '' })}><X size={13} /></button>
          </div>
        );
      })}
    </div>
  );
}
