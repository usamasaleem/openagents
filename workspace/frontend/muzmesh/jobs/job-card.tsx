'use client';

/** "Job" section in an agent's settings: pick a ready job description for it. */
import { useEffect, useState } from 'react';
import { IdCard } from 'lucide-react';
import { toast } from 'sonner';
import { useT } from '@/lib/i18n';
import type { SlotProps } from '../registry';
import { byDepartment, listJobs, setJob, type Jobs } from './api';

export function JobCard({ agent }: SlotProps['agent-settings']) {
  const t = useT();
  const [data, setData] = useState<Jobs | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setData(null);
    listJobs().then((d) => { if (live) setData(d); }).catch(() => {});
    return () => { live = false; };
  }, [agent]);

  if (!data?.enabled) return null;
  const chosen = data.jobs.find((j) => j.id === data.assigned[agent]);

  const choose = async (id: string) => {
    setBusy(true);
    try {
      await setJob(agent, id || null);
      setData(await listJobs());
      toast.success(t('mzJobs.saved'));
    } catch {
      toast.error(t('mzJobs.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 py-4" data-job-card={agent}>
      <div className="flex items-start gap-2.5">
        <IdCard className="mt-0.5 size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">{t('mzJobs.title')}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('mzJobs.hint')}</p>
        </div>
      </div>
      <select
        className="h-8 w-full rounded-md border bg-background px-2 text-xs"
        aria-label={t('mzJobs.title')}
        value={chosen?.id ?? ''}
        disabled={busy}
        onChange={(e) => void choose(e.target.value)}
      >
        <option value="">{t('mzJobs.none')}</option>
        {byDepartment(data.jobs).map(([department, jobs]) => (
          <optgroup key={department} label={department.charAt(0).toUpperCase() + department.slice(1)}>
            {jobs.map((job) => <option key={job.id} value={job.id}>{job.name}</option>)}
          </optgroup>
        ))}
      </select>
      {chosen && (
        <div className="space-y-2 text-xs">
          <p>{chosen.summary}</p>
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground/70">{t('mzJobs.never')}</span> {chosen.never.join(' · ')}
          </p>
          {chosen.firstTask && (
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground/70">{t('mzJobs.tryThis')}</span>{' '}
              <span className="select-all">{chosen.firstTask}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
