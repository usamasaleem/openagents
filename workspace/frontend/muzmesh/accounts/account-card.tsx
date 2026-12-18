'use client';

/** "Account" line in an agent's settings: main or backup, and since when. */
import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { useT } from '@/lib/i18n';
import type { SlotProps } from '../registry';
import { listAccounts, type AgentAccount } from './api';

export function AccountCard({ agent }: SlotProps['agent-settings']) {
  const t = useT();
  const [row, setRow] = useState<AgentAccount | null>(null);
  useEffect(() => {
    let live = true;
    setRow(null);
    listAccounts().then((d) => { if (live) setRow(d.accounts?.[agent] ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [agent]);
  if (!row) return null;
  const when = row.since ? new Date(row.since).toLocaleString() : '';
  return (
    <section className="space-y-1 py-4" data-account-card={agent}>
      <div className="flex items-start gap-2.5">
        <UserRound className="mt-0.5 size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">{t('mzAccount.title')}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {row.email ? <span className="font-medium text-foreground">{row.email}</span> : null}
            {row.email ? ' · ' : ''}
            {row.primary ? t('mzAccount.main') : t('mzAccount.backup', { name: row.account })}
            {when ? ` · ${t('mzAccount.since', { when })}` : ''}
          </p>
        </div>
      </div>
    </section>
  );
}
