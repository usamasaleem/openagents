'use client';
import * as React from 'react';
import '../fonts/figtree.css';
import { ArrowUpRight, Check, Plus } from 'lucide-react';
import { workspaceApi } from '@/lib/api';
import { PersonStone } from '../bots/person';
import { useTasks } from './tasks';
import { isIdea } from '../bots/ideas';
import { resourcePath, issueLinkId } from '@/lib/resource-link';
import { useWorkspace } from '@/lib/workspace-context';
import { JOB_COLORS } from '../bots/bot-icon';
import { useDirectory } from '../bots/directory';
import { byRecipient, byUrgency, needsAttention, toPromise, type Promise_ } from './promise';
import s from './promises.module.css';

type Filter = 'all' | 'clients' | 'home' | 'mine';
const FILTERS: Filter[] = ['all', 'clients', 'home', 'mine'];
const TINTS = [JOB_COLORS.sales[1], JOB_COLORS.support[1], JOB_COLORS.designer[1], JOB_COLORS.builder[1], JOB_COLORS.scout[1]];
const hash = (name: string) => [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
const tintFor = (name: string, internal: boolean) =>
  internal ? JOB_COLORS.marketer[1] : TINTS[hash(name) % TINTS.length];

/**
 * What we owe (experiment, Concept A "Promises"): the workspace's tasks read
 * as promises, grouped by who is waiting on them, with what is late or at
 * risk on top. Stores nothing new: for whom = a `for:<name>` label, the
 * acceptance test = a "Done when:" line, state = status + due date, and the
 * owner = whoever made the promise unless it was handed to an assignee.
 */
export function PromisesView() {
  const { t, openView } = useDirectory();
  const { workspace, currentUser } = useWorkspace();
  const { issues, error, reload } = useTasks();
  const [filter, setFilter] = React.useState<Filter>('all');
  const [busy, setBusy] = React.useState<string | null>(null);
  const me = `human:${currentUser.id}`.toLowerCase();
  const wsPath = workspace?.slug || workspace?.workspaceId || '';

  const ownerName = (p: Promise_, none = t('promises.noOwner')) =>
    p.issue.assignee_name || p.issue.assignee?.replace(/^human:/, '')
    || p.issue.created_by_name || p.issue.created_by?.replace(/^(human|openagents):/, '') || none;
  const mine = (p: Promise_) => ((p.issue.assignee || p.issue.created_by) ?? '').toLowerCase() === me;
  const passes = (p: Promise_, f: Filter) =>
    f === 'all' || (f === 'clients' ? !p.internal : f === 'home' ? p.internal : mine(p));

  const all = (issues ?? []).filter((i) => !isIdea(i)).map((i) => toPromise(i));
  const dated = all.filter((p) => p.state !== 'loose' && p.state !== 'kept');
  const shown = dated.filter((p) => passes(p, filter));
  const urgent = shown.filter(needsAttention).sort(byUrgency);
  const thisWeek = dated.filter((p) => (p.days ?? 99) <= 7).length;
  const loose = all.filter((p) => p.state === 'loose' && passes(p, filter));
  const kept = all.filter((p) => p.state === 'kept' && passes(p, filter)
    && Date.now() - new Date(p.issue.updated_at).getTime() < 7 * 864e5);

  const when = (p: Promise_) => {
    const d = p.days ?? 0;
    if (p.state === 'late') return t('promises.late', { count: -d });
    if (d === 0) return t('promises.dueToday');
    if (d === 1) return t('promises.dueTomorrow');
    const date = new Date(`${p.issue.due_date}T12:00:00`);
    return d < 7
      ? date.toLocaleDateString(undefined, { weekday: 'short' })
      : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };

  const owner = (p: Promise_, size: number) => <PersonStone name={ownerName(p, '')} size={size} />;
  const href = (p: Promise_) => resourcePath(wsPath, 'issues', issueLinkId(p.issue));
  const pill = (p: Promise_) => <span className={s.state} data-state={p.state}>{t(`promises.state.${p.state}`)}</span>;

  const keep = async (p: Promise_) => {
    setBusy(p.issue.id);
    try {
      await workspaceApi.updateIssue(p.issue.id, { status: 'closed', source: `human:${currentUser.id}`, source_name: currentUser.name });
      reload();
    } finally { setBusy(null); }
  };

  return (
    <div id="mm-owe" className={s.mm}>
      <div className={s.wrap}>
        <div className={s.top}>
          <div>
            <h1 className={s.h}>{t('promises.titleSetup')}<span>{t('promises.titlePayoff')}</span></h1>
            <p className={s.sub}>{t('promises.eyebrow', { count: thisWeek })}. {t('promises.sub')}</p>
          </div>
          <button type="button" className={s.cta} onClick={() => openView('issues')}><Plus size={16} />{t('promises.add')}</button>
        </div>

        <div className={s.seg} role="group" aria-label={t('promises.filter')}>
          {FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(`promises.f.${f}`)}<span className={s.n}>{dated.filter((p) => passes(p, f)).length}</span>
            </button>
          ))}
        </div>

        {error && <p className={s.empty}>{t('promises.error')}</p>}
        {!issues && !error && <p className={s.empty}>{t('promises.loading')}</p>}

        {urgent.length > 0 && (
          <>
            <div className={s.label}>{t('promises.atStake')}</div>
            <div className={s.asks}>
              {urgent.map((p) => (
                <article key={p.issue.id} className={s.ask} data-state={p.state}>
                  <div className={s.askHead}>{pill(p)}{p.state !== 'today' && <span className={s.when}>{when(p)}</span>}</div>
                  <a className={s.askTitle} href={href(p)}>{p.issue.title}</a>
                  <div className={s.askFor}>{t('promises.to', { name: p.forWhom })}</div>
                  {p.doneWhen && <div className={s.doneWhen}>{t('promises.doneWhen')} <span>{p.doneWhen}</span></div>}
                  <div className={s.askFoot}>
                    <span className={s.ownerLine}>{owner(p, 26)}{ownerName(p)}</span>
                    <span className={s.pills}>
                      <a className={s.pill} href={href(p)}>{t('promises.open')}<ArrowUpRight size={14} /></a>
                      <button type="button" className={`${s.pill} ${s.pillGo}`} disabled={busy === p.issue.id} onClick={() => void keep(p)}>
                        <Check size={14} />{t('promises.keep')}
                      </button>
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}

        {issues && shown.length === 0 && <p className={s.empty} style={{ marginTop: 32 }}>{t('promises.none')}</p>}

        {byRecipient(shown).map((g) => {
          const risky = g.list.filter(needsAttention).length;
          return (
            <section key={g.name} className={s.panel} aria-label={g.name} style={{ '--tint': tintFor(g.name, g.internal) } as React.CSSProperties}>
              <div className={s.panelHead}>
                <span className={s.panelName}>{g.internal ? t('promises.ourselves') : g.name}</span>
                <span className={s.meta}>
                  {[t('promises.count', { count: g.list.length }), risky ? t('promises.riskyN', { count: risky }) : t('promises.allOnTrack')].join(' · ')}
                </span>
              </div>
              <div className={s.rows}>
                {g.list.map((p) => (
                  <a key={p.issue.id} className={s.row} href={href(p)}>
                    {owner(p, 40)}
                    <span className={s.rowMain}>
                      <span className={s.rowName}>{p.issue.title}<small>{ownerName(p)}</small></span>
                      <span className={s.rowLine} data-empty={!p.doneWhen}>
                        {p.doneWhen ? `${t('promises.doneWhen')} ${p.doneWhen}` : t('promises.noTest')}
                      </span>
                    </span>
                    <span className={s.when}>{when(p)}</span>
                    {pill(p)}
                  </a>
                ))}
              </div>
            </section>
          );
        })}

        {(loose.length > 0 || kept.length > 0) && (
          <div className={s.foot}>
            {loose.length > 0 && (
              <button type="button" className={s.footItem} onClick={() => openView('issues')}>
                <strong>{loose.length}</strong> {t('promises.looseN', { count: loose.length })}
              </button>
            )}
            {kept.length > 0 && (
              <span className={s.footItem}><Check size={14} /> <strong>{kept.length}</strong> {t('promises.keptN', { count: kept.length })}</span>
            )}
          </div>
        )}

      </div>
    </div>
  );
}
