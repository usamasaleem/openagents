'use client';
import * as React from 'react';
import { ChevronLeft, Hand, Lightbulb, Link2, MessageSquare, Plus, Send, Sparkles } from 'lucide-react';
import { workspaceApi } from '@/lib/api';
import { agentLabel } from '@/lib/helpers';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import type { WorkspaceAgent } from '@/lib/types';
import { BotIcon } from './bot-icon';
import { IDEA, acceptLabels, advise, ideaBoard, type Idea } from './ideas';
import { needsAttention, byUrgency } from '../promises/promise';
import type { Unit } from './org';
import type { useCrew } from './crew-view';
import type { useDirectory } from './directory';
import s from './home.module.css';

type Crew = ReturnType<typeof useCrew>;
type Directory = ReturnType<typeof useDirectory>;

const SEL = 'mm:team:sel';

/**
 * Team home, a directory (TasteSkill 2.6): the team on the left, the work on
 * the right. It opens on what needs you; picking a bot shows its record in
 * place. The choice survives a reload, and on phones list and record toggle.
 */
export function TeamHome({ units, loose, crew, directory, renderBot }: {
  units: Unit<WorkspaceAgent>[]; loose: WorkspaceAgent[]; crew: Crew; directory: Directory; renderBot: (a: WorkspaceAgent) => React.ReactNode;
}) {
  const { t, roster, iconOf, stateOf, openAddAgent } = directory;
  const [sel, setSelRaw] = React.useState<string>('needs');
  const [showRecord, setShowRecord] = React.useState(false);
  const listRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => { try { const v = sessionStorage.getItem(SEL); if (v) setSelRaw(v); } catch { /* private mode */ } }, []);
  const setSel = (v: string) => { setSelRaw(v); setShowRecord(true); try { sessionStorage.setItem(SEL, v); } catch { /* private mode */ } };
  const back = () => { setShowRecord(false); requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus()); };
  const bot = sel === 'needs' ? null : roster.find((a) => a.agentName === sel) ?? null;
  const groups = [...units.filter((u) => u.manager || u.team.length), ...(loose.length ? [{ id: 'loose', name: t('rail.unsorted'), manager: null, team: loose }] : [])];
  const waiting = roster.filter((a) => stateOf(a) === 'needs-yes').length + crew.promises.filter(needsAttention).length;

  const state = (a: WorkspaceAgent) => {
    const st = stateOf(a);
    return st === 'needs-yes' ? t('bots.state.needsYes') : st === 'working' ? t('bots.state.working') : st === 'offline' ? t('bots.state.offline') : '';
  };
  const row = (a: WorkspaceAgent, lead?: boolean) => (
    <button key={a.agentName} type="button" className={s.who} aria-current={sel === a.agentName} onClick={() => setSel(a.agentName)}>
      <BotIcon icon={iconOf(a)} state={stateOf(a)} size={28} />
      <span className={s.whoName}>{agentLabel(a)}{lead && <small>{t('bots.home.lead')}</small>}</span>
      <span className={s.whoState} data-state={stateOf(a)}>{state(a)}</span>
    </button>
  );

  return (
    <div className={s.dir} data-pane={showRecord ? 'record' : 'list'}>
      <nav ref={listRef} className={s.side} aria-label={t('bots.home.team')}>
        <button type="button" className={s.who} aria-current={sel === 'needs'} onClick={() => setSel('needs')}>
          <span className={s.whoIcon}><Hand size={15} /></span>
          <span className={s.whoName}>{t('bots.home.needs')}</span>
          <span className={s.whoState} data-state={waiting ? 'needs-yes' : ''}>{waiting || ''}</span>
        </button>
        {groups.map((g) => (
          <div key={g.id} className={s.dept}>
            <h3 className={s.deptName}>{g.name}</h3>
            {g.manager && row(g.manager, true)}
            {g.team.map((a) => row(a))}
          </div>
        ))}
        <button type="button" className={s.addRow} onClick={openAddAgent}><Plus size={15} />{t('bots.add')}</button>
      </nav>
      <div className={s.main}>
        <button type="button" className={s.back} onClick={back}><ChevronLeft size={16} />{t('bots.home.team')}</button>
        {bot ? <div key={bot.agentName} className={s.enter}>{renderBot(bot)}</div> : (
          <div className={s.enter}>
            <NeedsYou crew={crew} directory={directory} />
            <Recent directory={directory} />
          </div>
        )}
      </div>
    </div>
  );
}

