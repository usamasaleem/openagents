'use client';

import { Laptop, Server } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { summarize, useMyExecution } from './store';

const TONE = { ready: 'bg-green-500', offline: 'bg-amber-400', attention: 'bg-amber-400', no_device: 'bg-zinc-300', unknown: 'bg-zinc-300' } as const;

/** Which server answered this page. Only the standby VM serves /muzmesh-server; on the Mac it is a 404. */
function useServerHost() {
  const [host, setHost] = useState<'mac' | 'aws' | null>(null);
  useEffect(() => {
    let live = true;
    const check = async () => {
      try {
        const res = await fetch('/muzmesh-server', { cache: 'no-store' });
        const next = res.status === 404 ? 'mac' : res.ok && (await res.text()).trim() === 'aws' ? 'aws' : null;
        if (live) setHost(next);
      } catch {
        if (live) setHost(null);
      }
    };
    void check();
    const timer = setInterval(check, 60_000);
    return () => { live = false; clearInterval(timer); };
  }, []);
  return host;
}

/** Composer chip: is your own computer ready? Work never runs on another computer, so say when yours is off. */
export function ExecutionComposerChip({ className }: { className?: string }) {
  const t = useT();
  const { data } = useMyExecution();
  const s = summarize(data);
  const host = useServerHost();
  return (
    <>
      {s === 'unknown' ? null : (
        <span className={cn('items-center gap-1.5 text-xs text-muted-foreground', className)} title={t('myComputer.promise')}>
          <Laptop className="size-3.5" />
          <span className={cn('size-1.5 rounded-full', TONE[s])} />
          {t(`myComputer.chip.${s}` as never)}
        </span>
      )}
      {host ? (
        <span className={cn('items-center gap-1.5 text-xs', host === 'aws' ? 'font-medium text-orange-600' : 'text-muted-foreground', className)}
          title={t(`myComputer.server.${host}Hint` as never)}>
          <Server className="size-3.5" />
          {t(`myComputer.server.${host}` as never)}
        </span>
      ) : null}
    </>
  );
}
