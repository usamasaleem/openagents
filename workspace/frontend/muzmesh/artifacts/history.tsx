'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, History, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { WithTooltip } from '@/components/ui/with-tooltip';
import { useT } from '@/lib/i18n';
import type { SlotProps } from '../registry';
import { downloadRevision, listRevisions, restoreRevision, type Revision } from './api';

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
      const head = list[0]?.id ?? null;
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

  const restore = async (revision: Revision) => {
    if (!revisions?.length || busy) return;
    setBusy(true);
    try {
      await restoreRevision(fileId, revision.id, revisions[0].sha256);
      toast.success(t('artifactHistory.restored', { number: revision.number }));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('artifactHistory.failed'));
      await load();
    } finally { setBusy(false); }
  };

  const count = revisions?.length ?? 0;
  return (
    <Popover onOpenChange={(open) => { if (open) void load(); }}>
      <WithTooltip label={t('artifactHistory.title')}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('artifactHistory.title')} className="relative">
            <History className="size-4" />
            {count > 1 && <span className="absolute -top-0.5 -right-0.5 rounded-full bg-muted px-1 text-[10px] leading-4 text-muted-foreground tabular-nums">{count}</span>}
          </Button>
        </PopoverTrigger>
      </WithTooltip>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-3 py-2 text-sm font-semibold">{t('artifactHistory.title')}</div>
        {!revisions ? <p className="p-3 text-xs text-muted-foreground">{t('artifactHistory.loading')}</p>
          : count === 0 ? <p className="p-3 text-xs text-muted-foreground">{t('artifactHistory.empty')}</p> : (
            <ol className="max-h-80 overflow-auto py-1">
              {revisions.map((revision, i) => (
                <li key={revision.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">
                      v{revision.number} · {who(revision.author)}
                      {i === 0 && <span className="ml-1.5 rounded bg-muted px-1 font-normal text-muted-foreground">{t('artifactHistory.current')}</span>}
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
                  {i > 0 && (
                    <WithTooltip label={t('artifactHistory.restore')}>
                      <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`${t('artifactHistory.restore')} v${revision.number}`} onClick={() => void restore(revision)}>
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
