'use client';
import * as React from 'react';
import { Ban, CircleCheck, Hand, ListOrdered, Link2, MessageSquare } from 'lucide-react';
import { workspaceApi } from '@/lib/api';
import { agentLabel } from '@/lib/helpers';
import { useTeamRoster } from '@/hooks/use-team-roster';
import { useWorkspace } from '@/lib/workspace-context';
import type { ApprovalPolicy, ApprovalRequest, WorkspaceAgent } from '@/lib/types';
import { useTasks } from '../promises/tasks';
import { isIdea } from './ideas';
import { needsAttention, toPromise } from '../promises/promise';
import { BotIcon } from './bot-icon';
import { PersonStone } from './person';
import { unitsOf, type Unit } from './org';
import { deciders, houseRules, workOf, type BotWork, type Decider } from './crew';
import type { useDirectory } from './directory';
import s from './bots.module.css';

const ROLES = ['owner', 'admin', 'member', 'guest'] as const;
const WHO = ['any', 'member', 'admin', 'owner'] as const;
const roleKey = (r: string | null) => `bots.crew.role.${ROLES.find((x) => x === r) ?? 'promises'}` as const;
const whoKey = (w: string | null) => `bots.crew.who.${WHO.find((x) => x === w) ?? 'any'}` as const;

