'use client';

/** The workspace-wide stop switch, on the Routines page. Anyone can stop; admins resume. */
import { useEffect, useState } from 'react';
import { OctagonX } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/dialogs-provider';
import { useT } from '@/lib/i18n';
import { getStop, setStop } from './api';

export function StopSwitch() {
  const t = useT();
  const confirm = useConfirm();
  const [state, setState] = useState<{ stopped: boolean; by: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { getStop().then(setState).catch(() => {}); }, []);
  if (!state) return null;

  const toggle = async () => {
    if (!state.stopped && !(await confirm({ title: t('employees.stopAll'), description: t('employees.stopConfirm'), confirmText: t('employees.stopAll'), destructive: true }))) return;
    setBusy(true);
    try {
      const next = await setStop(!state.stopped);
      setState({ stopped: next.stopped, by: null });
      if (next.stopped) getStop().then(setState).catch(() => {});
    } catch {
      toast.error(t(state.stopped ? 'employees.resumeFailed' : 'employees.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  if (state.stopped) {
    return (
      <div role="status" data-employee-stop="on" title={t('employees.stoppedBy', { name: (state.by || '').split('@')[0] || '—' })}
        className="flex items-center gap-2 rounded-full border border-destructive/30 bg-destructive/5 py-1 pl-3 pr-1 text-xs">
        <OctagonX className="size-3.5 text-destructive" />
        <span className="font-medium">{t('employees.stopped')}</span>
        <Button size="xs" variant="outline" className="rounded-full" disabled={busy} onClick={() => void toggle()}>{t('employees.resume')}</Button>
      </div>
    );
  }
  return (
    <Button size="sm" variant="outline" disabled={busy} data-employee-stop="off" onClick={() => void toggle()}>
      <OctagonX />{t('employees.stopAll')}
    </Button>
  );
}
