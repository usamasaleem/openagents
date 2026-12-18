'use client';
import * as React from 'react';
import { Clock, MoreHorizontal, Plus } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub,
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
import { BotIcon, ICON_COMPONENTS, ICON_LABELS, JOB_COLORS } from './bot-icon';
import { botState, guessIcon, JOB_ICONS, jobLine, sortBots, type BotState, type JobIcon } from './jobs';
import { useBots } from './store';
import s from './bots.module.css';

/** Glow behind each department's panel. */
const TINT: Record<string, string> = { sales: JOB_COLORS.sales[1], marketing: JOB_COLORS.marketer[1], design: JOB_COLORS.designer[1], dev: JOB_COLORS.builder[1] };

function ago(iso: string | null): string | null {
  if (!iso) return null;
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(mins) || mins < 1) return null;
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
}

/**
 * Departments (experiment, after Moonstone): each department is a panel
 * with its team of bots as glossy stones, then what each one is doing.
 * Anything waiting on a yes floats to the top as a card.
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
  const iconOf = (a: WorkspaceAgent): JobIcon => bots.icons[a.agentName] ?? guessIcon(a, bots.sections.assign[a.agentName]);
  const nameOf = (sec: Section) => (isDepartment(sec.id) ? t(`rail.dept.${sec.id}`) : sec.name);

  const groups = [
    ...sections.filter(({ section, agents: list }) => isDepartment(section.id) || list.length > 0)
      .map(({ section, agents: list }) => ({ id: section.id, name: nameOf(section), list })),
    ...(unsorted.length ? [{ id: UNSORTED, name: t('rail.unsorted'), list: unsorted }] : []),
  ];
  const shown = bots.open ? groups.filter((g) => g.id === bots.open) : groups;
  const count = (list: WorkspaceAgent[], st: BotState) => list.filter((a) => stateOf(a) === st).length;
  const waitingBots = shown.flatMap((g) => g.list).filter((a) => stateOf(a) === 'needs-yes');

  const chat = (a: WorkspaceAgent) => {
    setSelectedAgentName(null);
    setCurrentSessionId(dmSessionId(myAddress(currentUser), `openagents:${a.agentName}`));
    openView('threads'); setThreadFilter('all'); openMobileDetail();
  };
  const settings = (a: WorkspaceAgent) => { setSelectedAgentName(a.agentName); openMobileDetail(); };

  const status = (a: WorkspaceAgent) => {
    const st = stateOf(a);
    if (st === 'working') return <span className={s.status} data-state={st}><Clock />{t('bots.state.working')}</span>;
    if (st === 'needs-yes') return <span className={s.status} data-state={st}><span className={s.live} />{t('bots.state.needsYes')}</span>;
    if (st === 'offline') { const when = ago(a.lastHeartbeatAt); return <span className={s.status} data-state={st}>{t('bots.state.offline')}{when ? ` · ${when}` : ''}</span>; }
    return <span className={s.status} data-state={st}>{st === 'ready' ? t('bots.state.ready') : t('bots.state.checking')}</span>;
  };

  const menu = (a: WorkspaceAgent) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={s.more} aria-label={t('rail.agentMenu', { name: agentLabel(a) })}><MoreHorizontal size={16} /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{t('bots.changeIcon')}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {JOB_ICONS.map((j) => { const I = ICON_COMPONENTS[j]; return (
              <DropdownMenuItem key={j} disabled={j === iconOf(a)} onSelect={() => bots.setIcon(a.agentName, j)}>
                <BotIcon icon={j} size={18} /><span className="flex-1">{ICON_LABELS[j]}</span><I className="opacity-50" />
              </DropdownMenuItem>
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
        <DropdownMenuItem onSelect={() => settings(a)}>{t('rail.agentSettings')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div id="mm-bots" className={s.mm}>
      <div className={s.wrap}>
        <div className={s.top}>
          <div>
            <span className={s.eyebrow}><BotIcon icon="assistant" size={18} state="working" />{t('bots.eyebrow', { count: roster.length })}</span>
            <h1 className={s.h}>{t('bots.titleSetup')}<span>{t('bots.titlePayoff')}</span></h1>
            <p className={s.sub}>{t('bots.sub')}</p>
          </div>
          <button type="button" className={s.cta} onClick={openAddAgent}><Plus size={16} />{t('bots.add')}</button>
        </div>

        <div className={s.seg} role="group" aria-label={t('rail.departments')}>
          <button type="button" aria-pressed={!bots.open} onClick={() => bots.setOpen(null)}>{t('bots.all')}<span className={s.n}>{roster.length}</span></button>
          {groups.map((g) => (
            <button key={g.id} type="button" aria-pressed={bots.open === g.id} onClick={() => bots.setOpen(g.id)}>{g.name}<span className={s.n}>{g.list.length}</span></button>
          ))}
        </div>

        {waitingBots.length > 0 && (
          <div className={s.asks}>
            {waitingBots.map((a) => (
              <div key={a.agentName} className={s.ask}>
                <div className={s.askHead}><BotIcon icon={iconOf(a)} size={20} />{t('bots.askHead')}</div>
                <div className={s.askTitle}>{t('bots.askTitle', { name: agentLabel(a) })}</div>
                <div className={s.pills}><button type="button" className={`${s.pill} ${s.pillGo}`} onClick={() => chat(a)}>{t('bots.review')}</button></div>
              </div>
            ))}
          </div>
        )}

        {roster.length === 0 && <p className={s.empty} style={{ marginTop: 32 }}>{t('bots.none')}</p>}

        {roster.length > 0 && shown.map((g) => {
          const list = sortBots(g.list, stateOf);
          return (
            <section key={g.id} className={s.panel} aria-label={g.name} style={{ '--tint': TINT[g.id] ?? JOB_COLORS.assistant[1] } as React.CSSProperties}>
              <div className={s.panelHead}>
                <span className={s.panelName}>{g.name}</span>
                <span className={s.meta}>{[t('bots.count', { count: list.length }), count(list, 'working') ? t('bots.workingN', { count: count(list, 'working') }) : '', count(list, 'needs-yes') ? t('bots.waitingN', { count: count(list, 'needs-yes') }) : ''].filter(Boolean).join(' · ')}</span>
              </div>
              <div className={s.faces}>
                {list.map((a) => (
                  <button key={a.agentName} type="button" className={s.face} onClick={() => chat(a)} title={agentLabel(a)}>
                    <BotIcon icon={iconOf(a)} state={stateOf(a)} size={56} />
                    <span>{agentLabel(a)}</span>
                  </button>
                ))}
                {g.id !== UNSORTED && (
                  <button type="button" className={s.face} onClick={() => (unsorted.length ? bots.setOpen(UNSORTED) : openAddAgent())}>
                    <span className={s.faceAdd}><Plus size={20} /></span><span>{t('bots.addShort')}</span>
                  </button>
                )}
              </div>
              {list.length === 0 ? (
                <p className={s.empty}>{t('bots.emptyDept', { name: g.name })}. {unsorted.length ? t('bots.fromUnsorted', { count: unsorted.length }) : t('bots.addHint')}.</p>
              ) : (
                <>
                  <div className={s.listLabel}>{t('bots.nowLabel')}</div>
                  <div className={s.rows}>
                    {list.map((a) => { const line = jobLine(a); return (
                      <div key={a.agentName} className={s.row}>
                        <BotIcon icon={iconOf(a)} state={stateOf(a)} size={40} badge />
                        <button type="button" className={s.rowMain} onClick={() => chat(a)}>
                          <div className={s.rowName}>{agentLabel(a)}<small>{ICON_LABELS[iconOf(a)]}</small></div>
                          <div className={s.rowLine} data-empty={!line}>{line ?? t('bots.noJob')}</div>
                        </button>
                        {status(a)}
                        {menu(a)}
                      </div>
                    ); })}
                  </div>
                </>
              )}
            </section>
          );
        })}

        <span className={s.tag}>{t('bots.experiment')}</span>
      </div>
    </div>
  );
}