/** Approvals and the workspace's approval rules, refreshed every 20s. */
function useApprovals() {
  const [state, setState] = React.useState<{ approvals: ApprovalRequest[]; pendingByAgent: Record<string, number>; policy: ApprovalPolicy | null }>({ approvals: [], pendingByAgent: {}, policy: null });
  React.useEffect(() => {
    let live = true;
    const load = async () => {
      const [list, policy] = await Promise.all([
        workspaceApi.listApprovals({ limit: 100 }).catch(() => null),
        workspaceApi.getApprovalPolicy().catch(() => null),
      ]);
      if (live) setState({ approvals: list?.approvals ?? [], pendingByAgent: list?.pendingByAgent ?? {}, policy });
    };
    void load();
    const timer = window.setInterval(load, 20000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  return state;
}

/** Everything the team view needs about people, bots and the rules between them. */
export function useCrew() {
  const roster = useTeamRoster();
  const { sessions } = useWorkspace();
  const { issues, reload } = useTasks();
  const { approvals, pendingByAgent, policy } = useApprovals();
  const people = deciders(roster, issues ?? []);
  const nameOf = (email: string) => people.find((p) => p.email === email)?.name ?? null;
  const promises = (issues ?? []).filter((i) => !isIdea(i)).map((i) => toPromise(i));
  const ownerOf = (email: string) => promises.filter((p) => ((p.issue.assignee || p.issue.created_by) ?? '').toLowerCase() === `human:${email}`);
  return {
    issues: issues ?? [], reload, promises,
    people,
    rules: houseRules(policy),
    work: (a: WorkspaceAgent) => workOf(a, { sessions, issues: issues ?? [], approvals, pendingByAgent, nameOf }),
    waitingOn: (email: string) => approvals.filter((r) => r.status === 'pending' && r.assigneeEmail?.toLowerCase() === email).length,
    atStake: (email: string) => ownerOf(email).filter(needsAttention).length,
    open: (email: string) => ownerOf(email).filter((p) => p.state !== 'kept' && p.state !== 'loose').length,
  };
}
type Crew = ReturnType<typeof useCrew>;
type Directory = ReturnType<typeof useDirectory>;

/** The people who decide: what is waiting on them, and which bots answer to them. */
export function Deciders({ crew, directory, units = [] }: { crew: Crew; directory: Directory; units?: Unit<WorkspaceAgent>[] }) {
  const { t, roster, iconOf, stateOf, openView } = directory;
  if (!crew.people.length) return null;
  const botsOf = (d: Decider) => roster.filter((a) => a.ownerEmail?.toLowerCase() === d.email);
  return (
    <section className={s.crewBlock} aria-label={t('bots.crew.deciders')}>
      <div className={s.listLabel}>{t('bots.crew.deciders')}</div>
      <div className={s.deciders}>
        {crew.people.map((d) => {
          const waiting = crew.waitingOn(d.email);
          const stake = crew.atStake(d.email);
          const bots = botsOf(d);
          return (
            <button key={d.email} type="button" className={s.decider} onClick={() => openView('ext:promises')}>
              <span className={s.deciderHead}>
                <PersonStone name={d.name} size={44} />
                <span>
                  <strong>{d.name}</strong>
                  <small>{t(roleKey(d.role))}</small>
                </span>
              </span>
              <span className={s.deciderStats}>
                <span data-hot={waiting > 0}><Hand size={14} />{t('bots.crew.waitingOnYou', { count: waiting })}</span>
                <span data-hot={stake > 0}><Link2 size={14} />{t('bots.crew.promises', { count: crew.open(d.email) })}{stake ? ` · ${t('bots.crew.atStake', { count: stake })}` : ''}</span>
              </span>
              {unitsOf(units, d.email).length > 0 && (
                <span className={s.deciderUnits}>
                  {unitsOf(units, d.email).map((u) => (
                    <span key={u.id}>{u.manager ? <BotIcon icon={iconOf(u.manager)} state={stateOf(u.manager)} size={18} /> : null}{u.manager ? t('bots.mgr.runsVia', { name: u.name, bot: agentLabel(u.manager) }) : t('bots.mgr.runsDirect', { name: u.name })}</span>
                  ))}
                </span>
              )}
              <span className={s.deciderBots}>
                {bots.length
                  ? <>{bots.slice(0, 5).map((a) => <BotIcon key={a.agentName} icon={iconOf(a)} state={stateOf(a)} size={22} />)}<small>{t('bots.crew.answerToYou', { count: bots.length })}</small></>
                  : <small>{t('bots.crew.noBots')}</small>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** What bots may do on their own, what needs a person, and what they may never do. */
export function HouseRules({ crew, directory }: { crew: Crew; directory: Directory }) {
  const { t } = directory;
  const own = crew.rules.filter((r) => r.bucket === 'own');
  const ask = crew.rules.filter((r) => r.bucket === 'ask');
  const never = crew.rules.filter((r) => r.bucket === 'never');
  const who = (w: string | null) => (w && w.includes('@') ? w.split('@')[0] : t(whoKey(w)));
  return (
    <section className={s.rulesCard} aria-label={t('bots.crew.rules')}>
      <div className={s.rulesHead}>
        <span className={s.panelName}>{t('bots.crew.rules')}</span>
        <span className={s.meta}>{t('bots.crew.rulesSub')}</span>
      </div>
      {crew.rules.length === 0 ? (
        <p className={s.empty}>{t('bots.crew.noRules')}</p>
      ) : (
        <div className={s.rulesCols}>
          <div><div className={s.ruleTitle} data-b="own"><CircleCheck size={14} />{t('bots.crew.own')}</div>
            {own.map((r) => <div key={r.label} className={s.rule}>{r.label}</div>)}
            <div className={s.rule} data-faint>{t('bots.crew.anythingElse')}</div></div>
          <div><div className={s.ruleTitle} data-b="ask"><Hand size={14} />{t('bots.crew.ask')}</div>
            {ask.length ? ask.map((r) => <div key={r.label} className={s.rule}>{r.label}<small>{who(r.who)}</small></div>) : <div className={s.rule} data-faint>{t('bots.crew.none')}</div>}</div>
          <div><div className={s.ruleTitle} data-b="never"><Ban size={14} />{t('bots.crew.never')}</div>
            {never.length ? never.map((r) => <div key={r.label} className={s.rule}>{r.label}</div>) : <div className={s.rule} data-faint>{t('bots.crew.none')}</div>}</div>
        </div>
      )}
    </section>
  );
}

/** One line under a bot: what it is on, its queue, its asks, and who it answers to. */
export function WorkLine({ work, t }: { work: BotWork; t: Directory['t'] }) {
  const first = work.on[0];
  return (
    <span className={s.work}>
      {first
        ? <span className={s.chip} data-on>{first.promise ? <Link2 size={12} /> : <MessageSquare size={12} />}{first.title}{work.on.length > 1 ? ` +${work.on.length - 1}` : ''}</span>
        : <span className={s.chip} data-faint>{t('bots.crew.notOnAnything')}</span>}
      {work.queued > 0 && <span className={s.chip}><ListOrdered size={12} />{t('bots.crew.queued', { count: work.queued })}</span>}
      {work.waiting > 0 && <span className={s.chip} data-hot><Hand size={12} />{t('bots.crew.needsYes', { count: work.waiting })}</span>}
      {work.asked > 0 && <span className={s.chip}>{t('bots.crew.asked', { count: work.asked, approved: work.approved })}</span>}
      <span className={s.chip} data-faint={!work.answersTo}>{work.answersTo ? t('bots.crew.answersTo', { name: work.answersTo }) : t('bots.crew.answersToNoOne')}</span>
    </span>
  );
}

