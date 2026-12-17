'use client';

import { useCallback, useEffect, useState } from 'react';
import { Briefcase } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { workspaceApi } from '@/lib/api';
import { useT, type MessageKey } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { MuzmeshExtension } from '../registry';
import { bizRequest, needsApproval, type BizOverview, type BizRecord, type BizReport, type Module } from './api';

export const businessExtension: MuzmeshExtension = {
  id: 'business',
  views: [{ id: 'business', label: { 'en-US': 'Business', 'zh-CN': '业务' }, icon: Briefcase, component: BusinessView }],
};

const MODULES: Module[] = ['sales', 'design', 'marketing'];
/** Stage and action names come from the server, so their keys are built at runtime. */
const k = (key: string) => key as MessageKey;
type Tab = Module | 'management';
const card = 'space-y-3 rounded-xl border p-4 break-words [&>h2]:font-semibold';
const row = 'flex flex-wrap items-center gap-2 [&>input]:w-auto [&>input]:flex-1 [&>select]:max-w-full [&>select]:rounded-md [&>select]:border [&>select]:bg-background [&>select]:p-2';
const field = 'w-full rounded-md border bg-background p-2';

function BusinessView() {
  const { workspace, currentUser } = useWorkspace();
  const { viewMode } = useLayout();
  return viewMode === 'ext:business' ? <Business key={JSON.stringify([workspace?.workspaceId, currentUser.id])} /> : null;
}

