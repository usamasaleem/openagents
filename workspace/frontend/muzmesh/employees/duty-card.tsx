'use client';

/** "AI employee" section in an agent's settings: responsibilities and limits for its routines. */
import { useEffect, useState } from 'react';
import { BriefcaseBusiness } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useT } from '@/lib/i18n';
import type { SlotProps } from '../registry';
import { blankDuty, listDuties, removeDuty, saveDuty, type Duty, type DutyInput } from './api';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const pad = (h: number) => `${String(h).padStart(2, '0')}:00`;
const selectClass = 'h-8 rounded-md border bg-background px-2 text-xs';

export function DutyCard({ agent }: SlotProps['agent-settings']) {
  const t = useT();
  const [duty, setDuty] = useState<Duty | null>(null);
  const [form, setForm] = useState<DutyInput | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setLoaded(false);
    listDuties().then(({ duties }) => {
      if (!live) return;
      const d = duties.find((x) => x.agent === agent) ?? null;
      setDuty(d);
      setForm(d ? { ...d } : null);
    }).catch(() => {}).finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [agent]);

  if (!loaded) return null;
  const set = (patch: Partial<DutyInput>) => setForm((f) => (f ? { ...f, ...patch } : f));

  const save = async () => {
    if (!form) return;
    setBusy(true);
    try {
      const d = await saveDuty(agent, { ...form, escalateTo: form.escalateTo?.trim() || null });
      setDuty({ ...d, runsToday: duty?.runsToday ?? 0 });
      toast.success(t('employees.saved'));
    } catch {
      toast.error(t('employees.saveFailed'));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await removeDuty(agent);
      setDuty(null);
      setForm(null);
    } catch {
      toast.error(t('employees.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 py-4" data-employee-card={agent}>
      <div className="flex items-start gap-2.5">
        <BriefcaseBusiness className="mt-0.5 size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">{t('employees.title')}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('employees.hint')}</p>
        </div>
        {!form && <Button size="xs" variant="outline" onClick={() => setForm(blankDuty())}>{t('employees.enable')}</Button>}
      </div>
      {form && (
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium">{t('employees.responsibilities')}</span>
            <Textarea rows={3} value={form.responsibilities} maxLength={4000}
              placeholder={t('employees.responsibilitiesPlaceholder')} onChange={(e) => set({ responsibilities: e.target.value })} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('employees.dailyLimit')}</span>
              <Input type="number" min={0} max={1000} className="h-8 text-xs" placeholder={t('employees.noLimit')}
                value={form.dailyRunLimit ?? ''} onChange={(e) => set({ dailyRunLimit: e.target.value === '' ? null : Math.max(0, Math.min(1000, Number(e.target.value))) })} />
              {duty?.runsToday != null && <span className="block text-[11px] text-muted-foreground">{t('employees.runsToday', { count: duty.runsToday })}</span>}
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('employees.timezone')}</span>
              <Input className="h-8 text-xs" value={form.timezone} maxLength={64} onChange={(e) => set({ timezone: e.target.value })} />
            </label>
          </div>
          <div className="space-y-1">
            <span className="text-xs font-medium">{t('employees.quietHours')}</span>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{t('employees.quietFrom')}</span>
              <select aria-label={t('employees.quietFrom')} className={selectClass} value={form.quietStart ?? ''}
                onChange={(e) => e.target.value === '' ? set({ quietStart: null, quietEnd: null }) : set({ quietStart: Number(e.target.value), quietEnd: form.quietEnd ?? 7 })}>
                <option value="">{t('employees.off')}</option>
                {HOURS.map((h) => <option key={h} value={h}>{pad(h)}</option>)}
              </select>
              <span>{t('employees.quietTo')}</span>
              <select aria-label={t('employees.quietTo')} className={selectClass} value={form.quietEnd ?? ''} disabled={form.quietStart == null}
                onChange={(e) => set({ quietEnd: Number(e.target.value) })}>
                {form.quietStart == null && <option value="">—</option>}
                {HOURS.map((h) => <option key={h} value={h}>{pad(h)}</option>)}
              </select>
            </div>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium">{t('employees.escalateTo')}</span>
            <Input type="email" className="h-8 text-xs" placeholder={t('employees.escalatePlaceholder')}
              value={form.escalateTo ?? ''} onChange={(e) => set({ escalateTo: e.target.value })} />
          </label>
          <label className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium">{t('employees.paused')}</span>
            <Switch checked={form.paused} onCheckedChange={(v) => set({ paused: v })} />
          </label>
          <p className="rounded-md bg-muted/60 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">{t('employees.approvals')}</p>
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" disabled={busy} onClick={() => void save()}>{t('employees.save')}</Button>
            {duty
              ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>{t('employees.remove')}</Button>
              : <Button size="sm" variant="ghost" disabled={busy} onClick={() => setForm(null)}>{t('common.cancel')}</Button>}
          </div>
        </div>
      )}
    </section>
  );
}
