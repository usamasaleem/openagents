'use client';
import { ProjectQueue } from '../project-work/queue';
import * as React from 'react';
import { Clock, MoreHorizontal, Plus } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { agentLabel } from '@/lib/helpers';
import type { WorkspaceAgent } from '@/lib/types';
import { moveAgent, UNSORTED } from '../rail/sections';
import { BotIcon, ICON_COMPONENTS, ICON_LABELS, JOB_COLORS } from './bot-icon';
import { JOB_ICONS, jobLine, sortBots, type BotState } from './jobs';
import { useDirectory } from './directory';
import { AssignBots } from './assign-bots';
import { Deciders, HouseRules, WorkLine, useCrew } from './crew-view';
import { TeamHome } from './team-home';
import h from './home.module.css';
import { ChainOfCommand, ManagerSlot } from './manager-view';
import { orgChart } from './org';
import { KitBody, KitIcons, KitSheet } from './kit-view';
import s from './bots.module.css';

/** What to say when departments can't be saved to or read from the server. */
const SYNC_MESSAGE = { load: 'bots.mgr.syncLoadError', save: 'bots.mgr.syncError', wipe: 'bots.mgr.syncWipeBlocked', signin: 'bots.mgr.syncSignIn', conflict: 'bots.mgr.syncConflict' } as const;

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
  const directory = useDirectory();
  const crew = useCrew();
  const { t, bots, roster, sections, unsorted, stateOf, iconOf, nameOf, chat, openAddAgent, setSelectedAgentName, openMobileDetail } = directory;
  const groups = [
    ...sections
      .map(({ section, agents: list }) => ({ id: section.id, name: nameOf(section), list })),
    ...(unsorted.length ? [{ id: UNSORTED, name: t('rail.unsorted'), list: unsorted }] : []),
  ];
  const units = orgChart(groups.filter((g) => g.id !== UNSORTED), bots.leads, stateOf);
  const unitOf = (id: string) => units.find((u) => u.id === id);
  const [kitFor, setKitFor] = React.useState<WorkspaceAgent | null>(null);
  const [tab, setTab] = React.useState<'team' | 'org' | 'rules'>('team');
  const unitOfBot = (a: WorkspaceAgent) => units.find((u) => u.manager === a || u.team.includes(a));
  const bossName = (email: string | null) => (email ? crew.people.find((p) => p.email === email.toLowerCase())?.name ?? email.split('@')[0] : null);
  const managerOf = (a: WorkspaceAgent) => { const u = unitOfBot(a); return u && u.manager === a ? t('bots.mgr.managerOf', { name: u.name }) : null; };
  const bossOf = (a: WorkspaceAgent) => bossName(unitOfBot(a)?.boss ?? null);
  const active = groups.find(g => g.id === bots.open);
  const shown = active ? [active] : groups;
  const count = (list: WorkspaceAgent[], st: BotState) => list.filter((a) => stateOf(a) === st).length;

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
        {bots.sections.assign[a.agentName] && (() => { const dept = bots.sections.assign[a.agentName]; const sec = bots.sections.sections.find((x) => x.id === dept); const isMgr = bots.leads[dept]?.manager === a.agentName; return sec ? (
          <DropdownMenuItem onSelect={() => bots.setLead(dept, { manager: isMgr ? null : a.agentName })}>{isMgr ? t('bots.mgr.unmake') : t('bots.mgr.make', { name: nameOf(sec) })}</DropdownMenuItem>
        ) : null; })()}
        <DropdownMenuItem onSelect={() => setKitFor(a)}>{t('bots.kit.see')}</DropdownMenuItem>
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
            <h1 className={s.h}>{t('bots.titleSetup')}<span>{t('bots.titlePayoff')}</span></h1>
          </div>
          <button type="button" className={s.cta} onClick={openAddAgent}><Plus size={16} />{t('bots.add')}</button>
        </div>

        {bots.syncError && <p className={s.empty} role="status">{t(SYNC_MESSAGE[bots.syncError])}</p>}

        <div className={h.tabs} role="tablist" aria-label={t('bots.home.views')}>
          {(['team', 'org', 'rules'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-pressed={tab === k} aria-selected={tab === k} onClick={() => setTab(k)}>{t(`bots.home.tab.${k}`)}</button>
          ))}
        </div>

        {tab === 'team' && <TeamHome units={units} loose={unsorted} crew={crew} directory={directory}
          renderBot={(a) => <KitBody inline agent={a} directory={directory} rules={crew.rules} managerOf={managerOf} bossOf={bossOf}><WorkLine work={crew.work(a)} t={t} /></KitBody>} />}
        {tab === 'rules' && <HouseRules crew={crew} directory={directory} />}
        {tab === 'org' && <>
        <Deciders crew={crew} directory={directory} units={units} />
        <ChainOfCommand units={units} crew={crew} directory={directory} />

        <div className={s.seg} role="group" aria-label={t('rail.departments')}>
          <button type="button" aria-pressed={!active} onClick={() => bots.setOpen(null)}>{t('bots.all')}<span className={s.n}>{roster.length}</span></button>
          {groups.map((g) => (
            <button key={g.id} type="button" aria-pressed={bots.open === g.id} onClick={() => bots.setOpen(g.id)}>{g.name}<span className={s.n}>{g.list.length}</span></button>
          ))}
        </div>

        {active && <ProjectQueue department={active.id} />}
        {roster.length === 0 && <p className={s.empty} style={{ marginTop: 32 }}>{t('bots.none')}</p>}

        {roster.length > 0 && shown.map((g) => {
          const list = sortBots(g.list, stateOf);
          return (
            <section key={g.id} className={s.panel} aria-label={g.name} style={{ '--tint': TINT[g.id] ?? JOB_COLORS.assistant[1] } as React.CSSProperties}>
              <div className={s.panelHead}>
                <span className={s.panelName}>{g.name}</span>
                <span className={s.meta}>{[t('bots.count', { count: list.length }), count(list, 'working') ? t('bots.workingN', { count: count(list, 'working') }) : '', count(list, 'needs-yes') ? t('bots.waitingN', { count: count(list, 'needs-yes') }) : ''].filter(Boolean).join(' · ')}</span>
              </div>
              {unitOf(g.id) && <ManagerSlot unit={unitOf(g.id)!} crew={crew} directory={directory} />}
              <div className={s.faces}>
                {list.filter((a) => a !== unitOf(g.id)?.manager).map((a) => (
                  <button key={a.agentName} type="button" className={s.face} onClick={() => chat(a)} title={agentLabel(a)}>
                    <BotIcon icon={iconOf(a)} state={stateOf(a)} size={56} />
                    <span>{agentLabel(a)}</span>
                  </button>
                ))}
                {g.id !== UNSORTED && (
                  <AssignBots id={g.id} name={g.name} directory={directory} />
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
                          <div className={s.rowName}>{agentLabel(a)}{Object.values(bots.leads).some((l) => l.manager === a.agentName) && <span className={s.mgrTag}>{t('bots.mgr.manager')}</span>}<small>{ICON_LABELS[iconOf(a)]}</small></div>
                          <div className={s.rowLine} data-empty={!line}>{line ?? t('bots.noJob')}</div>
                          <WorkLine work={crew.work(a)} t={t} />
                        </button>
                        <KitIcons agent={a} t={t} onOpen={() => setKitFor(a)} />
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
        </>}

        <KitSheet agent={kitFor} onClose={() => setKitFor(null)} directory={directory} rules={crew.rules}
          managerOf={managerOf} bossOf={bossOf} />
      </div>
    </div>
  );
}
