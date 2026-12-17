'use client';

import { useCallback, useEffect, useState } from 'react';
import { FolderKanban } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { useT } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { MuzmeshExtension } from '../registry';
import { teamRequest, type Overview, type Project } from './api';

export const teamExtension: MuzmeshExtension = {
  id: 'team',
  views: [{ id: 'team', label: { 'en-US': 'Team projects', 'zh-CN': '团队项目' }, icon: FolderKanban, component: TeamView }],
};

function TeamView() {
  const { workspace, currentUser } = useWorkspace();
  const { viewMode } = useLayout();
  return viewMode === 'ext:team' ? <Projects key={JSON.stringify([workspace?.workspaceId, currentUser.id])} /> : null;
}

export function Projects() {
  const t = useT();
  const [data, setData] = useState<Overview>();
  const [id, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setError(false);
    try { setData(await teamRequest<Overview>()); }
    catch { setData(undefined); setError(true); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const p = data?.projects.find(x => x.id === id) ?? data?.projects[0];
  async function save(action: string, value: string, email = '') {
    setBusy(true);
    try {
      if (action === 'create') {
        const result = await teamRequest<{id: string}>('', 'POST', { name: value });
        select(result.id);
      } else if (p) {
        await teamRequest('/' + p.id, 'PATCH', { revision: p.revision, action, value, email });
      }
      await load();
    } catch { setError(true); setBusy(false); }
  }
  return <div className="h-full overflow-y-auto">
    <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">{t('team.title')}</h1>
        <Button variant="outline" disabled={busy} onClick={load}>{t('team.refresh')}</Button>
      </header>
      {error && <p role="alert" className="text-destructive">{t('team.error')}</p>}
      {data && <fieldset disabled={busy} className="min-w-0 space-y-5 text-sm">
        {data.editable && <form className="flex gap-2" onSubmit={e => {
          e.preventDefault();
          void save('create', String(new FormData(e.currentTarget).get('name')));
          e.currentTarget.reset();
        }}>
          <Input name="name" placeholder={t('team.name')} required maxLength={100} />
          <Button>{t('team.create')}</Button>
        </form>}
        {data.editable && <Sharing reload={load}/>}
        {!p ? <p>{t('team.empty')}</p> : <>
          <nav className="flex flex-wrap gap-2">{data.projects.map(x =>
            <Button key={x.id} className="max-w-full" variant={x.id === p.id ? 'default' : 'outline'}
              onClick={() => select(x.id)}><span className="truncate">{x.name}</span></Button>)}</nav>
          <Detail key={p.id + ':' + p.revision} p={p} data={data} save={save}/>
        </>}
      </fieldset>}
    </div>
  </div>;
}

const row = 'flex flex-wrap items-center gap-2 [&>input]:w-auto [&>input]:flex-1 [&>select]:max-w-full [&>select]:rounded-md [&>select]:border [&>select]:bg-background [&>select]:p-2';
const card = 'space-y-3 rounded-xl border p-4 break-words [&>h2]:font-semibold';
function Detail({ p, data, save }: { p: Project; data: Overview; save: (action: string, value: string, email?: string) => void }) {
  const t = useT();
  const { setCurrentSessionId } = useWorkspace();
  const { openView, isMobile, openMobileDetail, setSelectedAgentName } = useLayout();
  const owner = p.role === 'owner';
  const edit = p.role !== 'viewer';
  const people = Object.entries(p.roles);
  return <>
    <section className={card}>
      <h2>{t('team.notes')}</h2>
      {edit ? <form onSubmit={e => {
        e.preventDefault();
        save('notes', String(new FormData(e.currentTarget).get('notes')));
      }}>
        <textarea name="notes" aria-label={t('team.notes')} className="mb-2 min-h-28 w-full rounded-md border bg-background p-3" defaultValue={p.notes} maxLength={20000}/>
        <Button size="sm">{t('team.save')}</Button>
      </form> : <p className="whitespace-pre-wrap">{p.notes}</p>}
    </section>
    <section className={card}>
      <h2>{t('team.task')}</h2>
      {p.tasks.map((task, i) => <div key={i} className={row}>
        <div className="min-w-0 flex-1"><p>{task.title}</p><small>{task.assignee} · {t(`team.${task.stage}`)}</small></div>
        {edit && ((task.stage === 'todo' && task.assignee === data.email) || (task.stage === 'review' && owner)) &&
          <Button variant="outline" size="sm" onClick={() => save('advance', String(i))}>{t(task.stage === 'todo' ? 'team.submit' : 'team.approve')}</Button>}
      </div>)}
      {edit && <form className={row} onSubmit={e => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save('task', String(f.get('task')), String(f.get('email')));
      }}>
        <Input required name="task" maxLength={250} placeholder={t('team.task')}/>
        <select name="email" aria-label={t('team.assign')}>{people.filter(([,r]) => r !== 'viewer').map(([email]) => <option key={email}>{email}</option>)}</select>
        <Button>{t('team.assign')}</Button>
      </form>}
    </section>
    <section className={card}>
      <h2>{t('team.threads')}</h2>
      <p className="text-muted-foreground">{t('team.scope')}</p>
      {p.threads.map(key => <div className={row} key={key}>
        <button className="text-left underline" onClick={() => {
          setSelectedAgentName(null);
          setCurrentSessionId(data.channels[key].name);
          openView('threads');
          if (isMobile) openMobileDetail();
        }}>{data.channels[key].title}</button>
        {owner && <Button size="sm" variant="ghost" onClick={() => save('unlink', key)}>{t('team.unlink')}</Button>}
      </div>)}
      {owner && <form className={row} onSubmit={e => {
        e.preventDefault();
        save('link', String(new FormData(e.currentTarget).get('id')));
      }}>
        <select required name="id" aria-label={t('team.threads')} defaultValue=""><option value="">{t('team.threads')}</option>
          {Object.entries(data.channels).filter(([key]) => !p.threads.includes(key)).map(([key,c]) => <option key={key} value={key}>{c.title}</option>)}
        </select><Button>{t('team.link')}</Button>
      </form>}
    </section>
    <section className={card}>
      <h2>{t('team.access')}</h2>
      {people.map(([email,r]) => <div key={email} className={row}>{email} · {t(`team.${r}`)}
        {owner && r !== 'owner' && <Button size="sm" variant="ghost" onClick={() => save('access','remove',email)}>{t('team.remove')}</Button>}
      </div>)}
      {owner && <form className={row} onSubmit={e => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save('access', String(f.get('role')), String(f.get('email')));
      }}>
        <Input name="email" type="email" required placeholder={t('team.email')}/>
        <select name="role" aria-label={t('team.access')}><option value="viewer">{t('team.viewer')}</option><option value="member">{t('team.member')}</option></select>
        <Button>{t('team.save')}</Button>
      </form>}
    </section>
    <section className={card}><h2>{t('team.activity')}</h2>
      {p.activity.map((a,i) => <p key={i}>{a.actor} · {t(`team.${a.action}`)} · {new Date(a.at).toLocaleString()}</p>)}
    </section>
  </>;
}

