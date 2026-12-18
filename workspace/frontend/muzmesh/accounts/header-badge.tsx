'use client';

/** Chat header chip: the account email the agent is answering on right now. */
import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { WithTooltip } from '@/components/ui/with-tooltip';
import { useT } from '@/lib/i18n';
import { listAccounts, type AgentAccount } from './api';

export function AccountBadge({ agent }: { agent: string }) {
  const t = useT();
  const [row, setRow] = useState<AgentAccount | null>(null);
  useEffect(() => {
    let live = true;
    setRow(null);
    const load = () => listAccounts().then((d) => { if (live) setRow(d.accounts?.[agent] ?? null); }).catch(() => {});
    load();
    const timer = setInterval(load, 20_000);
    return () => { live = false; clearInterval(timer); };
  }, [agent]);
  const name = row?.email || row?.account;
  if (!name) return null;
  const tip = row.primary ? t('mzAccount.main') : t('mzAccount.backup', { name: row.account });
  return (
    <WithTooltip label={`${t('mzAccount.title')}: ${name} (${tip})`}>
      <Badge variant={row.primary ? 'secondary' : 'outline'} className="hidden max-w-56 sm:inline-flex" data-account-badge={agent}>
        <UserRound />
        <span className="truncate">{name}</span>
      </Badge>
    </WithTooltip>
  );
}