export function Business() {
  const t = useT();
  const [data, setData] = useState<BizOverview>();
  const [tab, setTab] = useState<Tab>('sales');
  const [projectId, setProjectId] = useState('');
  const [openId, setOpenId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setError(false);
    try { setData(await bizRequest<BizOverview>()); }
    catch { setData(undefined); setError(true); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const project = data?.projects.find(p => p.id === projectId) ?? data?.projects[0];
  async function run(call: () => Promise<unknown>) {
    setBusy(true);
    setError(false);
    try { await call(); await load(); }
    catch { setError(true); setBusy(false); }
  }
  const records = (data?.records ?? []).filter(r => r.project === project?.id && r.module === tab);
  const open = data?.records.find(r => r.id === openId && r.project === project?.id && r.module === tab);
  return <div className="h-full overflow-y-auto">
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('business.title')}</h1>
        <div className={row}>
          {data && data.projects.length > 0 && <select aria-label={t('business.project')} value={project?.id}
            onChange={e => { setProjectId(e.target.value); setOpenId(''); }}>
            {data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>}
          <Button variant="outline" disabled={busy} onClick={load}>{t('business.refresh')}</Button>
        </div>
      </header>
      <p className="text-sm text-muted-foreground">{t('business.scope')}</p>
      {error && <p role="alert" className="text-destructive">{t('business.error')}</p>}
      <nav className="flex flex-wrap gap-2">{[...MODULES, 'management' as const].map(m =>
        <Button key={m} variant={m === tab ? 'default' : 'outline'} onClick={() => { setTab(m); setOpenId(''); }}>
          {t(`business.${m}`)}</Button>)}</nav>
      {tab === 'management' ? <Management /> : data && (!project ? <p>{t('business.noProject')}</p> :
        <fieldset disabled={busy} className="min-w-0 space-y-5 text-sm">
          {project.role !== 'viewer' && <form className={row} onSubmit={e => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const form = e.currentTarget;
            void run(async () => {
              const made = await bizRequest<{ id: string }>('', 'POST', {
                project: project.id, module: tab, title: String(f.get('title')),
                assignee: String(f.get('assignee') || '') || null, due: String(f.get('due') || '') || null,
              });
              form.reset();
              setOpenId(made.id);
            });
          }}>
            <Input name="title" required maxLength={200} placeholder={t(`business.new.${tab}`)} />
            <select name="assignee" aria-label={t('business.assignee')} defaultValue="">
              <option value="">{t('business.unassigned')}</option>
              {project.people.map(p => <option key={p}>{p}</option>)}
            </select>
            <input name="due" type="date" aria-label={t('business.due')} className="rounded-md border bg-background p-2" />
            <Button>{t('business.add')}</Button>
          </form>}
          <Pipeline stages={data.modules[tab]} records={records} closed={data.closed} selected={openId} onOpen={setOpenId} />
          {open && <Detail key={open.id + ':' + open.revision} rec={open} stages={data.modules[tab]}
            owner={project.owner === data.email} people={project.people} run={run} onDeleted={() => setOpenId('')} />}
        </fieldset>)}
    </div>
  </div>;
}

function Pipeline({ stages, records, closed, selected, onOpen }: {
  stages: string[]; records: BizRecord[]; closed: string[]; selected: string; onOpen: (id: string) => void;
}) {
  const t = useT();
  const today = new Date().toISOString().slice(0, 10);
  return <div className="flex gap-3 overflow-x-auto pb-2">
    {stages.map(stage => {
      const items = records.filter(r => r.stage === stage);
      return <section key={stage} aria-label={t(k(`business.stage.${stage}`))} className="w-52 shrink-0 space-y-2 rounded-xl bg-muted/40 p-2">
        <h2 className="flex justify-between px-1 text-xs font-medium uppercase text-muted-foreground">
          <span>{t(k(`business.stage.${stage}`))}</span><span>{items.length}</span></h2>
        {items.map(r => {
          const late = !!r.due && r.due < today && !closed.includes(r.stage);
          return <button key={r.id} onClick={() => onOpen(r.id)}
            className={`w-full rounded-lg border bg-background p-2 text-left ${r.id === selected ? 'ring-2 ring-primary' : ''}`}>
            <p className="font-medium">{r.title}</p>
            <small className="block text-muted-foreground">{r.assignee ?? t('business.unassigned')}</small>
            {r.due && <small className={late ? 'text-destructive' : 'text-muted-foreground'}>
              {late ? t('business.overdue') + ' · ' : ''}{r.due}</small>}
          </button>;
        })}
      </section>;
    })}
  </div>;
}

function Detail({ rec, stages, owner, people, run, onDeleted }: {
  rec: BizRecord; stages: string[]; owner: boolean; people: string[];
  run: (call: () => Promise<unknown>) => Promise<void>; onDeleted: () => void;
}) {
  const t = useT();
  const edit = rec.role !== 'viewer';
  const [deleting, setDeleting] = useState(false);
  const patch = (body: Record<string, unknown>) => run(() => bizRequest('/' + rec.id, 'PATCH', { revision: rec.revision, ...body }));
  const { setCurrentSessionId } = useWorkspace();
  const { openView, isMobile, openMobileDetail, setSelectedAgentName } = useLayout();
  function openThread(name: string) {
    setSelectedAgentName(null);
    setCurrentSessionId(name);
    openView('threads');
    if (isMobile) openMobileDetail();
  }
  return <div className="grid gap-4 lg:grid-cols-2">
    <section className={card}>
      <h2>{rec.title}</h2>
      {edit ? <form className="space-y-2" onSubmit={e => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void patch({ action: 'edit', title: String(f.get('title')), details: String(f.get('details')),
          assignee: String(f.get('assignee') || ''), due: String(f.get('due') || ''),
          links: String(f.get('links')).split('\n') });
      }}>
        <Input name="title" required maxLength={200} defaultValue={rec.title} aria-label={t('business.name')} />
        <textarea name="details" aria-label={t('business.details')} placeholder={t('business.details')}
          className={field + ' min-h-28'} defaultValue={rec.details} maxLength={20000} />
        <textarea name="links" aria-label={t('business.links')} placeholder={t('business.linksHelp')}
          className={field + ' min-h-16'} defaultValue={rec.links.join('\n')} />
        <div className={row}>
          <select name="assignee" aria-label={t('business.assignee')} defaultValue={rec.assignee ?? ''}>
            <option value="">{t('business.unassigned')}</option>
            {people.map(p => <option key={p}>{p}</option>)}
          </select>
          <input name="due" type="date" aria-label={t('business.due')} defaultValue={rec.due ?? ''} className="rounded-md border bg-background p-2" />
          <Button size="sm">{t('business.save')}</Button>
        </div>
      </form> : <>
        <p className="whitespace-pre-wrap">{rec.details}</p>
        {rec.links.map(l => <a key={l} href={l} target="_blank" rel="noreferrer noopener" className="block underline">{l}</a>)}
      </>}
      <div className={row}>
        <span>{t('business.stageLabel')}: <b>{t(k(`business.stage.${rec.stage}`))}</b></span>
        {edit && stages.filter(s => s !== rec.stage && (owner || !needsApproval(stages, rec.stage, s))).map(s =>
          <Button key={s} size="sm" variant="outline" onClick={() => patch({ action: 'stage', value: s })}>
            {needsApproval(stages, rec.stage, s) ? t('business.approveTo', { stage: t(k(`business.stage.${s}`)) }) : t(k(`business.stage.${s}`))}
          </Button>)}
      </div>
      {edit && !owner && rec.stage === 'review' && <p className="text-muted-foreground">{t('business.awaitingOwner')}</p>}
      {owner && (deleting
        ? <div className={row}><span>{t('business.deleteWarning')}</span>
          <Button size="sm" variant="destructive" onClick={() => run(async () => {
            await bizRequest('/' + rec.id, 'DELETE', undefined, { revision: String(rec.revision) });
            onDeleted();
          })}>{t('business.confirmDelete')}</Button>
          <Button size="sm" variant="ghost" onClick={() => setDeleting(false)}>{t('business.cancel')}</Button></div>
        : <Button size="sm" variant="ghost" onClick={() => setDeleting(true)}>{t('business.delete')}</Button>)}
    </section>
    <div className="space-y-4">
      {edit && <Draft rec={rec} onStarted={async name => { await patch({ action: 'link', value: name }); openThread(name); }} />}
      <section className={card}>
        <h2>{t('business.threads')}</h2>
        {rec.threads.length === 0 && <p className="text-muted-foreground">{t('business.noThreads')}</p>}
        {rec.threads.map(th => <div key={th.name} className={row}>
          <button className="text-left underline" onClick={() => openThread(th.name)}>{th.title}</button>
          {edit && <Button size="sm" variant="ghost" onClick={() => patch({ action: 'unlink', value: th.name })}>{t('business.unlink')}</Button>}
        </div>)}
      </section>
      <section className={card}>
        <h2>{t(rec.module === 'design' ? 'business.clientFeedback' : 'business.feedback')}</h2>
        {rec.feedback.map((f, i) => <p key={i} className="whitespace-pre-wrap"><small className="text-muted-foreground">
          {f.by} · {new Date(f.at).toLocaleString()}</small><br />{f.text}</p>)}
        {edit && <form className={row} onSubmit={e => {
          e.preventDefault();
          void patch({ action: 'feedback', value: String(new FormData(e.currentTarget).get('text')) });
        }}>
          <Input name="text" required maxLength={4000} placeholder={t('business.addFeedback')} />
          <Button size="sm">{t('business.add')}</Button>
        </form>}
      </section>
      <section className={card}>
        <h2>{t('business.history')}</h2>
        {rec.history.map((h, i) => <p key={i}>{h.actor} · {t(k(`business.action.${h.action}`))}
          {h.stage ? ' → ' + t(k(`business.stage.${h.stage}`)) : ''} · {new Date(h.at).toLocaleString()}</p>)}
      </section>
    </div>
  </div>;
}