interface Candidate { id: string; name: string; title: string; last: number | null }
export function Sharing({ reload }: { reload: () => Promise<void> }) {
  const t = useT();
  const [items, setItems] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [step, setStep] = useState<'closed' | 'pick' | 'review' | 'busy' | 'shared' | 'error'>('closed');
  const choices = items.filter(item => selected.includes(item.id));
  async function start() {
    setSelected([]);
    setStep('busy');
    try {
      setItems(await teamRequest<Candidate[]>('/sharing'));
      setStep('pick');
    } catch { setStep('error'); }
  }
  async function confirm() {
    setStep('busy');
    try {
      await teamRequest('/sharing', 'POST', { audience: 'workspace', confirm: true, threads: choices });
      setItems([]);
      setSelected([]);
      setStep('shared');
      await reload();
    } catch { setStep('error'); }
  }
  if (step !== 'review' && step !== 'pick') return <div className={row}>
    <Button variant="outline" disabled={step === 'busy'} onClick={start}>{t('team.bulk')}</Button>
    {step === 'shared' && <p role="status">{t('team.shared')}</p>}
    {step === 'error' && <p role="alert">{t('team.error')}</p>}
  </div>;
  const review = step === 'review';
  return <section className={card}>
    <h2>{t('team.bulk')}</h2>
    <p>{t(review ? 'team.warning' : items.length ? 'team.eligible' : 'team.none')}</p>
    {(review ? choices : items).map(item => <label key={item.id} className="flex items-center gap-2">
      {!review && <input type="checkbox" checked={selected.includes(item.id)}
        disabled={selected.length >= 50 && !selected.includes(item.id)}
        onChange={e => setSelected(e.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))}/>}
      <span className="min-w-0">{item.title} <small className="text-muted-foreground">{item.name}</small></span>
    </label>)}
    <div className={row}>
      <Button variant="outline" onClick={() => { setItems([]); setSelected([]); setStep('closed'); }}>{t('team.cancel')}</Button>
      {review ? <Button variant="destructive" onClick={confirm}>{t('team.confirm')} ({choices.length})</Button>
        : <Button disabled={!choices.length} onClick={() => setStep('review')}>{t('team.reviewSharing')}</Button>}
    </div>
  </section>;
}
