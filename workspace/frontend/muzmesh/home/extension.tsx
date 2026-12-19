'use client';
import { ProjectQueue } from '../project-work/queue';

import { useEffect, useState, type ComponentType } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, ArrowUpRight, Sun, SlidersHorizontal, Inbox, ListChecks, Radio } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { useI18n, useT, type MessageKey } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { openExtensionView } from '../navigation';
import { UsageCompactWidget } from '../usage/usage-compact-widget';
import { useUsageWidget } from '../usage/store';
import { ExecutionComposerChip } from '../execution/composer-chip';
import { bizRequest, type BizOverview, type BizReport } from '../business/api';
import { teamRequest, type Overview } from '../team/api';

import { useDirectory } from '../bots/directory';
import { BotIcon } from '../bots/bot-icon';
import { sortBots } from '../bots/jobs';
import s from './today.module.css';
import { DotDigits } from '../theme/dot-digits';
import { NeedsYou } from './needs-you';
import { BriefingPanel } from '../briefing/panel';

const card = s.panel;
const heading = s.heading;

export function HomeView() {
  const { workspace, currentUser } = useWorkspace();
  const { viewMode } = useLayout();
  return viewMode === 'ext:home'
    ? <Home key={workspace?.workspaceId} storageKey={`muzmesh.home:${workspace?.workspaceId ?? ''}:${currentUser.id}`} /> : null;
}

export const CARDS: { id: string; title: MessageKey; component: ComponentType }[] = [
  { id: 'work', title: 'home.work', component: MyWork },
  { id: 'agents', title: 'home.agents', component: Agents },
  { id: 'usage', title: 'home.usage', component: Usage },
  { id: 'computer', title: 'home.computer', component: Computer },
  { id: 'activity', title: 'home.activity', component: Activity },
];

export interface Layout { order: string[]; hidden: string[] }

/** Saved order first, then any card added since, so new cards appear without a reset. */
export function arrange(saved: Layout | null): Layout {
  const known = CARDS.map(c => c.id);
  const order = [...(saved?.order ?? []).filter(id => known.includes(id)), ...known.filter(id => !saved?.order?.includes(id))];
  return { order, hidden: (saved?.hidden ?? []).filter(id => known.includes(id)) };
}

function read(key: string): Layout | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}

