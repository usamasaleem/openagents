'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, MessageSquare, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { WithTooltip } from '@/components/ui/with-tooltip';
import { useT } from '@/lib/i18n';
import { addComment, listComments, resolveComment, type Comment } from './api';

const who = (author: string) => author.replace(/^(openagents:|human:)/, '');

/** Text the person has selected in the open preview, to quote in a comment. */
function selectedPassage(): string {
  const selection = typeof window !== 'undefined' ? window.getSelection() : null;
  const node = selection?.anchorNode;
  const inPreview = node && (node instanceof Element ? node : node.parentElement)?.closest('[data-artifact-preview]');
  return inPreview ? (selection?.toString() ?? '').trim().slice(0, 1000) : '';
}

export function ArtifactComments({ fileId }: { fileId: string }) {
  const t = useT();
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [draft, setDraft] = useState('');
  const [quote, setQuote] = useState('');
  const [busy, setBusy] = useState(false);
  const [showResolved, setShowResolved] = useState(false);

  const load = useCallback(async () => {
    try { setComments(await listComments(fileId)); } catch { /* hidden or offline */ }
  }, [fileId]);
  useEffect(() => { setComments(null); void load(); }, [load]);

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try { await task(); await load(); } catch (error) { toast.error(error instanceof Error ? error.message : t('artifactHistory.failed')); } finally { setBusy(false); }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    void run(async () => { await addComment(fileId, draft.trim(), quote); setDraft(''); setQuote(''); });
  };

  const open = comments?.filter((c) => !c.resolvedAt) ?? [];
  const shown = showResolved ? comments ?? [] : open;
  return (
    <Popover onOpenChange={(isOpen) => { if (isOpen) { setQuote(selectedPassage()); void load(); } }}>
      <WithTooltip label={t('artifactComments.title')}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('artifactComments.title')} className="relative">
            <MessageSquare className="size-4" />
            {open.length > 0 && <span className="absolute -top-0.5 -right-0.5 rounded-full bg-muted px-1 text-[10px] leading-4 text-muted-foreground tabular-nums">{open.length}</span>}
          </Button>
        </PopoverTrigger>
      </WithTooltip>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center border-b px-3 py-2">
          <span className="flex-1 text-sm font-semibold">{t('artifactComments.title')}</span>
          {(comments?.length ?? 0) > open.length && (
            <button type="button" className="text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => setShowResolved((v) => !v)}>
              {t(showResolved ? 'artifactComments.hideResolved' : 'artifactComments.showResolved')}
            </button>
          )}
        </div>
        <ul className="max-h-72 overflow-auto">
          {comments && shown.length === 0 && <li className="p-3 text-xs text-muted-foreground">{t('artifactComments.empty')}</li>}
          {shown.map((c) => (
            <li key={c.id} className={c.resolvedAt ? 'border-b px-3 py-2 text-xs opacity-60' : 'border-b px-3 py-2 text-xs'}>
              <div className="flex items-center gap-1">
                <span className="flex-1 font-medium">{who(c.author)}</span>
                <WithTooltip label={t(c.resolvedAt ? 'artifactComments.reopen' : 'artifactComments.resolve')}>
                  <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={t(c.resolvedAt ? 'artifactComments.reopen' : 'artifactComments.resolve')}
                    onClick={() => void run(() => resolveComment(fileId, c.id, !c.resolvedAt))}>
                    {c.resolvedAt ? <Undo2 className="size-3.5" /> : <Check className="size-3.5" />}
                  </Button>
                </WithTooltip>
              </div>
              {c.quote && <blockquote className="my-1 border-l-2 pl-2 text-muted-foreground italic">{c.quote}</blockquote>}
              <p className="whitespace-pre-wrap">{c.body}</p>
            </li>
          ))}
        </ul>
        <form onSubmit={submit} className="flex flex-col gap-1.5 p-3">
          {quote && (
            <div className="flex items-start gap-1 text-xs">
              <blockquote className="flex-1 border-l-2 pl-2 text-muted-foreground italic line-clamp-3">{quote}</blockquote>
              <button type="button" aria-label={t('artifactComments.dropQuote')} className="text-muted-foreground" onClick={() => setQuote('')}>×</button>
            </div>
          )}
          <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} maxLength={4000} placeholder={t('artifactComments.placeholder')}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e); }} />
          <div className="flex items-center gap-2">
            <span className="flex-1 text-[11px] text-muted-foreground">{t('artifactComments.hint')}</span>
            <Button type="submit" size="sm" disabled={busy || !draft.trim()}>{t('artifactComments.add')}</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
