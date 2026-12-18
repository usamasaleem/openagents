'use client';

/**
 * Muzmesh: messages waiting for a busy agent stay in sight above the chat box.
 * "Edit" takes one back into the box (nothing is lost on a typo); "Cancel"
 * drops it. Upstream only listed them in a side tab.
 */
import { useEffect } from 'react';
import { Clock, Pencil, X } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { setQueueRecall } from './recall';
import { prefillComposer } from '@/components/chat/composer-prefill';
import { useQueuedMessages, type PendingQueueEntry } from '@/components/chat/use-queued-messages';
import type { WorkspaceAgent, WorkspaceMessage } from '@/lib/types';

export function QueuedStrip({ channel, messages, pending, agents, draft }: {
  channel: string | null; messages: WorkspaceMessage[]; pending: PendingQueueEntry[]; agents: WorkspaceAgent[]; draft: string;
}) {
  const t = useT();
  const { queued, cancel } = useQueuedMessages(channel, messages, pending, agents);
  const edit = (id: string, content: string) => {
    void cancel(id);
    prefillComposer(draft.trim() ? `${content}\n\n${draft}` : content);
  };
  const newest = [...queued].reverse().find((q) => !q.pending);
  useEffect(() => {
    if (!newest) return;
    setQueueRecall(() => { edit(newest.queueId, newest.content); return true; });
    return () => setQueueRecall(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.queueId, draft]);
  if (!queued.length) return null;
  return (
    <ul className="mb-1 flex flex-col gap-1" aria-label={t('mzQueue.title')}>
      {queued.map((q, i) => (
        <li key={q.queueId} className="flex items-start gap-2 rounded-lg border border-dashed bg-muted/40 px-2.5 py-1.5 text-sm">
          <Clock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-xs text-muted-foreground">{q.pending ? t('mzQueue.sending') : t('mzQueue.next', { position: i + 1 })}</div>
            <p className="line-clamp-2 whitespace-pre-wrap break-words">{q.content}</p>
          </div>
          {!q.pending && (
            <>
              <button type="button" className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground" onClick={() => edit(q.queueId, q.content)} aria-label={t('mzQueue.edit')} title={t('mzQueue.edit')}><Pencil className="size-3.5" /></button>
              <button type="button" className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground" onClick={() => void cancel(q.queueId)} aria-label={t('mzQueue.cancel')} title={t('mzQueue.cancel')}><X className="size-3.5" /></button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