/** A personal dashboard. Layout is kept in this browser only, per workspace and person. */
export function Home({ storageKey }: { storageKey: string }) {
  const t = useT();
  const [layout, setLayout] = useState<Layout>(() => arrange(read(storageKey)));
  const [editing, setEditing] = useState(false);
  function save(next: Layout) {
    setLayout(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* private mode: keep in memory */ }
  }
  function move(id: string, by: number) {
    const order = [...layout.order];
    const i = order.indexOf(id);
    const j = i + by;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    save({ ...layout, order });
  }
  const toggle = (id: string) => save({ ...layout, hidden: layout.hidden.includes(id)
    ? layout.hidden.filter(h => h !== id) : [...layout.hidden, id] });
  const shown = layout.order.filter(id => editing || !layout.hidden.includes(id));
  return <div id="mm-today" className={s.today}>
    <div className={s.wrap}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <TodayTitle />
        <div className="flex flex-wrap gap-2">
          {editing && <Button variant="ghost" onClick={() => save(arrange(null))}>{t('home.reset')}</Button>}
          <Button variant={editing ? 'default' : 'outline'} aria-pressed={editing} onClick={() => setEditing(!editing)}>
            <SlidersHorizontal size={15} />{t(editing ? 'home.done' : 'home.customize')}</Button>
        </div>
      </header>
      <NeedsYou />
      <BriefingPanel />
      <Pulse />
      <ProjectQueue />
      {shown.length === 0 && <p className="text-muted-foreground">{t('home.allHidden')}</p>}
      <div className={s.grid}>
        {shown.map((id, i) => {
          const c = CARDS.find(x => x.id === id)!;
          const hidden = layout.hidden.includes(id);
          return <section data-card={id} key={id} aria-label={t(c.title)} className={`${card} ${hidden ? 'opacity-50' : ''}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className={heading}>{t(c.title)}</h2>
              {editing && <div className="flex gap-1">
                <Button size="icon" variant="ghost" aria-label={t('home.moveUp')} disabled={i === 0} onClick={() => move(id, -1)}><ArrowUp /></Button>
                <Button size="icon" variant="ghost" aria-label={t('home.moveDown')} disabled={i === shown.length - 1} onClick={() => move(id, 1)}><ArrowDown /></Button>
                <Button size="icon" variant="ghost" aria-label={t(hidden ? 'home.show' : 'home.hide')} onClick={() => toggle(id)}>
                  {hidden ? <Eye /> : <EyeOff />}</Button>
              </div>}
            </div>
            {!hidden && <c.component />}
          </section>;
        })}
      </div>
    </div>
  </div>;
}

function TodayTitle() {
  const { locale, t } = useI18n();
  return <div>
    <span className={s.date}><Sun size={16} />{new Intl.DateTimeFormat(locale, {
      weekday: 'long', month: 'long', day: 'numeric',
    }).format(new Date())}</span>
    <h1>{t('rail.today')}</h1>
  </div>;
}

function Pulse() {
  const { t, openView, roster, stateOf, bots } = useDirectory();
  const { tasks = [], pendingApprovalsByAgent, unreadNotificationCount = 0 } = useWorkspace();
  const approvals = Object.values(pendingApprovalsByAgent ?? {}).reduce((total, n) => total + n, 0);
  const working = roster.filter(a => stateOf(a) === 'working');
  const active = tasks.filter(task => task.status === 'need_input' || task.status === 'in_progress')
    .sort((a, b) => Number(b.status === 'need_input') - Number(a.status === 'need_input'));
  const metrics = [
    { icon: Inbox, name: t('inbox.title'), count: unreadNotificationCount + approvals,
      detail: approvals ? t('home.approvals', { count: approvals }) : t('inbox.unread'),
      glow: 'graphite', run: () => openView('inbox') },
    { icon: ListChecks, name: t('views.tasks'), count: active.length,
      detail: active[0]?.title || t('rail.working'), glow: 'graphite', run: () => openView('issues') },
    { icon: Radio, name: t('rail.working'), count: working.length,
      detail: working.map(a => a.displayName || a.agentName).join(', ') || t('bots.eyebrow', { count: roster.length }),
      glow: 'graphite', run: () => { bots.setOpen(null); openView('ext:departments'); } },
  ];
  return <div className={s.metrics}>
    {metrics.map(({ icon: Icon, name, count, detail, glow, run }) =>
      <button key={name} type="button" onClick={run} className="ws-rim" data-glow={glow}>
        <span><Icon size={17} />{name}<ArrowUpRight size={16} /></span>
        <DotDigits className={s.num} value={count} height={40} />
        <small title={detail}>{detail}</small>
      </button>)}
  </div>;
}

export function Agents() {
  const { t, openView, roster, stateOf, iconOf, chat } = useDirectory();
  const list = sortBots(roster.filter(a => !a.builtin), stateOf);
  if (!list.length) return <div className="space-y-2 text-sm">
    <p className="text-muted-foreground">{t('home.noAgents')}</p>
    <Button size="sm" variant="outline" onClick={() => openView('connect')}>{t('home.connect')}</Button>
  </div>;
  return <ul className={s.roster}>
    {list.map(a => {
      const state = stateOf(a);
      return <li key={a.agentName}>
        <button type="button" onClick={() => chat(a)}>
          <BotIcon icon={iconOf(a)} state={state} size={34} badge />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{a.displayName || a.agentName}</span>
            <small className="block truncate text-muted-foreground">
              {a.model ?? t('home.defaultModel')}{a.reasoningEffort ? ` · ${t('home.effort')} ${a.reasoningEffort}` : ''}
            </small>
          </span>
          <small className="shrink-0 text-muted-foreground">{t(`bots.state.${state === 'needs-yes' ? 'needsYes' : state}`)}</small>
        </button>
      </li>;
    })}
  </ul>;
}

function Usage() {
  const t = useT();
  const { widget, loading } = useUsageWidget(null);
  if (!widget?.accounts.length) return <p className="text-sm text-muted-foreground">{t(loading ? 'home.loading' : 'home.noUsage')}</p>;
  return <UsageCompactWidget variant="panel" />;
}

function Computer() {
  const t = useT();
  return <div className="space-y-2 text-sm">
    <ExecutionComposerChip className="flex" />
    <p className="text-muted-foreground">{t('myComputer.promise')}</p>
  </div>;
}

interface Work { biz?: BizOverview; report?: BizReport; team?: Overview; error?: boolean }

// Both work cards read the same three requests; share one round trip per 30 seconds.
let shared: { key: string; at: number; promise: Promise<[BizOverview, BizReport, Overview]> } | null = null;
function loadWork(key: string) {
  if (!shared || shared.key !== key || Date.now() - shared.at > 30_000) {
    const promise = Promise.all([bizRequest<BizOverview>(), bizRequest<BizReport>('/report'), teamRequest<Overview>()]);
    shared = { key, at: Date.now(), promise };
    promise.catch(() => { if (shared?.promise === promise) shared = null; });
  }
  return shared.promise;
}

function useWork(): Work {
  const { workspace, currentUser } = useWorkspace();
  const key = JSON.stringify([workspace?.workspaceId, currentUser.id]);
  const [work, setWork] = useState<Work>({});
  useEffect(() => {
    let live = true;
    loadWork(key)
      .then(([biz, report, team]) => { if (live) setWork({ biz, report, team }); }, () => { if (live) setWork({ error: true }); });
    return () => { live = false; };
  }, [key]);
  return work;
}

function WorkspaceFallback({ activity = false }: { activity?: boolean }) {
  const { tasks = [], sessions = [] } = useWorkspace();
  const { openView, briefTeam } = useDirectory();
  const { locale, t } = useI18n();
  const rows = activity ? sessions.filter(x => x.title).slice(0, 5) : tasks.filter(x => x.status !== 'done').slice(0, 5);
  return <div className="space-y-3 text-sm">
    <p className="text-muted-foreground">{locale === 'zh-CN' ? '项目数据不可用。' : 'Project data unavailable.'}</p>
    {rows.map((x, i) => <p className="truncate" key={i}>{x.title}</p>)}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={() => openView(activity ? 'threads' : 'issues')}>
        {t(activity ? 'views.threads' : 'views.tasks')}<ArrowUpRight /></Button>
      {!activity && <Button size="sm" variant="outline" onClick={briefTeam}>{t('rail.newTask')}</Button>}
    </div>
  </div>;
}

export function MyWork() {
  const t = useT();
  const { biz, report, team, error } = useWork();
  if (error) return <WorkspaceFallback />;
  if (!biz || !report || !team) return <p className="text-sm text-muted-foreground">{t('home.loading')}</p>;
  const records = biz.records.filter(r => r.assignee === biz.email && !biz.closed.includes(r.stage));
  const tasks = team.projects.flatMap(p => p.tasks.filter(x => x.assignee === team.email && x.stage === 'todo')
    .map(x => ({ ...x, project: p.name })));
  const empty = !records.length && !tasks.length && !report.approvals.length;
  return <div className="space-y-3 text-sm">
    {empty && <p className="text-muted-foreground">{t('home.noWork')}</p>}
    {report.approvals.length > 0 && <div>
      <h3 className="text-sm font-medium text-muted-foreground">{t('home.approvals', { count: report.approvals.length })}</h3>
      {report.approvals.slice(0, 5).map((a, i) => <p key={i} className="truncate">{a.title} <small className="text-muted-foreground">· {a.project}</small></p>)}
    </div>}
    {records.length > 0 && <div>
      <h3 className="text-sm font-medium text-muted-foreground">{t('home.records', { count: records.length })}</h3>
      {records.slice(0, 5).map(r => <p key={r.id} className="truncate">{r.title} <small className="text-muted-foreground">
        · {t(`business.${r.module}` as MessageKey)} · {t(`business.stage.${r.stage}` as MessageKey)}{r.due ? ` · ${r.due}` : ''}</small></p>)}
    </div>}
    {tasks.length > 0 && <div>
      <h3 className="text-sm font-medium text-muted-foreground">{t('home.tasks', { count: tasks.length })}</h3>
      {tasks.slice(0, 5).map((x, i) => <p key={i} className="truncate">{x.title} <small className="text-muted-foreground">· {x.project}</small></p>)}
    </div>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={() => openExtensionView('business')}>{t('home.openBusiness')}</Button>
      <Button size="sm" variant="outline" onClick={() => openExtensionView('team')}>{t('home.openTeam')}</Button>
    </div>
  </div>;
}

function Activity() {
  const t = useT();
  const { report, error } = useWork();
  if (error) return <WorkspaceFallback activity />;
  if (!report) return <p className="text-sm text-muted-foreground">{t('home.loading')}</p>;
  if (!report.activity.length) return <p className="text-sm text-muted-foreground">{t('home.noActivity')}</p>;
  return <ul className="space-y-1 text-sm">{report.activity.slice(0, 8).map((a, i) => <li key={i} className="truncate">
    {a.actor} · {t(`business.action.${a.action}` as MessageKey)}{a.title ? ` · ${a.title}` : ''}
    <small className="text-muted-foreground"> · {a.project} · {new Date(a.at).toLocaleString()}</small></li>)}</ul>;
}
