'use client';

/** Settings > Operations (admins): activity per day, error reports, message retention. */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { SettingsCard } from '@/components/settings/settings-card';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/dialogs-provider';
import { useT } from '@/lib/i18n';
import { getMetrics, getRetention, listErrors, setRetention, type DayMetrics, type ErrorItem, type Metrics, type Retention } from './api';

const SERIES = [
  { key: 'people', color: 'var(--chart-1)' },
  { key: 'agents', color: 'var(--chart-2)' },
  { key: 'runs', color: 'var(--chart-3)' },
] as const;

/** Every day in the window, oldest first, zero-filled, so one busy day doesn't fill the chart. */
export function fillDays(m: Metrics, today = new Date()): DayMetrics[] {
  const byDay = new Map(m.series.map((d) => [d.day, d]));
  return Array.from({ length: m.days }, (_, i) => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (m.days - 1 - i)));
    const day = d.toISOString().slice(0, 10);
    return byDay.get(day) ?? { day, people: 0, agents: 0, runs: 0, skips: 0 };
  });
}

function ActivityChart({ m }: { m: Metrics }) {
  const t = useT();
  const days = fillDays(m);
  const max = Math.max(1, ...days.map((d) => d.people + d.agents + d.runs));
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="size-2 rounded-sm" style={{ background: s.color }} />
            {t(`ops.${s.key}`)} <span className="font-medium text-foreground tabular-nums">{m.totals[s.key]}</span>
          </span>
        ))}
        <span>{t('ops.skips')} <span className="font-medium text-foreground tabular-nums">{m.totals.skips}</span></span>
        <span>{t('ops.errors')} <span className="font-medium text-foreground tabular-nums">{m.totals.errors}</span></span>
      </div>
      {m.series.length === 0 ? <p className="text-sm text-muted-foreground">{t('ops.noActivity')}</p> : (
        <div className="flex h-32 items-end gap-1.5 border-b" role="img" aria-label={t('ops.activity')}>
          {days.map((d) => (
            <div key={d.day} className="flex h-full flex-1 flex-col justify-end gap-[2px]"
              title={`${d.day}: ${SERIES.map((s) => `${t(`ops.${s.key}`)} ${d[s.key]}`).join(', ')}`}>
              {SERIES.map((s) => d[s.key] > 0 && (
                <div key={s.key} className="w-full rounded-[3px]" style={{ height: `${(d[s.key] / max) * 100}%`, background: s.color }} />
              ))}
            </div>
          ))}
        </div>
      )}
      {m.series.length > 0 && (
        <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
          <span>{days[0].day}</span><span>{days[days.length - 1].day}</span>
        </div>
      )}
    </div>
  );
}

function ErrorList({ errors }: { errors: ErrorItem[] }) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  if (errors.length === 0) return <p className="text-sm text-muted-foreground">{t('ops.noErrors')}</p>;
  return (
    <ul className="divide-y rounded-md border text-sm">
      {errors.map((e) => (
        <li key={e.id} className="px-3 py-2">
          <button type="button" className="flex w-full items-start gap-2 text-left" onClick={() => setOpen(open === e.id ? null : e.id)}>
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px]">{t(e.source === 'server' ? 'ops.server' : 'ops.browser')}</span>
            <span className="min-w-0 flex-1 truncate"><b>{e.kind}</b> {e.message}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">×{e.count}</span>
          </button>
          {open === e.id && (
            <div className="mt-2 space-y-1 text-xs text-muted-foreground">
              <div>{e.path} · {t('ops.lastSeen')} {e.lastAt ? new Date(e.lastAt).toLocaleString() : '-'} · {t('ops.requestId')} <code>{e.requestId}</code></div>
              {e.stack && <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-muted p-2">{e.stack}</pre>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

const CHOICES = [null, 30, 90, 180, 365] as const;

function RetentionCard() {
  const t = useT();
  const confirm = useConfirm();
  const [r, setR] = useState<Retention | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { getRetention().then((x) => { setR(x); setChoice(x.messageDays); }).catch(() => {}); }, []);
  useEffect(() => {
    if (!choice) { setPreview(null); return; }
    getRetention(choice).then((x) => setPreview(x.previewDelete ?? null)).catch(() => {});
  }, [choice]);
  if (!r) return null;

  const save = async () => {
    if (choice && !(await confirm({ title: t('ops.retentionConfirmTitle'), description: t('ops.retentionConfirm', { days: choice, count: preview ?? 0 }), confirmText: t('ops.save'), destructive: true }))) return;
    setBusy(true);
    try { const x = await setRetention(choice); setR(x); toast.success(t('ops.saved')); }
    catch { toast.error(t('ops.saveFailed')); }
    finally { setBusy(false); }
  };

  return (
    <SettingsCard title={t('ops.retention')} description={t('ops.retentionHint')}
      footerHint={r.lastRunAt ? t('ops.lastSweep', { when: new Date(r.lastRunAt).toLocaleString(), count: r.lastDeleted ?? 0 }) : undefined}
      footer={<Button size="sm" disabled={busy || choice === r.messageDays} onClick={save}>{t('ops.save')}</Button>}>
      <div className="flex flex-wrap gap-2">
        {CHOICES.map((c) => (
          <Button key={String(c)} size="sm" variant={choice === c ? 'default' : 'outline'} onClick={() => setChoice(c)}>
            {c ? t('ops.days', { days: c }) : t('ops.forever')}
          </Button>
        ))}
      </div>
      {choice != null && preview != null && <p className="mt-3 text-sm text-muted-foreground">{t('ops.wouldDelete', { count: preview, days: choice })}</p>}
    </SettingsCard>
  );
}

export function OpsSettings() {
  const t = useT();
  const [m, setM] = useState<Metrics | null>(null);
  const [errors, setErrors] = useState<ErrorItem[] | null>(null);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    getMetrics(14).then(setM).catch(() => setDenied(true));
    listErrors().then((x) => setErrors(x.errors)).catch(() => {});
  }, []);
  if (denied) return <SettingsCard title={t('ops.title')} description={t('ops.adminsOnly')} />;
  return (
    <div className="space-y-6">
      <SettingsCard title={t('ops.activity')} description={t('ops.activityHint')}>{m ? <ActivityChart m={m} /> : null}</SettingsCard>
      <SettingsCard title={t('ops.errorReports')} description={t('ops.errorsHint')}>{errors ? <ErrorList errors={errors} /> : null}</SettingsCard>
      <RetentionCard />
    </div>
  );
}
