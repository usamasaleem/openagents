'use client';

import { useEffect, useState, type ComponentType } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { useT, type MessageKey } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { openExtensionView } from '../navigation';
import { UsageCompactWidget } from '../usage/usage-compact-widget';
import { useUsageWidget } from '../usage/store';
import { ExecutionComposerChip } from '../execution/composer-chip';
import { bizRequest, type BizOverview, type BizReport } from '../business/api';
import { teamRequest, type Overview } from '../team/api';

const card = 'space-y-3 rounded-xl border bg-card p-4 break-words';
const heading = 'text-sm font-semibold';

export function HomeView() {
  const { workspace, currentUser } = useWorkspace();
  const { viewMode } = useLayout();
  return viewMode === 'ext:home'
    ? <Home storageKey={`muzmesh.home:${workspace?.workspaceId ?? ''}:${currentUser.id}`} /> : null;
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
  return <div className="h-full overflow-y-auto">
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('home.title')}</h1>
        <div className="flex gap-2">
          {editing && <Button variant="ghost" onClick={() => save(arrange(null))}>{t('home.reset')}</Button>}
          <Button variant={editing ? 'default' : 'outline'} aria-pressed={editing} onClick={() => setEditing(!editing)}>
            {t(editing ? 'home.done' : 'home.customize')}</Button>
        </div>
      </header>
      {shown.length === 0 && <p className="text-muted-foreground">{t('home.allHidden')}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {shown.map((id, i) => {
          const c = CARDS.find(x => x.id === id)!;
          const hidden = layout.hidden.includes(id);
          return <section key={id} aria-label={t(c.title)} className={`${card} ${hidden ? 'opacity-50' : ''}`}>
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

const dot = (status: string) => status === 'online' ? 'bg-emerald-500' : status === 'busy' || status === 'working' ? 'bg-amber-400' : 'bg-zinc-400';

export function Agents() {
  const t = useT();
  const { agents } = useWorkspace();
  const { openView } = useLayout();
  const list = agents.filter(a => !a.builtin);
  if (!list.length) return <div className="space-y-2 text-sm">
    <p className="text-muted-foreground">{t('home.noAgents')}</p>
    <Button size="sm" variant="outline" onClick={() => openView('connect')}>{t('home.connect')}</Button>
  </div>;
  return <ul className="space-y-2 text-sm">
    {list.map(a => <li key={a.agentName} className="flex items-center gap-2">
      <span className={`size-2 shrink-0 rounded-full ${dot(a.status)}`} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{a.displayName || a.agentName}</span>
        <small className="block truncate font-mono text-muted-foreground">
          {a.model ?? t('home.defaultModel')}{a.reasoningEffort ? ` · ${t('home.effort')} ${a.reasoningEffort}` : ''}
        </small>
      </span>
      <small className="shrink-0 text-muted-foreground">{t(a.status === 'online' ? 'home.online' : 'home.offline')}</small>
    </li>)}
  </ul>;
}

function Usage() {
  const t = useT();
  const { widget, loading } = useUsageWidget(null);
  if (!widget?.accounts.length) return <p className="text-sm text-muted-foreground">{t(loading ? 'home.loading' : 'home.noUsage')}</p>;
  return <UsageCompactWidget variant="sidebar" showLabels />;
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
let shared: { at: number; promise: Promise<[BizOverview, BizReport, Overview]> } | null = null;
function loadWork() {
  if (!shared || Date.now() - shared.at > 30_000) {
    const promise = Promise.all([bizRequest<BizOverview>(), bizRequest<BizReport>('/report'), teamRequest<Overview>()]);
    shared = { at: Date.now(), promise };
    promise.catch(() => { shared = null; });
  }
  return shared.promise;
}

function useWork(): Work {
  const [work, setWork] = useState<Work>({});
  useEffect(() => {
    let live = true;
    loadWork()
      .then(([biz, report, team]) => { if (live) setWork({ biz, report, team }); }, () => { if (live) setWork({ error: true }); });
    return () => { live = false; };
  }, []);
  return work;
}

export function MyWork() {
  const t = useT();
  const { biz, report, team, error } = useWork();
  if (error) return <p role="alert" className="text-sm text-destructive">{t('home.error')}</p>;
  if (!biz || !report || !team) return <p className="text-sm text-muted-foreground">{t('home.loading')}</p>;
  const records = biz.records.filter(r => r.assignee === biz.email && !biz.closed.includes(r.stage));
  const tasks = team.projects.flatMap(p => p.tasks.filter(x => x.assignee === team.email && x.stage === 'todo')
    .map(x => ({ ...x, project: p.name })));
  const empty = !records.length && !tasks.length && !report.approvals.length;
  return <div className="space-y-3 text-sm">
    {empty && <p className="text-muted-foreground">{t('home.noWork')}</p>}
    {report.approvals.length > 0 && <div>
      <h3 className="text-xs font-medium uppercase text-muted-foreground">{t('home.approvals', { count: report.approvals.length })}</h3>
      {report.approvals.slice(0, 5).map((a, i) => <p key={i} className="truncate">{a.title} <small className="text-muted-foreground">· {a.project}</small></p>)}
    </div>}
    {records.length > 0 && <div>
      <h3 className="text-xs font-medium uppercase text-muted-foreground">{t('home.records', { count: records.length })}</h3>
      {records.slice(0, 5).map(r => <p key={r.id} className="truncate">{r.title} <small className="text-muted-foreground">
        · {t(`business.${r.module}` as MessageKey)} · {t(`business.stage.${r.stage}` as MessageKey)}{r.due ? ` · ${r.due}` : ''}</small></p>)}
    </div>}
    {tasks.length > 0 && <div>
      <h3 className="text-xs font-medium uppercase text-muted-foreground">{t('home.tasks', { count: tasks.length })}</h3>
      {tasks.slice(0, 5).map((x, i) => <p key={i} className="truncate">{x.title} <small className="text-muted-foreground">· {x.project}</small></p>)}
    </div>}
    <div className="flex gap-2">
      <Button size="sm" variant="outline" onClick={() => openExtensionView('business')}>{t('home.openBusiness')}</Button>
      <Button size="sm" variant="outline" onClick={() => openExtensionView('team')}>{t('home.openTeam')}</Button>
    </div>
  </div>;
}

function Activity() {
  const t = useT();
  const { report, error } = useWork();
  if (error) return <p role="alert" className="text-sm text-destructive">{t('home.error')}</p>;
  if (!report) return <p className="text-sm text-muted-foreground">{t('home.loading')}</p>;
  if (!report.activity.length) return <p className="text-sm text-muted-foreground">{t('home.noActivity')}</p>;
  return <ul className="space-y-1 text-sm">{report.activity.slice(0, 8).map((a, i) => <li key={i} className="truncate">
    {a.actor} · {t(`business.action.${a.action}` as MessageKey)}{a.title ? ` · ${a.title}` : ''}
    <small className="text-muted-foreground"> · {a.project} · {new Date(a.at).toLocaleString()}</small></li>)}</ul>;
}
