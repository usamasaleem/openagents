'use client';

/** In a routine's details: cancel the run in progress, and why recent runs didn't start. */
import { useCallback, useEffect, useState } from 'react';
import { CircleSlash, Square } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useFormatters, useT } from '@/lib/i18n';
import type { SlotProps } from '../registry';
import { cancelRun, recentSkips, routineActivity, runInProgress, type ActivityItem } from './api';

const REASONS = new Set(['stopped', 'paused', 'quiet_hours', 'budget', 'device_offline', 'agent_offline', 'no_device', 'mismatch', 'credentials', 'target_not_allowed', 'cancelled']);

export function RoutinePanel({ routineId }: SlotProps['routine-details']) {
  const t = useT();
  const { formatDateTime } = useFormatters();
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => routineActivity(routineId).then((d) => setActivity(d.activity)).catch(() => {}), [routineId]);
  useEffect(() => {
    setActivity([]);
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [load]);

  const running = runInProgress(activity);
  const skips = recentSkips(activity);
  if (!running && !skips.length) return null;

  const cancel = async () => {
    setBusy(true);
    try {
      await cancelRun(routineId);
      toast.success(t('employees.cancelled'));
      await load();
    } catch {
      toast.error(t('employees.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-5 space-y-2" data-employee-routine={routineId}>
      {running && (
        <Button size="sm" variant="outline" className="w-full" disabled={busy} onClick={() => void cancel()}>
          <Square />{t('employees.cancelRun')}
        </Button>
      )}
      {skips.length > 0 && (
        <ul className="space-y-1.5 rounded-lg border bg-muted/30 p-2.5">
          {skips.map((s) => (
            <li key={s.id} className="flex items-start gap-2 text-xs">
              <CircleSlash className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{t('employees.skipped')} · {REASONS.has(s.status) ? t(`employees.reason.${s.status}` as Parameters<typeof t>[0]) : s.status}</span>
                <span className="block text-[11px] text-muted-foreground">{formatDateTime(s.started_at)}{s.summary ? ` · ${s.summary}` : ''}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
