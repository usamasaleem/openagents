'use client';

import { Laptop } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { summarize, useMyExecution } from './store';

const TONE = { ready: 'bg-green-500', offline: 'bg-amber-400', attention: 'bg-amber-400', no_device: 'bg-zinc-300', unknown: 'bg-zinc-300' } as const;

/** Composer chip: is your own computer ready? Work never runs on another computer, so say when yours is off. */
export function ExecutionComposerChip({ className }: { className?: string }) {
  const t = useT();
  const { data } = useMyExecution();
  const s = summarize(data);
  if (s === 'unknown') return null;
  return (
    <span className={cn('items-center gap-1.5 text-xs text-muted-foreground', className)} title={t('myComputer.promise')}>
      <Laptop className="size-3.5" />
      <span className={cn('size-1.5 rounded-full', TONE[s])} />
      {t(`myComputer.chip.${s}` as never)}
    </span>
  );
}