interface Need { key: string; kind: 'yes' | 'risk' | 'idea' | 'tip'; title: string; sub: string; icon: React.ReactNode; actions: { label: string; go?: boolean; run: () => void }[] }

function NeedsYou({ crew, directory }: { crew: Crew; directory: Directory }) {
  const { t, roster, stateOf, iconOf, chat, openView, setSelectedAgentName, openMobileDetail } = directory;
  const { currentUser } = useWorkspace();
  const me = { source: `human:${currentUser.id}`, source_name: currentUser.name };
  const [busy, setBusy] = React.useState<string | null>(null);
  const [suggesting, setSuggesting] = React.useState(false);
  const [text, setText] = React.useState('');
  const [to, setTo] = React.useState('');
  const botOf = (name: string | null) => (name ? roster.find((a) => a.agentName === name) ?? null : null);

  const decide = async (idea: Idea, yes: boolean) => {
    setBusy(idea.issue.id);
    try {
      await workspaceApi.updateIssue(idea.issue.id, yes ? { labels: acceptLabels(idea.issue.labels), ...me } : { status: 'closed', ...me });
      crew.reload();
    } finally { setBusy(null); }
  };
  const suggest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy('new');
    try {
      const made = await workspaceApi.createIssue({ title: text.trim(), description: '', ...me });
      await workspaceApi.updateIssue(made.id, { labels: [IDEA, ...(to ? [`to:${to}`] : [])], ...me });
      setText(''); setTo(''); setSuggesting(false); crew.reload();
    } finally { setBusy(null); }
  };

  const needs: Need[] = [];
  for (const a of roster.filter((x) => stateOf(x) === 'needs-yes')) {
    needs.push({ key: `yes:${a.agentName}`, kind: 'yes', icon: <BotIcon icon={iconOf(a)} size={28} />, title: t('bots.askTitle', { name: agentLabel(a) }), sub: t('bots.home.yesSub'),
      actions: [{ label: t('bots.review'), go: true, run: () => chat(a) }] });
  }
  for (const p of crew.promises.filter(needsAttention).sort(byUrgency).slice(0, 3)) {
    needs.push({ key: `risk:${p.issue.id}`, kind: 'risk', icon: <Link2 size={16} />, title: p.issue.title, sub: t(`promises.state.${p.state}` as 'promises.state.late') + (p.forWhom ? ` · ${t('promises.to', { name: p.forWhom })}` : ''),
      actions: [{ label: t('promises.open'), run: () => openView('ext:promises') }] });
  }
  for (const idea of ideaBoard(crew.issues).fromBots.slice(0, 3)) {
    const bot = botOf(idea.fromBot);
    needs.push({ key: `idea:${idea.issue.id}`, kind: 'idea', icon: bot ? <BotIcon icon={iconOf(bot)} size={28} /> : <Lightbulb size={16} />, title: idea.issue.title,
      sub: [t('bots.home.ideaFrom', { name: bot ? agentLabel(bot) : idea.fromName }), idea.why].filter(Boolean).join(' · '),
      actions: [
        { label: t('bots.desk.yes'), go: true, run: () => { if (busy !== idea.issue.id) void decide(idea, true); } },
        { label: t('bots.desk.notNow'), run: () => { if (busy !== idea.issue.id) void decide(idea, false); } },
      ] });
  }
  const tips = advise(
    roster.map((a) => ({ agentName: a.agentName, label: agentLabel(a), ownerEmail: a.ownerEmail, description: a.description ?? a.purpose, state: stateOf(a), work: crew.work(a) })),
    crew.promises, crew.rules.length,
  ).filter((x) => x.kind !== 'atRisk').slice(0, 2);
  for (const tip of tips) {
    const bot = botOf(tip.agent ?? null);
    const key = `bots.desk.advice.${tip.kind}` as const;
    const vars = { count: tip.count, name: tip.name ?? '', detail: tip.detail ?? '' };
    needs.push({ key: `tip:${tip.kind}`, kind: 'tip', icon: <Sparkles size={16} />, title: t(`${key}.title` as 'bots.desk.advice.noRules.title', vars), sub: t(`${key}.body` as 'bots.desk.advice.noRules.body', vars),
      actions: bot ? [{ label: t('bots.desk.openBot', { name: tip.name ?? '' }), run: () => { setSelectedAgentName(bot.agentName); openMobileDetail(); } }] : [] });
  }

  return (
    <section className={s.zone} aria-label={t('bots.home.needs')}>
      <div className={s.zoneHead}>
        <span className={s.zoneTitle}><Hand size={14} />{t('bots.home.needs')}</span>
        <button type="button" className={s.link} onClick={() => setSuggesting((v) => !v)}><Lightbulb size={14} />{t('bots.desk.suggest')}</button>
      </div>
      {suggesting && (
        <form className={s.suggest} onSubmit={suggest}>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('bots.desk.placeholder')} maxLength={200} aria-label={t('bots.desk.placeholder')} />
          <select value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('bots.desk.toWho')}>
            <option value="">{t('bots.desk.toTeam')}</option>
            {roster.map((a) => <option key={a.agentName} value={a.agentName}>{agentLabel(a)}</option>)}
          </select>
          <button type="submit" className={s.go} disabled={!text.trim() || busy === 'new'}><Send size={14} /></button>
        </form>
      )}
      {needs.length === 0 ? <p className={s.calm}>{t('bots.home.nothing')}</p> : (
        <div className={s.list}>
          {needs.map((n) => (
            <div key={n.key} className={s.item} data-kind={n.kind}>
              <span className={s.itemIcon}>{n.icon}</span>
              <span className={s.itemText}><strong>{n.title}</strong><span>{n.sub}</span></span>
              <span className={s.actions}>
                {n.actions.map((x) => <button key={x.label} type="button" className={x.go ? s.go : s.ghost} onClick={x.run}>{x.label}</button>)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Recent({ directory }: { directory: Directory }) {
  const { t, roster, iconOf, stateOf, openView } = directory;
  const { sessions, setCurrentSessionId } = useWorkspace();
  const { setThreadFilter, openMobileDetail } = useLayout();
  const busy = new Set(roster.flatMap((a) => a.busyChannels ?? []));
  const list = sessions
    .filter((x) => !x.sessionId.startsWith('dm:') && x.status !== 'archived')
    .sort((a, b) => Number(busy.has(b.sessionId)) - Number(busy.has(a.sessionId)) || (b.completionAt ?? Date.parse(b.createdAt ?? '') ?? 0) - (a.completionAt ?? Date.parse(a.createdAt ?? '') ?? 0))
    .slice(0, 6);
  const open = (id: string) => { setCurrentSessionId(id); openView('threads'); setThreadFilter('all'); openMobileDetail(); };
  return (
    <section className={s.zone} aria-label={t('bots.home.recent')}>
      <div className={s.zoneHead}><span className={s.zoneTitle}><MessageSquare size={14} />{t('bots.home.recent')}</span></div>
      {list.length === 0 ? <p className={s.calm}>{t('bots.home.noRecent')}</p> : (
        <div className={s.list}>
          {list.map((x) => {
            const bots = roster.filter((a) => x.participants?.includes(a.agentName));
            const working = busy.has(x.sessionId);
            return (
              <button key={x.sessionId} type="button" className={s.item} onClick={() => open(x.sessionId)}>
                <span className={s.itemIcon}>{bots[0] ? <BotIcon icon={iconOf(bots[0])} state={stateOf(bots[0])} size={28} /> : <MessageSquare size={16} />}</span>
                <span className={s.itemText}><strong>{x.title || t('bots.home.untitled')}</strong><span>{bots.map(agentLabel).join(', ') || t('bots.home.people')}</span></span>
                <span className={s.when} data-working={working}>{working ? t('bots.state.working') : ''}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
