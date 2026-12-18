'use client';
import * as React from 'react';
import { Inter_Tight, JetBrains_Mono } from 'next/font/google';
import { MoreHorizontal, Plus } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useLayout } from '@/components/layout/layout-context';
import { useAgentAvailability } from '@/hooks/use-agent-availability';
import { dmSessionId, myAddress } from '@/lib/dm';
import { agentLabel } from '@/lib/helpers';
import { useT } from '@/lib/i18n';
import { sidebarAgents } from '@/lib/sidebar-agents';
import { useWorkspace } from '@/lib/workspace-context';
import type { WorkspaceAgent } from '@/lib/types';
import { arrange, isDepartment, moveAgent, UNSORTED, type Section } from '../rail/sections';
import { BotIcon, ICON_COMPONENTS, ICON_LABELS } from './bot-icon';
import { botState, guessIcon, JOB_ICONS, jobLine, sortBots, type BotState } from './jobs';
import { useBots } from './store';
import s from './bots.module.css';

const sans = Inter_Tight({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--mm-font-sans' });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--mm-font-mono' });

/**
 * Departments: each department's team of bots, Grok Bot style. Every bot
 * has a job icon, a job name, a line on what it does and a live status;
 * Chat opens its conversation, Review opens what it is waiting on.
 */
