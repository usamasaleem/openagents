'use client';
import * as React from 'react';
import { Check, Clock, ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
import { workspaceApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useLocale } from '../hooks';
import { useWorkspace } from '@/lib/workspace-context';
import {
  brainApi, departmentLeads, DEPARTMENTS, pct, taskFrom,
  type Brain, type Department, type Goal, type Profile, type Recommendation,
} from './api';
import { useDirectory } from '../bots/directory';
import s from './company.module.css';

type Tab = 'recs' | 'goals' | 'profile';
const DEPT: Record<Department, string> = { sales: 'Sales', marketing: 'Marketing', design: 'Design', development: 'Development', company: 'Company' };
const PROFILE: [keyof Profile, string, string][] = [
  ['summary', 'Who we are', 'One paragraph a new teammate would need.'],
  ['offer', 'What we sell', 'Services and packages.'],
  ['pricing', 'Pricing', 'Prices and terms.'],
  ['capacity', 'Capacity', 'How much work we can take on.'],
  ['idealClient', 'Ideal client', 'Who we serve best, and signs of a good fit.'],
  ['markets', 'Markets', 'Countries, cities and industries we focus on.'],
  ['strengths', 'Strengths', 'Why clients pick us.'],
  ['weaknesses', 'Weaknesses', 'Where we lose or struggle.'],
  ['competitors', 'Competitors', 'Who else clients consider.'],
  ['notes', 'Notes', 'Anything else agents should weigh.'],
];

function problemOf(err: unknown, fallback: string) {
  try { return JSON.parse((err as { body?: string }).body ?? '').message || fallback; } catch { return fallback; }
}

/**
 * Company brain: the context agents use to help run the business. People keep
 * the profile and goals; agents (and people) propose recommendations with
 * evidence; a person can approve a task or activate a reviewed routine plan.
 */
export function CompanyView() {
  const [brain, setBrain] = React.useState<Brain>();
  const [failed, setFailed] = React.useState(false);
  const [tab, setTab] = React.useState<Tab>('recs');
  const load = React.useCallback(() => {
    setFailed(false);
    brainApi.read().then(setBrain).catch(() => setFailed(true));
  }, []);
  React.useEffect(load, [load]);
  const open = brain?.recommendations.filter(r => r.status === 'new') ?? [];

  return (
    <div id="mm-brain" className={s.mm}>
      <div className={s.wrap}>
        <h1 className={s.h}><span>The company brain.</span>What agents know, what we aim for, what they suggest.</h1>
        <p className={s.sub}>Agents read the profile and goals before they work, and propose ideas here with evidence. Nothing they suggest happens until one of you approves it.</p>
        <div className={s.seg} role="tablist">
          {([['recs', `Recommendations${open.length ? ` · ${open.length}` : ''}`], ['goals', 'Goals'], ['profile', 'Company profile']] as [Tab, string][])
            .map(([id, label]) => <button key={id} role="tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        {failed ? <p role="alert" className={s.note}>Could not load the company brain. Try again in a moment.</p>
          : !brain ? <p className={s.note}>Loading…</p>
          : !brain.enabled ? <p className={s.note}>The company brain is not switched on for this server yet.</p>
          : tab === 'recs' ? <Recs brain={brain} reload={load} />
          : tab === 'goals' ? <Goals brain={brain} reload={load} />
          : <ProfileForm brain={brain} reload={load} />}
      </div>
    </div>
  );
}

// --- recommendations ----------------------------------------------------------

function Recs({ brain, reload }: { brain: Brain; reload: () => void }) {
  const [showDone, setShowDone] = React.useState(false);
  const [leads, setLeads] = React.useState<Partial<Record<Department, string>>>({});
  React.useEffect(() => { departmentLeads().then(setLeads); }, []);
  const open = brain.recommendations.filter(r => r.status === 'new');
  const snoozed = brain.recommendations.filter(r => r.status === 'snoozed');
  const done = brain.recommendations.filter(r => r.status !== 'new' && r.status !== 'snoozed');
  return <>
    {open.length === 0 && <div className={s.empty}>
      <p>No recommendations waiting. Agents propose ideas here as they work, at most three open per department, each with evidence and a next step.</p>
    </div>}
    <div className={s.list}>
      {open.map(r => <RecCard key={r.id} r={r} brain={brain} lead={leads[r.department]} reload={reload} />)}
    </div>
    {snoozed.length > 0 && <><h2 className={s.h2}>Snoozed</h2>
      <div className={s.list}>{snoozed.map(r => <RecCard key={r.id} r={r} brain={brain} lead={leads[r.department]} reload={reload} />)}</div></>}
    {done.length > 0 && <button className={s.link} onClick={() => setShowDone(v => !v)}>
      {showDone ? 'Hide' : 'Show'} decided ({done.length})</button>}
    {showDone && <div className={s.list}>{done.map(r => <RecCard key={r.id} r={r} brain={brain} lead={leads[r.department]} reload={reload} />)}</div>}
  </>;
}

function RecCard({ r, brain, lead, reload }: { r: Recommendation; brain: Brain; lead?: string; reload: () => void }) {
  const t = useT();
  const locale = useLocale();
  const routines = r.routines ?? [];
  const { currentUser, agents } = useWorkspace();
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  const [assignee, setAssignee] = React.useState(lead ?? '');
  React.useEffect(() => { if (lead) setAssignee(a => a || lead); }, [lead]);
  const goal = brain.goals.find(g => g.id === r.goalId);
  const decided = r.status !== 'new' && r.status !== 'snoozed';
  const nameOf = (agent: string) => { const a = agents.find(x => x.agentName === agent); return a?.displayName || agent; };

  const act = async (action: 'approve' | 'reject' | 'dismiss' | 'snooze' | 'reopen') => {
    setBusy(true); setProblem('');
    try {
      let taskId: string | undefined;
      if (action === 'approve' && !routines.length) {
        const t = taskFrom(r);
        const made = await workspaceApi.createIssue({
          ...t, assignee: assignee ? `openagents:${assignee}` : null,
          source: `human:${currentUser.id}`, source_name: currentUser.name,
        });
        taskId = made.id;
      }
      await brainApi.decide(r.id, action, { taskId, days: 3 });
      reload();
    } catch (err) { setProblem(problemOf(err, 'Could not save the decision.')); } finally { setBusy(false); }
  };

  return (
    <article className={s.card} data-urgency={r.urgency}>
      <div className={s.cardTop}>
        <span className={s.tag}>{DEPT[r.department]}</span>
        <span className={s.tag} data-level={r.urgency}>{r.urgency} urgency</span>
        <span className={s.tag}>{r.confidence} confidence</span>
        {!r.supported && <span className={s.tag} data-warn>no evidence</span>}
        {decided && <span className={s.tag} data-status={r.status}>{r.status}</span>}
        <span className={s.by}>by {nameOf(r.by)} · {new Date(r.created * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
      </div>
      <h3 className={s.title}>{r.title}</h3>
      <p>{r.why}</p>
      <dl className={s.facts}>
        <dt>Next action</dt><dd>{r.nextAction}</dd>
        {r.value && <><dt>Expected value</dt><dd>{r.value}</dd></>}
        {goal && <><dt>Serves goal</dt><dd>{goal.title}</dd></>}
        {r.uncertainties && <><dt>Uncertain</dt><dd>{r.uncertainties}</dd></>}
        {r.evidence.length > 0 && <><dt>Evidence</dt><dd><ul>{r.evidence.map((e, i) => <li key={i}>
          {e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.text || e.url} <ExternalLink size={12} /></a> : e.text}</li>)}</ul></dd></>}
        {r.note && <><dt>Note</dt><dd>{r.note}</dd></>}
      </dl>
      {routines.length > 0 && <ul className={s.facts} aria-label={t('briefing.planRoutines')}>
        {routines.map((routine, index) => <li key={index}>
          <strong>{routine.name}</strong>
          <div>{nameOf(routine.agent)} · {routine.days.map(day =>
            new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 5 + day)))
          ).join(', ')} · {String(routine.hour).padStart(2, '0')}:{String(routine.minute).padStart(2, '0')} UTC</div>
          <p className="whitespace-pre-wrap break-words">{routine.message}</p>
        </li>)}
      </ul>}
      {brain.canDecide && !decided && <div className={s.actions}>
        {!routines.length && <label className={s.assign}>Assign to
          <select value={assignee} onChange={e => setAssignee(e.target.value)}>
            <option value="">No one yet</option>
            {agents.map(a => <option key={a.agentName} value={a.agentName}>{a.displayName || a.agentName}</option>)}
          </select>
        </label>}
        <button className={s.cta} disabled={busy} onClick={() => act('approve')}><Check size={15} />{routines.length ? t('briefing.planApprove') : 'Approve as task'}</button>
        {r.status === 'new' && <button className={s.pill} disabled={busy} onClick={() => act('snooze')}><Clock size={14} />Snooze 3 days</button>}
        <button className={s.pill} disabled={busy} onClick={() => act('reject')}><X size={14} />Reject</button>
      </div>}
      {brain.canDecide && decided && r.status !== 'approved' && <div className={s.actions}>
        <button className={s.pill} disabled={busy} onClick={() => act('reopen')}>Reopen</button></div>}
      {problem && <p role="alert" className={s.problem}>{problem}</p>}
    </article>
  );
}

