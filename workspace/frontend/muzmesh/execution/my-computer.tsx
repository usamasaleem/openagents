'use client';

import { Laptop, RefreshCw } from 'lucide-react';
import { SettingsCard } from '@/components/settings/settings-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { ProviderStatus } from './api';
import { refreshExecution, summarize, useMyExecution } from './store';

const DOT: Record<string, string> = {
  ready: 'bg-green-500', busy: 'bg-sky-500',
  agent_offline: 'bg-amber-400', no_agent: 'bg-amber-400', not_signed_in: 'bg-amber-400', not_installed: 'bg-zinc-300',
};
function dot(state: string) { return DOT[state] ?? 'bg-zinc-300 dark:bg-zinc-600'; }

function ProviderRow({ p }: { p: ProviderStatus }) {
  const t = useT();
  return (
    <div className="flex items-start gap-3 py-2">
      <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', dot(p.state))} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-sm font-medium">
          {p.label}
          {p.agent ? <Badge variant="outline" className="font-mono text-xs">{p.agent}</Badge> : null}
        </div>
        <p className="text-sm text-muted-foreground">{p.message}</p>
        {p.computer?.name ? <p className="text-xs text-muted-foreground">{t('myComputer.runsOn', { computer: p.computer.name })}</p> : null}
      </div>
    </div>
  );
}

/** Settings > My computer: where your Claude Code and Codex run, and whether they can take work now. */
export function MyComputerSettings() {
  const t = useT();
  const { data, error, loading } = useMyExecution();
  const overall = summarize(data);
  return (
    <SettingsCard title={t('myComputer.title')} description={t('myComputer.description')}>
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="inline-flex items-center gap-2 text-muted-foreground"><Laptop className="size-4" />{t(`myComputer.summary.${overall}` as never)}</span>
        <Button size="sm" variant="ghost" onClick={() => void refreshExecution()} disabled={loading}>
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />{t('myComputer.refresh')}
        </Button>
      </div>
      {error && !data ? <p className="text-sm text-destructive">{t('myComputer.loadFailed')}</p> : null}
      <div className="divide-y">{data?.providers.map((p) => <ProviderRow key={p.type} p={p} />)}</div>
      {data && data.devices.length === 0 ? (
        <p className="mt-3 rounded-md bg-muted p-3 text-sm">{t('myComputer.pairSteps')}</p>
      ) : null}
      {data?.devices.map((d) => (
        <div key={d.nodeId} className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <span className={cn('size-1.5 rounded-full', d.online ? 'bg-green-500' : 'bg-zinc-300')} />
          {d.name ?? d.nodeId}{d.os ? ` · ${d.os}` : ''} · {d.online ? t('myComputer.online') : t('myComputer.offline')}
        </div>
      ))}
      <p className="mt-3 text-xs text-muted-foreground">{t('myComputer.promise')}</p>
    </SettingsCard>
  );
}
