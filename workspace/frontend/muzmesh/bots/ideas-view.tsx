'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, Lightbulb, Send } from 'lucide-react';
import { workspaceApi } from '@/lib/api';
import { agentLabel } from '@/lib/helpers';
import { resourcePath, issueLinkId } from '@/lib/resource-link';
import { currentRouteSearch } from '@/lib/route-search';
import { useWorkspace } from '@/lib/workspace-context';
import type { WorkspaceAgent } from '@/lib/types';
import { BotIcon } from './bot-icon';
import { PersonStone } from './person';
import { IDEA, acceptLabels, advise, ideaBoard, type Advice, type Idea } from './ideas';
import type { useCrew } from './crew-view';
import type { useDirectory } from './directory';
import s from './bots.module.css';

const ADVICE_KEYS = {
  atRisk: ['bots.desk.advice.atRisk.title', 'bots.desk.advice.atRisk.body'],
  idle: ['bots.desk.advice.idle.title', 'bots.desk.advice.idle.body'],
  offline: ['bots.desk.advice.offline.title', 'bots.desk.advice.offline.body'],
  noRules: ['bots.desk.advice.noRules.title', 'bots.desk.advice.noRules.body'],
  trust: ['bots.desk.advice.trust.title', 'bots.desk.advice.trust.body'],
  noBoss: ['bots.desk.advice.noBoss.title', 'bots.desk.advice.noBoss.body'],
  noJob: ['bots.desk.advice.noJob.title', 'bots.desk.advice.noJob.body'],
} as const;

type Crew = ReturnType<typeof useCrew>;
type Directory = ReturnType<typeof useDirectory>;

/**
 * The bosses' desk (experiment): what would help right now, worked out from
 * the team's data, and the ideas going both ways between bosses and bots.
 */