// --- goals ---------------------------------------------------------------------

const NEW_GOAL: Partial<Goal> = { title: '', why: '', target: null, unit: '', progress: 0, deadline: null, department: 'company', autonomy: 'prepare', status: 'active' };

function Goals({ brain, reload }: { brain: Brain; reload: () => void }) {
  const [editing, setEditing] = React.useState<Partial<Goal> | null>(null);
  const live = brain.goals.filter(g => g.status === 'active' || g.status === 'paused');
  const past = brain.goals.filter(g => g.status === 'done' || g.status === 'dropped');
  return <>
    {brain.canDecide && !editing && <button className={s.cta} onClick={() => setEditing(NEW_GOAL)}><Plus size={15} />Add a goal</button>}
    {editing && <GoalForm goal={editing} onDone={() => { setEditing(null); reload(); }} onCancel={() => setEditing(null)} />}
    {live.length === 0 && !editing && <div className={s.empty}><p>No goals yet. A goal tells every agent what matters this month, for example “20 qualified UAE leads by 31 January”.</p></div>}
    <div className={s.list}>
      {live.map(g => <GoalCard key={g.id} g={g} canEdit={brain.canDecide} onEdit={() => setEditing(g)} reload={reload} />)}
    </div>
    {past.length > 0 && <><h2 className={s.h2}>Finished</h2>
      <div className={s.list}>{past.map(g => <GoalCard key={g.id} g={g} canEdit={brain.canDecide} onEdit={() => setEditing(g)} reload={reload} />)}</div></>}
  </>;
}