/** Starts a private thread with one agent, after the person reviews the exact prompt. Drafts only. */
export function Draft({ rec, onStarted }: { rec: BizRecord; onStarted: (thread: string) => Promise<void> }) {
  const t = useT();
  const { agents, createSession, currentUser } = useWorkspace();
  const online = agents.filter(a => !a.builtin && a.status === 'online').map(a => a.agentName);
  const [agent, setAgent] = useState('');
  const [prompt, setPrompt] = useState(() => t(`business.prompt.${rec.module}`, {
    title: rec.title, details: rec.details || '-', links: rec.links.join(' ') || '-' }));
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const chosen = online.includes(agent) ? agent : online[0] ?? '';
  async function start() {
    setState('busy');
    try {
      const session = await createSession({ title: `${t(`business.${rec.module}`)}: ${rec.title}`.slice(0, 120),
        titleManuallySet: true, participants: [chosen], visibility: 'private' });
      await workspaceApi.sendMessage(session.sessionId, `@${chosen} ${prompt}`, currentUser.name, [chosen], undefined, currentUser.id);
      await onStarted(session.sessionId);
      setState('idle');
    } catch { setState('error'); }
  }
  return <section className={card}>
    <h2>{t('business.draft')}</h2>
    <p className="text-muted-foreground">{t('business.draftHelp')}</p>
    {online.length === 0 ? <p>{t('business.noAgents')}</p> : <>
      <select aria-label={t('business.agent')} value={chosen} onChange={e => setAgent(e.target.value)} className={field}>
        {online.map(a => <option key={a}>{a}</option>)}
      </select>
      <textarea aria-label={t('business.prompt.label')} className={field + ' min-h-32'} value={prompt}
        maxLength={4000} onChange={e => setPrompt(e.target.value)} />
      <Button disabled={state === 'busy' || !prompt.trim()} onClick={start}>{t('business.startDraft', { agent: chosen })}</Button>
      {state === 'error' && <p role="alert" className="text-destructive">{t('business.error')}</p>}
    </>}
  </section>;
}