export function BossDesk({ crew, directory }: { crew: Crew; directory: Directory }) {
  const { t, roster, stateOf, iconOf, chat, openView, setSelectedAgentName, openMobileDetail } = directory;
  const { workspace, currentUser } = useWorkspace();
  const router = useRouter();
  const wsPath = workspace?.slug || workspace?.workspaceId || '';
  const me = { source: `human:${currentUser.id}`, source_name: currentUser.name };
  const botOf = (name: string | null) => (name ? roster.find((a) => a.agentName === name) ?? null : null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [text, setText] = React.useState('');
  const [to, setTo] = React.useState('');

  const advice = advise(
    roster.map((a) => ({ agentName: a.agentName, label: agentLabel(a), ownerEmail: a.ownerEmail, description: a.description ?? a.purpose, state: stateOf(a), work: crew.work(a) })),
    crew.promises, crew.rules.length,
  ).slice(0, 4);
  const board = ideaBoard(crew.issues);

  const openSettings = (a: WorkspaceAgent | null) => { if (!a) return; setSelectedAgentName(a.agentName); openMobileDetail(); };
  const approvals = () => router.push(`/${wsPath}/settings/approvals${currentRouteSearch()}`);
  const act = (a: Advice): { label: string; run: () => void } | null => {
    const bot = botOf(a.agent ?? null);
    switch (a.kind) {
      case 'atRisk': return { label: t('bots.desk.openOwe'), run: () => openView('ext:promises') };
      case 'idle': return bot ? { label: t('bots.desk.brief', { name: a.name ?? '' }), run: () => chat(bot) } : null;
      case 'noRules': case 'trust': return { label: t('bots.desk.setRules'), run: approvals };
      case 'noBoss': case 'noJob': return bot ? { label: t('bots.desk.openBot', { name: a.name ?? '' }), run: () => openSettings(bot) } : null;
      default: return null;
    }
  };

  const decide = async (idea: Idea, yes: boolean) => {
    setBusy(idea.issue.id);
    try {
      await workspaceApi.updateIssue(idea.issue.id, yes ? { labels: acceptLabels(idea.issue.labels), ...me } : { status: 'closed', ...me });
      crew.reload();
    } finally { setBusy(null); }
  };
  const suggest = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = text.trim();
    if (!title) return;
    setBusy('new');
    try {
      const made = await workspaceApi.createIssue({ title, description: '', ...me });
      await workspaceApi.updateIssue(made.id, { labels: [IDEA, ...(to ? [`to:${to}`] : [])], ...me });
      setText(''); setTo('');
      crew.reload();
    } finally { setBusy(null); }
  };

  const card = (idea: Idea) => {
    const bot = botOf(idea.fromBot);
    const target = botOf(idea.to);
    return (
      <div key={idea.issue.id} className={s.idea}>
        <div className={s.ideaFrom}>
          {bot ? <BotIcon icon={iconOf(bot)} state={stateOf(bot)} size={26} /> : <PersonStone name={idea.fromName} size={26} />}
          <span>{bot ? agentLabel(bot) : idea.fromName}</span>
          {idea.to && <small>{t('bots.desk.toBot', { name: target ? agentLabel(target) : idea.to })}</small>}
          <a className={s.ideaOpen} href={resourcePath(wsPath, 'issues', issueLinkId(idea.issue))} aria-label={t('bots.desk.open')}><ArrowUpRight size={14} /></a>
        </div>
        <div className={s.ideaTitle}>{idea.issue.title}</div>
        {idea.why && <div className={s.ideaWhy}>{idea.why}</div>}
        <div className={s.pills}>
          {idea.fromBot ? (
            <>
              <button type="button" className={`${s.pill} ${s.pillGo}`} disabled={busy === idea.issue.id} onClick={() => decide(idea, true)}>{t('bots.desk.yes')}</button>
              <button type="button" className={s.pill} disabled={busy === idea.issue.id} onClick={() => decide(idea, false)}>{t('bots.desk.notNow')}</button>
              {bot && <button type="button" className={s.pill} onClick={() => chat(bot)}>{t('bots.desk.askWhy')}</button>}
            </>
          ) : (
            <>
              {target && <button type="button" className={`${s.pill} ${s.pillGo}`} onClick={() => chat(target)}>{t('bots.desk.handTo', { name: agentLabel(target) })}</button>}
              <button type="button" className={s.pill} disabled={busy === idea.issue.id} onClick={() => decide(idea, true)}>{t('bots.desk.makeTask')}</button>
              <button type="button" className={s.pill} disabled={busy === idea.issue.id} onClick={() => decide(idea, false)}>{t('bots.desk.drop')}</button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {advice.length > 0 && (
        <section className={s.crewBlock} aria-label={t('bots.desk.help')}>
          <div className={s.listLabel}>{t('bots.desk.help')}</div>
          <div className={s.advice}>
            {advice.map((a) => {
              const action = act(a);
              return (
                <div key={a.kind} className={s.adviceItem} data-kind={a.kind}>
                  <div className={s.adviceText}>
                    <strong>{t(ADVICE_KEYS[a.kind][0], { count: a.count, name: a.name ?? '', detail: a.detail ?? '' })}</strong>
                    <span>{t(ADVICE_KEYS[a.kind][1], { count: a.count, name: a.name ?? '', detail: a.detail ?? '' })}</span>
                  </div>
                  {action && <button type="button" className={s.pill} onClick={action.run}>{action.label}</button>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className={s.ideasCard} aria-label={t('bots.desk.ideas')}>
        <div className={s.rulesHead}>
          <span className={s.panelName}><Lightbulb size={20} />{t('bots.desk.ideas')}</span>
          <span className={s.meta}>{t('bots.desk.ideasSub')}</span>
        </div>
        <div className={s.ideaCols}>
          <div>
            <div className={s.ruleTitle} data-b="own">{t('bots.desk.fromBots', { count: board.fromBots.length })}</div>
            {board.fromBots.length ? board.fromBots.map(card) : <p className={s.empty}>{t('bots.desk.noBotIdeas')}</p>}
          </div>
          <div>
            <div className={s.ruleTitle} data-b="ask">{t('bots.desk.fromYou', { count: board.fromBosses.length })}</div>
            <form className={s.suggest} onSubmit={suggest}>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('bots.desk.placeholder')} aria-label={t('bots.desk.placeholder')} maxLength={200} />
              <div className={s.suggestRow}>
                <select value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('bots.desk.toWho')}>
                  <option value="">{t('bots.desk.toTeam')}</option>
                  {roster.map((a) => <option key={a.agentName} value={a.agentName}>{agentLabel(a)}</option>)}
                </select>
                <button type="submit" className={`${s.pill} ${s.pillGo}`} disabled={!text.trim() || busy === 'new'}><Send size={14} />{t('bots.desk.suggest')}</button>
              </div>
            </form>
            {board.fromBosses.map(card)}
          </div>
        </div>
        {(board.accepted > 0 || board.declined > 0) && <div className={s.meta} style={{ marginTop: 12 }}>{t('bots.desk.tally', { yes: board.accepted, no: board.declined })}</div>}
      </section>
    </>
  );
}