export function DepartmentsView() {
  const t = useT();
  const { openView, openAddAgent, setSelectedAgentName, setThreadFilter, openMobileDetail } = useLayout();
  const { workspace, agents, currentUser, setCurrentSessionId } = useWorkspace();
  const availabilityOf = useAgentAvailability();
  const bots = useBots(workspace?.workspaceId || '');
  const roster = sidebarAgents(agents, currentUser.id);
  const { sections, unsorted } = arrange(bots.sections, roster);
  const stateOf = (a: WorkspaceAgent): BotState => botState(availabilityOf(a));
  const iconOf = (a: WorkspaceAgent) => bots.icons[a.agentName] ?? guessIcon(a, bots.sections.assign[a.agentName]);
  const nameOf = (sec: Section) => (isDepartment(sec.id) ? t(`rail.dept.${sec.id}`) : sec.name);

  const groups = [
    ...sections.filter(({ section, agents: list }) => isDepartment(section.id) || list.length > 0)
      .map(({ section, agents: list }) => ({ id: section.id, name: nameOf(section), list })),
    ...(unsorted.length ? [{ id: UNSORTED, name: t('rail.unsorted'), list: unsorted }] : []),
  ];
  const shown = bots.open ? groups.filter((g) => g.id === bots.open) : groups;
  const count = (list: WorkspaceAgent[], st: BotState) => list.filter((a) => stateOf(a) === st).length;

  const chat = (a: WorkspaceAgent) => {
    setSelectedAgentName(null);
    setCurrentSessionId(dmSessionId(myAddress(currentUser), `openagents:${a.agentName}`));
    openView('threads'); setThreadFilter('all'); openMobileDetail();
  };
  const settings = (a: WorkspaceAgent) => { setSelectedAgentName(a.agentName); openMobileDetail(); };

  const stateText: Record<BotState, string> = {
    working: t('bots.state.working'), 'needs-yes': t('bots.state.needsYes'), ready: t('bots.state.ready'),
    checking: t('bots.state.checking'), offline: t('bots.state.offline'),
  };

  const card = (a: WorkspaceAgent) => {
    const st = stateOf(a); const icon = iconOf(a); const line = jobLine(a);
    return (
      <article key={a.agentName} className={s.card} data-state={st}>
        <div className={s.cardTop}>
          <BotIcon icon={icon} size={44} className="rounded-[9px]" />
          <div className={s.who}>
            <div className={s.name} title={agentLabel(a)}>{agentLabel(a)}</div>
            <span className={s.micro}>{ICON_LABELS[icon]}</span>
          </div>
        </div>
        <span className={s.state}><span className={s.dot} data-state={st} />{stateText[st]}</span>
        <p className={s.job} data-empty={!line}>{line ?? t('bots.noJob')}</p>
        <div className={s.actions}>
          {st === 'needs-yes'
            ? <button type="button" className={s.light} onClick={() => chat(a)}>{t('bots.review')}</button>
            : <button type="button" className={s.ghost} onClick={() => chat(a)}>{t('bots.chat')}</button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={s.icon} aria-label={t('rail.agentMenu', { name: agentLabel(a) })}><MoreHorizontal size={16} /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t('bots.changeIcon')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {JOB_ICONS.map((j) => { const I = ICON_COMPONENTS[j]; return (
                    <DropdownMenuItem key={j} disabled={j === icon} onSelect={() => bots.setIcon(a.agentName, j)}><I />{ICON_LABELS[j]}</DropdownMenuItem>
                  ); })}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t('rail.moveTo')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {bots.sections.sections.map((sec) => (
                    <DropdownMenuItem key={sec.id} disabled={bots.sections.assign[a.agentName] === sec.id}
                      onSelect={() => bots.setSections(moveAgent(bots.sections, a.agentName, sec.id))}>{nameOf(sec)}</DropdownMenuItem>
                  ))}
                  <DropdownMenuItem disabled={!bots.sections.assign[a.agentName]} onSelect={() => bots.setSections(moveAgent(bots.sections, a.agentName, UNSORTED))}>{t('rail.unsorted')}</DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="sr-only">{agentLabel(a)}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => settings(a)}>{t('rail.agentSettings')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </article>
    );
  };

  return (
    <div id="mm-bots" className={`${s.mm} ${sans.variable} ${mono.variable}`}>
      <div className={s.wrap}>
        <div className={s.top}>
          <div>
            <span className={s.label}>{t('rail.departments')}</span>
            <h1 className={s.h}><span className={s.dim}>{t('bots.titleSetup')} </span>{t('bots.titlePayoff')}</h1>
            <div className={s.summary}>
              {t('bots.count', { count: roster.length })} · {t('bots.summary', { working: count(roster, 'working'), waiting: count(roster, 'needs-yes') })}
            </div>
          </div>
          <button type="button" className={s.btn} onClick={openAddAgent}><Plus size={16} />{t('bots.add')}</button>
        </div>

        <div className={s.chips} role="group" aria-label={t('rail.departments')}>
          <button type="button" className={s.chip} aria-pressed={!bots.open} onClick={() => bots.setOpen(null)}>
            {t('bots.all')}<span className={s.count}>{roster.length}</span>
          </button>
          {groups.map((g) => (
            <button key={g.id} type="button" className={s.chip} aria-pressed={bots.open === g.id} onClick={() => bots.setOpen(g.id)}>
              {g.name}<span className={s.count}>{g.list.length}</span>
            </button>
          ))}
        </div>

        {roster.length === 0 && (
          <section className={s.dept}><p className={s.empty}>{t('bots.none')}</p></section>
        )}

        {roster.length > 0 && shown.map((g) => (
          <section key={g.id} className={s.dept} aria-label={g.name}>
            <div className={s.deptHead}>
              <span className={s.deptName}>{g.name}</span>
              <span className={s.summary}>{t('bots.count', { count: g.list.length })} · {t('bots.summary', { working: count(g.list, 'working'), waiting: count(g.list, 'needs-yes') })}</span>
            </div>
            <div className={s.grid}>
              {sortBots(g.list, stateOf).map(card)}
              {g.id !== UNSORTED && (
                <button type="button" className={s.add} onClick={() => (unsorted.length ? bots.setOpen(UNSORTED) : openAddAgent())}>
                  <Plus size={18} />
                  {g.list.length === 0 ? t('bots.emptyDept', { name: g.name }) : t('bots.addTo', { name: g.name })}
                  <span className={s.micro}>{unsorted.length ? t('bots.fromUnsorted', { count: unsorted.length }) : t('bots.addHint')}</span>
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
