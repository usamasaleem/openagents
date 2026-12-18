'use client';

/**
 * Agents sometimes link a file by its path on their own computer
 * (`/Users/me/.openagents/agents/x/shot.png`, `~/…`, `file://…`, `C:\…`).
 * Nobody else can open that, so instead of a broken image or a dead link we
 * say what happened and offer to ask the agent to share it to the thread.
 */
import { FileWarning } from 'lucide-react';
import { prefillComposer } from '@/components/chat/composer-prefill';
import { useT } from '@/lib/i18n';

const LOCAL = /^(?:file:\/\/|~\/|\/(?:Users|home|private|tmp|var|Volumes|root|opt|mnt)\/|[A-Za-z]:[\\/])/;

export function isLocalPath(src: unknown): src is string {
  return typeof src === 'string' && LOCAL.test(src.trim());
}

export function LocalFileNotice({ src, label }: { src: string; label?: string | null }) {
  const t = useT();
  const name = decodeURIComponent(src.replace(/^file:\/\//, '').split(/[\\/]/).pop() || src);
  return (
    <span data-local-file={src} className="my-1 inline-flex max-w-full items-center gap-2 rounded-lg border border-dashed bg-muted/40 px-2.5 py-1.5 align-middle text-xs">
      <FileWarning className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0">
        <span className="block truncate font-medium">{label || name}</span>
        <span className="block text-[11px] text-muted-foreground">{t('localFile.notShared')}</span>
      </span>
      <button type="button" className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-muted"
        onClick={() => prefillComposer(t('localFile.askText', { name }))}>
        {t('localFile.ask')}
      </button>
    </span>
  );
}