export function Management() {
  const t = useT();
  const [report, setReport] = useState<BizReport>();
  const [error, setError] = useState(false);
  useEffect(() => {
    bizRequest<BizReport>('/report').then(setReport, () => setError(true));
  }, []);
  if (error) return <p role="alert" className="text-destructive">{t('business.error')}</p>;
  if (!report) return <p>{t('business.loading')}</p>;
  const sum = (o?: Record<string, number>) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);
  return <div className="grid gap-4 text-sm lg:grid-cols-2">
    <section className={card + ' lg:col-span-2'}>
      <h2>{t('business.progress')}</h2>
      {report.projects.length === 0 && <p>{t('business.noProject')}</p>}
      {report.projects.length > 0 && <div className="overflow-x-auto"><table className="w-full text-left">
        <thead className="text-muted-foreground"><tr><th className="py-1">{t('business.project')}</th>
          {MODULES.map(m => <th key={m}>{t(`business.${m}`)}</th>)}<th>{t('business.tasks')}</th></tr></thead>
        <tbody>{report.projects.map(p => <tr key={p.id} className="border-t align-top">
          <td className="py-1 font-medium">{p.name}</td>
          {MODULES.map(m => <td key={m} title={Object.entries(p.stages[m] ?? {}).map(([s, n]) => `${t(k(`business.stage.${s}`))}: ${n}`).join(', ')}>
            {sum(p.stages[m])}</td>)}
          <td>{t('business.taskCounts', { todo: p.tasks.todo, review: p.tasks.review, done: p.tasks.done })}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    <section className={card}>
      <h2>{t('business.approvals')}</h2>
      {report.approvals.length === 0 && <p className="text-muted-foreground">{t('business.nothing')}</p>}
      {report.approvals.map((a, i) => <p key={i}>{a.title} <small className="text-muted-foreground">
        · {a.project} · {t(a.kind === 'task' ? 'business.tasks' : k(`business.${a.kind}`))}{a.by ? ' · ' + a.by : ''}</small></p>)}
    </section>
    <section className={card}>
      <h2>{t('business.allocation')}</h2>
      {Object.keys(report.allocation).length === 0 && <p className="text-muted-foreground">{t('business.nothing')}</p>}
      {Object.entries(report.allocation).map(([who, n]) => <p key={who}>{who} · {t('business.openItems', { count: n })}</p>)}
    </section>
    <section className={card}>
      <h2>{t('business.overdueTitle')}</h2>
      {report.overdue.length === 0 && <p className="text-muted-foreground">{t('business.nothing')}</p>}
      {report.overdue.map(o => <p key={o.id}>{o.title} <small className="text-destructive">· {o.due}</small>
        <small className="text-muted-foreground"> · {o.project} · {o.assignee ?? t('business.unassigned')}</small></p>)}
    </section>
    <section className={card}>
      <h2>{t('business.activity')}</h2>
      {report.activity.map((a, i) => <p key={i}>{a.actor} · {t(k(`business.action.${a.action}`))}
        {a.title ? ' · ' + a.title : ''}{a.stage ? ' → ' + t(k(`business.stage.${a.stage}`)) : ''}
        <small className="text-muted-foreground"> · {a.project} · {new Date(a.at).toLocaleString()}</small></p>)}
    </section>
  </div>;
}
