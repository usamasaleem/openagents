'use client';

import { Badge } from '@/components/ui/badge';
import { WithTooltip } from '@/components/ui/with-tooltip';
import { useT } from '@/lib/i18n';
import type { AgentHeadroom, BestPick } from './best-available';

function roomText(t: ReturnType<typeof useT>, room: AgentHeadroom | null | undefined): string | null {
  if (!room || room.basis !== 'provider' || room.headroom == null) return null;
  return t(room.limitedBy === 'seven_day' ? 'bestAvailable.leftWeekly' : 'bestAvailable.leftFiveHour', {
    percent: Math.round(room.headroom),
  });
}

/** Room left on the agent's subscription, plus the "Best" mark for the runtime's top pick. */
export function AgentRoomBadge({ agentName, room, best }: { agentName: string; room?: AgentHeadroom | null; best?: BestPick }) {
  const t = useT();
  const left = roomText(t, room);
  if (!best && !left) return null;
  const account = room?.label || room?.accountEmail;
  const tip = best
    ? [
        t('bestAvailable.why', { runtime: best.runtime.charAt(0).toUpperCase() + best.runtime.slice(1) }),
        left ? t('bestAvailable.reported') : t('bestAvailable.noReading'),
        account ? t('bestAvailable.account', { account }) : null,
        t('bestAvailable.sendsTo', { name: agentName }),
      ].filter(Boolean).join(' ')
    : [t('bestAvailable.reported'), account ? t('bestAvailable.account', { account }) : null].filter(Boolean).join(' ');
  return (
    <WithTooltip label={tip} side="top">
      <span className="inline-flex items-center gap-1">
        {best && <Badge variant="success">{t('bestAvailable.best')}</Badge>}
        {left && <span className="text-xs text-muted-foreground tabular-nums">{left}</span>}
      </span>
    </WithTooltip>
  );
}
