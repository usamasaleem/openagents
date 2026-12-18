'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, History, RotateCcw, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { WithTooltip } from '@/components/ui/with-tooltip';
import { useT } from '@/lib/i18n';
import type { SlotProps } from '../registry';
import { acceptProposal, downloadRevision, listRevisions, rejectProposal, restoreRevision, type Revision } from './api';

const POLL_MS = 15_000;
const who = (author: string) => author.replace(/^(openagents:|human:)/, '');
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

/** Versions of the open file. Reloads the panel when someone else changes it. */
export function ArtifactHistory({ fileId, onChanged }: SlotProps['artifact-actions']) {
  const t = useT();
  const [revisions, setRevisions] = useState<Revision[] | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await listRevisions(fileId);
      setRevisions(list);
      const head = list.find((r) => r.status !== 'proposed' && r.status !== 'rejected')?.id ?? null;
      if (latest.current !== null && head !== latest.current) onChanged();
      latest.current = head ?? '';
    } catch { /* no access or offline: the button just stays empty */ }
  }, [fileId, onChanged]);

  useEffect(() => {
    latest.current = null;
    setRevisions(null);
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const current = revisions?.find((r) => r.status === 'published' || r.status === 'accepted');
  const act = async (revision: Revision, kind: 'restore' | 'accept' | 'reject') => {
    if (!current || busy) return;
    setBusy(true);
    try {
      if (kind === 'restore') await restoreRevision(fileId, revision.id, current.sha256);
      else if (kind === 'accept') await acceptProposal(fileId, revision.id, current.sha256);
      else await rejectProposal(fileId, revision.id);
      toast.success(t(`artifactHistory.${kind === 'restore' ? 'restored' : kind === 'accept' ? 'accepted' : 'rejected'}`, { number: revision.number }));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('artifactHistory.failed'));
      await load();
    } finally { setBusy(false); }
  };

  const count = revisions?.length ?? 0;
  const pending = revisions?.filter((r) => r.status === 'proposed').length ?? 0;
  return (
    <Popover onOpenChange={(open) => { if (open) void load(); }}>
      <WithTooltip label={t('artifactHistory.title')}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('artifactHistory.title')} className="relative">
            <History className="size-4" />
            {pending > 0 ? <span aria-label={t('artifactHistory.pending', { count: pending })} className="absolute -top-0.5 -right-0.5 rounded-full bg-primary px-1 text-[10px] leading-4 text-primary-foreground tabular-nums">{pending}</span>
              : count > 1 && <span className="absolute -top-0.5 -right-0.5 rounded-full bg-muted px-1 text-[10px] leading-4 text-muted-foreground tabular-nums">{count}</span>}
          </Button>
        </PopoverTrigger>
      </WithTooltip>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-3 py-2 text-sm font-semibold">{t('artifactHistory.title')}</div>
        {!revisions ? <p className="p-3 text-xs text-muted-foreground">{t('artifactHistory.loading')}</p>
          : count === 0 ? <p className="p-3 text-xs text-muted-foreground">{t('artifactHistory.empty')}</p> : (
            <ol className="max-h-80 overflow-auto py-1">
              {revisions.map((revision) => (
                <li key={revision.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">
                      v{revision.number} · {who(revision.author)}
                      {revision.id === current?.id && <span className="ml-1.5 rounded bg-muted px-1 font-normal text-muted-foreground">{t('artifactHistory.current')}</span>}
                      {revision.status !== 'published' && <span className={revision.status === 'proposed' ? 'ml-1.5 rounded bg-primary px-1 font-normal text-primary-foreground' : 'ml-1.5 rounded border px-1 font-normal text-muted-foreground'}>{t(`artifactHistory.status.${revision.status}`)}</span>}
                    </div>
                    <div className="truncate text-muted-foreground">
                      {when(revision.createdAt)} · {size(revision.size)}{revision.note && ` · ${revision.note === 'original' ? t('artifactHistory.original') : revision.note}`}
                    </div>
                  </div>
                  <WithTooltip label={t('artifactHistory.download')}>
                    <Button variant="ghost" size="icon-sm" aria-label={`${t('artifactHistory.download')} v${revision.number}`}
                      onClick={() => void downloadRevision(fileId, revision).catch(() => toast.error(t('artifactHistory.failed')))}>
                      <Download className="size-3.5" />
                    </Button>
                  </WithTooltip>
                  {revision.status === 'proposed' ? (
                    <>
                      <WithTooltip label={t('artifactHistory.accept')}>
                        <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`${t('artifactHistory.accept')} v${revision.number}`} onClick={() => void act(revision, 'accept')}>
                          <Check className="size-3.5" />
                        </Button>
                      </WithTooltip>
                      <WithTooltip label={t('artifactHistory.reject')}>
                        <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`${t('artifactHistory.reject')} v${revision.number}`} onClick={() => void act(revision, 'reject')}>
                          <X className="size-3.5" />
                        </Button>
                      </WithTooltip>
                    </>
                  ) : revision.id !== current?.id && revision.status !== 'rejected' && (
                    <WithTooltip label={t('artifactHistory.restore')}>
                      <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`${t('artifactHistory.restore')} v${revision.number}`} onClick={() => void act(revision, 'restore')}>
                        <RotateCcw className="size-3.5" />
                      </Button>
                    </WithTooltip>
                  )}
                </li>
              ))}
            </ol>
          )}
        <p className="border-t px-3 py-2 text-[11px] text-muted-foreground">{t('artifactHistory.note')}</p>
      </PopoverContent>
    </Popover>
  );
}
