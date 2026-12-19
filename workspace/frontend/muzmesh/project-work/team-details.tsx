'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useT } from '@/lib/i18n';
import { teamRequest, type Overview, type Project } from '../team/api';
import type { TeamAction } from './data';
import c from './projects.module.css';

/**
 * A project's tasks and recent activity. These were the Team board's
 * (alignment step 6 merged it into Projects); the data and server checks
 * are unchanged: assignees submit, the owner approves.
 */
type Write = (p: Project, args: TeamAction) => Promise<string | undefined>;

export function ProjectTasks({ project: p, data, write, busy }: { project: Project; data: Overview; write: Write; busy: boolean }) {
  const t = useT();
  const owner = p.role === 'owner';
  const edit = p.role !== 'viewer';
  const people = Object.entries(p.roles).filter(([, r]) => r !== 'viewer').map(([email]) => email);
  return (
    <section className={c.box} aria-label={t('team.task')}>
      <h2 className={c.boxTitle}>{t('team.task')}</h2>
      {!p.tasks.length && <p className={c.chatsNone}>{t('projectTeam.noTasks')}</p>}
      {p.tasks.map((task, i) => (
        <div key={i} className={c.formTop}>
          <div className={c.who}><strong>{task.title}</strong><p>{task.assignee} · {t(`team.${task.stage}`)}</p></div>
          {edit && ((task.stage === 'todo' && task.assignee === data.email) || (task.stage === 'review' && owner)) && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void write(p, { action: 'advance', value: String(i) })}>
              {t(task.stage === 'todo' ? 'team.submit' : 'team.approve')}
            </Button>
          )}
        </div>
      ))}
      {edit && (
        <form className={c.fields} onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget; const f = new FormData(form);
          if (await write(p, { action: 'task', value: String(f.get('task')), email: String(f.get('email')) })) form.reset();
        }}>
          <Input required name="task" maxLength={250} placeholder={t('projectTeam.newTask')} aria-label={t('projectTeam.newTask')} />
          <select name="email" aria-label={t('team.assign')}>{people.map((email) => <option key={email}>{email}</option>)}</select>
          <Button variant="outline" disabled={busy}>{t('team.assign')}</Button>
        </form>
      )}
    </section>
  );
}

export function ProjectActivity({ project: p }: { project: Project }) {
  const t = useT();
  if (!p.activity.length) return null;
  return (
    <section className={c.box} aria-label={t('team.activity')}>
      <h2 className={c.boxTitle}>{t('team.activity')}</h2>
      {p.activity.slice(0, 12).map((a, i) => <p key={i} className={c.chatsNone}>{a.actor} · {a.action === 'task' ? t('projectTeam.taskAdded') : t(`team.${a.action}`)} · {new Date(a.at).toLocaleString()}</p>)}
    </section>
  );
}

interface Candidate { id: string; name: string; title: string; last: number | null }

/** Share up to 50 of your older private threads with the whole workspace, after a review step. */
export function ShareOlderThreads({ reload }: { reload: () => Promise<void> }) {
  const t = useT();
  const [items, setItems] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [step, setStep] = useState<'closed' | 'pick' | 'review' | 'busy' | 'shared' | 'error'>('closed');
  const choices = items.filter((item) => selected.includes(item.id));
  async function start() {
    setSelected([]); setStep('busy');
    try { setItems(await teamRequest<Candidate[]>('/sharing')); setStep('pick'); } catch { setStep('error'); }
  }
  async function confirm() {
    setStep('busy');
    try {
      await teamRequest('/sharing', 'POST', { audience: 'workspace', confirm: true, threads: choices });
      setItems([]); setSelected([]); setStep('shared');
      await reload();
    } catch { setStep('error'); }
  }
  if (step !== 'review' && step !== 'pick') return (
    <div className={c.formTop}>
      <Button variant="ghost" size="sm" disabled={step === 'busy'} onClick={start}>{t('team.bulk')}</Button>
      {step === 'shared' && <p role="status">{t('team.shared')}</p>}
      {step === 'error' && <p role="alert">{t('team.error')}</p>}
    </div>
  );
  const review = step === 'review';
  return (
    <section className={c.box}>
      <h2 className={c.boxTitle}>{t('team.bulk')}</h2>
      <p>{t(review ? 'team.warning' : items.length ? 'team.eligible' : 'team.none')}</p>
      {(review ? choices : items).map((item) => (
        <label key={item.id} className={c.check}>
          {!review && <input type="checkbox" checked={selected.includes(item.id)}
            disabled={selected.length >= 50 && !selected.includes(item.id)}
            onChange={(e) => setSelected(e.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))} />}
          <span>{item.title} <small>{item.name}</small></span>
        </label>
      ))}
      <div className={c.formTop}>
        <Button variant="outline" onClick={() => { setItems([]); setSelected([]); setStep('closed'); }}>{t('team.cancel')}</Button>
        {review
          ? <Button variant="destructive" onClick={confirm}>{t('team.confirm')} ({choices.length})</Button>
          : <Button variant="outline" disabled={!choices.length} onClick={() => setStep('review')}>{t('team.reviewSharing')}</Button>}
      </div>
    </section>
  );
}