const AUTONOMY: Record<Goal['autonomy'], string> = {
  suggest: 'Suggest only', prepare: 'Research and prepare drafts', internal: 'Do internal work',
};

function GoalCard({ g, canEdit, onEdit, reload }: { g: Goal; canEdit: boolean; onEdit: () => void; reload: () => void }) {
  const { t, openBrief } = useDirectory();
  const p = pct(g);
  const setStatus = async (status: Goal['status']) => { await brainApi.editGoal(g.id, { status }).catch(() => undefined); reload(); };
  const remove = async () => { if (window.confirm(`Remove the goal “${g.title}”?`)) { await brainApi.removeGoal(g.id).catch(() => undefined); reload(); } };
  return (
    <article className={s.card}>
      <div className={s.cardTop}>
        <span className={s.tag}>{DEPT[g.department]}</span>
        <span className={s.tag} data-status={g.status}>{g.status}</span>
        <span className={s.tag}>{AUTONOMY[g.autonomy]}</span>
        {g.deadline && <span className={s.by}>due {new Date(`${g.deadline}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
        {canEdit && <span className={s.tools}>
          <button aria-label="Edit" title="Edit" onClick={onEdit}><Pencil size={14} /></button>
          <button aria-label="Remove" title="Remove" onClick={remove}><Trash2 size={14} /></button>
        </span>}
      </div>
      <h3 className={s.title}>{g.title}</h3>
      {g.why && <p>{g.why}</p>}
      {g.target && <div className={s.progress}>
        <div className={s.bar}><span style={{ width: `${p}%` }} /></div>
        <span>{g.progress} of {g.target} {g.unit} · {p}%</span>
      </div>}
      {canEdit && <div className={s.actions}>
        {g.status === 'active' && <button className={s.pill} onClick={() => openBrief(t('briefing.planRequest', { title: g.title, id: g.id }))}>
          {t('briefing.planAction')}
        </button>}
        {g.status === 'active' && <button className={s.pill} onClick={() => setStatus('paused')}>Pause</button>}
        {g.status === 'paused' && <button className={s.pill} onClick={() => setStatus('active')}>Resume</button>}
        {(g.status === 'active' || g.status === 'paused') && <button className={s.pill} onClick={() => setStatus('done')}>Mark done</button>}
        {(g.status === 'done' || g.status === 'dropped') && <button className={s.pill} onClick={() => setStatus('active')}>Reopen</button>}
      </div>}
    </article>
  );
}

function GoalForm({ goal, onDone, onCancel }: { goal: Partial<Goal>; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = React.useState<Partial<Goal>>(goal);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  const set = <K extends keyof Goal>(k: K, v: Goal[K] | null) => setF(x => ({ ...x, [k]: v }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setProblem('');
    try { if (goal.id) await brainApi.editGoal(goal.id, f); else await brainApi.addGoal(f); onDone(); }
    catch (err) { setProblem(problemOf(err, 'Could not save the goal.')); } finally { setBusy(false); }
  };
  const num = (v: string) => (v === '' ? null : Number(v));
  return (
    <form className={s.form} onSubmit={save}>
      <h2 className={s.h2}>{goal.id ? 'Edit goal' : 'New goal'}</h2>
      <div className={s.fields}>
        <label className={s.field} data-wide><span>Goal</span>
          <input value={f.title ?? ''} onChange={e => set('title', e.target.value)} placeholder="20 qualified UAE leads" /></label>
        <label className={s.field} data-wide><span>Why it matters</span>
          <textarea rows={2} value={f.why ?? ''} onChange={e => set('why', e.target.value)} /></label>
        <label className={s.field}><span>Target (optional)</span>
          <input inputMode="decimal" value={f.target ?? ''} onChange={e => set('target', num(e.target.value))} /></label>
        <label className={s.field}><span>Unit</span>
          <input value={f.unit ?? ''} onChange={e => set('unit', e.target.value)} placeholder="leads" /></label>
        <label className={s.field}><span>Progress so far</span>
          <input inputMode="decimal" value={f.progress ?? 0} onChange={e => set('progress', num(e.target.value) ?? 0)} /></label>
        <label className={s.field}><span>Deadline</span>
          <input type="date" value={f.deadline ?? ''} onChange={e => set('deadline', e.target.value || null)} /></label>
        <label className={s.field}><span>Department</span>
          <select value={f.department} onChange={e => set('department', e.target.value as Department)}>
            {DEPARTMENTS.map(d => <option key={d} value={d}>{DEPT[d]}</option>)}</select></label>
        <label className={s.field}><span>What agents may do</span>
          <select value={f.autonomy} onChange={e => set('autonomy', e.target.value as Goal['autonomy'])}>
            {(Object.keys(AUTONOMY) as Goal['autonomy'][]).map(a => <option key={a} value={a}>{AUTONOMY[a]}</option>)}</select>
          <small>Sending, publishing, spending and live changes always need a person.</small></label>
      </div>
      {problem && <p role="alert" className={s.problem}>{problem}</p>}
      <div className={s.actions}>
        <button type="submit" className={s.cta} disabled={busy}>{busy ? 'Saving…' : 'Save goal'}</button>
        <button type="button" className={s.pill} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// --- profile -------------------------------------------------------------------

function ProfileForm({ brain, reload }: { brain: Brain; reload: () => void }) {
  const [f, setF] = React.useState<Profile>(brain.profile);
  const [state, setState] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setState('saving');
    try { await brainApi.saveProfile(f); setState('saved'); reload(); } catch { setState('error'); }
  };
  return (
    <form className={s.form} onSubmit={save}>
      <p className={s.sub}>Agents read this before working on anything that depends on the business. Keep it short and current.
        {brain.profile.updated ? ` Last updated ${new Date(brain.profile.updated * 1000).toLocaleDateString()}.` : ''}</p>
      <div className={s.fields}>
        {PROFILE.map(([k, label, hint]) => <label key={k} className={s.field} data-wide><span>{label}</span>
          <textarea rows={k === 'summary' || k === 'offer' ? 4 : 2} value={(f[k] as string) ?? ''} disabled={!brain.canDecide}
            onChange={e => { setF(x => ({ ...x, [k]: e.target.value })); setState('idle'); }} />
          <small>{hint}</small></label>)}
      </div>
      {brain.canDecide && <div className={s.actions}>
        <button type="submit" className={s.cta} disabled={state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save profile'}</button>
        {state === 'saved' && <span className={s.by}>Saved</span>}
        {state === 'error' && <span role="alert" className={s.problem}>Could not save. Check for very long fields.</span>}
      </div>}
    </form>
  );
}
