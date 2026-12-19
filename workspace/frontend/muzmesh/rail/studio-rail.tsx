'use client';
import * as React from 'react';
import {
  Bot, BookOpen, ChevronRight, Ellipsis, ListChecks, MoreHorizontal, Plus, Search, SquarePen, Sun, Users,
} from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { dmSessionId, myAddress } from '@/lib/dm';
import { agentLabel } from '@/lib/helpers';
import { useT } from '@/lib/i18n';
import { useWorkspace } from '@/lib/workspace-context';
import type { WorkspaceAgent } from '@/lib/types';
import { BotIcon, ICON_LABELS } from '../bots/bot-icon';
import { JOB_ICONS, sortBots, type JobIcon } from '../bots/jobs';
import { useDirectory } from '../bots/directory';
import { companyGroups, moreItems, type CompanyId } from './groups';
import { useNeedsYouCount } from './needs-you';
import { isWorkMode, lastWorkMode, WORK_MODES } from './work';
import { addSection, moveAgent, toggleSection, UNSORTED } from './sections';
import s from './studio-rail.module.css';

/** The id the shell's CSS is scoped under (beats the app-wide reset). */
export const STUDIO_SHELL_ID = 'mm-shell';

interface Item { mode: string; label: string; icon: React.ReactNode; count?: number }

const COMPANY_ICON: Record<CompanyId | 'more', React.ReactNode> = { team: <Users />, playbook: <BookOpen />, more: <Ellipsis /> };

const n = (count?: number) => (count && count > 99 ? '99+' : String(count ?? ''));

/** An expanding region that animates its height (0fr → 1fr). */
function Reveal({ open, children, id }: { open: boolean; children: React.ReactNode; id?: string }) {
  return (
    <div id={id} className={s.reveal} data-open={open} inert={!open || undefined}>
      <div className={s.revealInner}>{children}</div>
    </div>
  );
}

/** Above this many bots, departments start folded (a department with a bot waiting stays open). */
const FOLD_AT = 12;
/** Needs you shows at most this many bots; the rest are counted and linked to Today. */
const NEEDS_SHOWN = 3;

/**
 * The sidebar (workspace brand): what needs me, then the work, then who is
 * working, then where else to go. One white primary button, colour only for
 * bots and meaning. `compact` is the collapsed icon column; `onNavigate`
 * closes the phone drawer after a choice.
 */
export function StudioRail<T extends Item>({ items, activeMode, onOpen, compact = false, onNavigate }: {
  items: T[]; activeMode: string; onOpen: (item: T) => void; compact?: boolean; onNavigate?: () => void;
}) {
  const t = useT();
  const { openView: rawOpenView, openAddAgent, setSelectedAgentName, openMobileDetail, stateOf, iconOf, nameOf,
    sections, unsorted, roster, bots, chat: rawChat, briefTeam: rawBrief } = useDirectory();
  const { currentUser, unreadDmCounts, currentSessionId } = useWorkspace();
  const done = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => { fn(...a); onNavigate?.(); };
  const openView = done(rawOpenView);
  const chat = done(rawChat);
  const briefTeam = done(rawBrief);
  const open = done(onOpen);
  const state = bots.sections;
  const needsYou = useNeedsYouCount();
  const [adding, setAdding] = React.useState(false);
  const [deptName, setDeptName] = React.useState('');
  const [unsortedOpen, setUnsortedOpen] = React.useState(false);
  const [unfolded, setUnfolded] = React.useState<Record<string, boolean>>({});
  const big = roster.length > FOLD_AT;

  const dm = (a: WorkspaceAgent) => dmSessionId(myAddress(currentUser), `openagents:${a.agentName}`);
  const openDept = (id: string | null) => { bots.setOpen(id); openView('ext:departments'); };
  const search = () => { onNavigate?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true, bubbles: true })); };
  const byMode = (mode: string) => items.find((i) => i.mode === mode);
  const chats = byMode('threads');

  // Option A (alignment D1): Today, Chats, Work. Work opens the last of its tabs used.
  const work = [
    { key: 'today', label: t('rail.today'), icon: <Sun />, count: needsYou, active: activeMode === 'ext:home', run: () => openView('ext:home') },
    chats && { key: 'threads', label: t('studio.chats'), icon: chats.icon, count: chats.count, active: activeMode === 'threads', run: () => open(chats) },
    { key: 'work', label: t('work.title'), icon: <ListChecks />, active: isWorkMode(activeMode),
      run: () => { const i = byMode(lastWorkMode()) ?? byMode('issues'); if (i) open(i); } },
  ].filter(Boolean) as { key: string; label: string; icon: React.ReactNode; count?: number; active: boolean; run: () => void }[];
  const workModes = new Set<string>(['ext:home', 'threads', ...WORK_MODES]);
  // Manage agents sits under Team; the studio rail has no other way in (the upstream rail's button is hidden).
  const withConnect = [...items, { mode: 'connect', label: t('nav.manageAgents'), icon: <Bot /> } as T];

  const waiting = sortBots(roster.filter((a) => stateOf(a) === 'needs-yes'), stateOf);
  const managerOf = (id: string) => bots.leads[id]?.manager;

  const stateText = (a: WorkspaceAgent) => {
    const st = stateOf(a);
    const unread = unreadDmCounts[dm(a)] ?? 0;
    if (st === 'needs-yes') return <span className={s.state} data-hot>{t('rail.waiting')}</span>;
    if (unread > 0) return <span className={s.num}>{n(unread)}</span>;
    if (st === 'working') return <span className={s.state} data-live>{t('rail.working')}</span>;
    return null;
  };

  const botRow = (a: WorkspaceAgent, lead = false) => {
    const st = stateOf(a);
    const active = activeMode === 'threads' && currentSessionId === dm(a);
    return (
      <li key={a.agentName} className={s.botRow} data-active={active}>
        <button type="button" className={s.botMain} onClick={() => chat(a)} title={agentLabel(a)}
          aria-label={[agentLabel(a), lead ? t('rail.lead') : '', st === 'needs-yes' ? t('rail.waiting') : st === 'working' ? t('rail.working') : st === 'offline' ? t('rail.offline') : ''].filter(Boolean).join(', ')}
          data-offline={st === 'offline'}>
          <BotIcon icon={iconOf(a)} state={st} size={22} />
          <span className={s.botName}>{agentLabel(a)}{lead && <span className={s.lead}> · {t('rail.lead')}</span>}</span>
          {stateText(a)}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={s.rowMenu} aria-label={t('rail.agentMenu', { name: agentLabel(a) })}><MoreHorizontal /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start">
            <DropdownMenuItem onSelect={() => chat(a)}>{t('bots.chat')}</DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{t('bots.changeIcon')}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {JOB_ICONS.map((icon: JobIcon) => (
                  <DropdownMenuItem key={icon} onSelect={() => bots.setIcon(a.agentName, icon)}>
                    <BotIcon icon={icon} state="ready" size={18} />{ICON_LABELS[icon]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{t('rail.moveTo')}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {state.sections.map((sec) => (
                  <DropdownMenuItem key={sec.id} disabled={state.assign[a.agentName] === sec.id} onSelect={() => bots.setSections(moveAgent(state, a.agentName, sec.id))}>{nameOf(sec)}</DropdownMenuItem>
                ))}
                <DropdownMenuItem disabled={!state.assign[a.agentName]} onSelect={() => bots.setSections(moveAgent(state, a.agentName, UNSORTED))}>{t('rail.unsorted')}</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => { setSelectedAgentName(a.agentName); openMobileDetail(); onNavigate?.(); }}>{t('rail.agentSettings')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    );
  };

  const summary = (list: WorkspaceAgent[]) => {
    const needs = list.filter((a) => stateOf(a) === 'needs-yes').length;
    const working = list.filter((a) => stateOf(a) === 'working').length;
    if (needs) return { text: t('studio.needs', { count: needs }), hot: true, needs };
    if (working) return { text: t('studio.working', { count: working }), live: true, needs };
    return { text: list.length ? String(list.length) : '', needs };
  };

  const dept = (id: string, label: string, list: WorkspaceAgent[], savedOpen: boolean, toggle: () => void) => {
    const sum = summary(list);
    const lead = list.find((a) => a.agentName === managerOf(id));
    const rest = sortBots(list.filter((a) => a !== lead), stateOf);
    const isOpen = big ? unfolded[id] ?? sum.needs > 0 : savedOpen;
    const flip = big ? () => setUnfolded((u) => ({ ...u, [id]: !isOpen })) : toggle;
    const panelId = `mm-dept-${id}`;
    return (
      <li key={id} className={s.dept}>
        <div className={s.deptHead} data-active={activeMode === 'ext:departments' && bots.open === id}>
          <button type="button" className={s.expand} onClick={flip} aria-expanded={isOpen} aria-controls={panelId} aria-label={t('rail.toggleDept', { name: label })}>
            <ChevronRight className={s.chev} />
          </button>
          <button type="button" className={s.destination} onClick={() => openDept(id)} title={label}>
            <span className={s.deptName}>{label}</span>
            <span className={s.deptSum} data-hot={!!sum.hot} data-live={!!sum.live}>{sum.text}</span>
          </button>
        </div>
        <Reveal open={isOpen} id={panelId}>
          <ul className={s.bots}>
            {lead && botRow(lead, true)}
            {rest.map((a) => botRow(a))}
            {!list.length && <li className={s.cardFoot}>
              <button type="button" onClick={() => openDept(id)}><Plus />{t('bots.addTo', { name: label })}</button>
            </li>}
          </ul>
        </Reveal>
      </li>
    );
  };

  const groups = [
    ...companyGroups(withConnect).map((g) => ({ id: g.id as CompanyId | 'more', label: t(`rail.${g.id}`), items: g.items })),
    { id: 'more' as const, label: t('rail.more'), items: moreItems(items).filter((i) => !workModes.has(i.mode) && i.mode !== 'ext:project-demo') },
  ].filter((g) => g.items.length > 0);
  const activeGroup = groups.find((g) => g.items.some((i) => i.mode === activeMode))?.id;
  const [openGroup, setOpenGroup] = React.useState<string | undefined>(activeGroup);
  React.useEffect(() => { if (activeGroup) setOpenGroup(activeGroup); }, [activeGroup]);

  const addMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={s.iconBtn} aria-label={t('studio.add')} title={t('studio.add')}><Plus /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start">
        <DropdownMenuLabel>{t('studio.add')}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={openAddAgent}>{t('studio.addBot')}</DropdownMenuItem>
        {!compact && <DropdownMenuItem onSelect={() => setAdding(true)}>{t('studio.addDept')}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (compact) {
    const teams = [...sections.map(({ section, agents: list }) => ({ id: section.id, label: nameOf(section), list })),
      ...(unsorted.length ? [{ id: UNSORTED, label: t('studio.unassigned'), list: unsorted }] : [])];
    return (
      <nav className={s.rail} id={STUDIO_SHELL_ID} data-compact aria-label={t('nav.navigation')}>
        <button type="button" className={s.brief} onClick={briefTeam} aria-label={t('rail.newTask')} title={t('rail.newTask')}><SquarePen /></button>
        <button type="button" onClick={search} aria-label={t('studio.search')} title={`${t('studio.search')} (⌘K)`}><Search /></button>
        <ul className={s.nav}>
          {work.map((w) => (
            <li key={w.key}>
              <button type="button" onClick={w.run} data-active={w.active} aria-current={w.active ? 'page' : undefined}
                aria-label={w.count ? (w.key === 'today' ? `${w.label}, ${t('studio.needs', { count: w.count })}` : t('nav.unreadCount', { count: w.count }).replace(/^/, `${w.label}, `)) : w.label} title={w.label}>
                {w.icon}{!!w.count && <span className={s.dot} data-quiet={w.key !== 'today'} aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
        <hr className={s.rule} />
        <ul className={s.nav} aria-label={t('rail.departments')}>
          {teams.map(({ id, label, list }) => {
            const face = list.find((a) => a.agentName === managerOf(id)) ?? sortBots(list, stateOf)[0];
            const needs = list.some((a) => stateOf(a) === 'needs-yes');
            const name = needs ? t('rail.needsDot', { name: label }) : label;
            return (
              <li key={id}>
                <button type="button" onClick={() => openDept(id)} aria-label={name} title={name}
                  data-active={activeMode === 'ext:departments' && bots.open === id}>
                  {face ? <BotIcon icon={iconOf(face)} state={stateOf(face)} size={22} /> : <Users />}
                  {needs && <span className={s.dot} aria-hidden />}
                </button>
              </li>
            );
          })}
          <li>{addMenu}</li>
        </ul>
        <hr className={s.rule} />
        <ul className={s.nav}>
          {groups.map((g) => (
            <li key={g.id}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label={g.label} title={g.label} data-active={g.items.some((i) => i.mode === activeMode)}>
                    {COMPANY_ICON[g.id]}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="right" align="start">
                  <DropdownMenuLabel>{g.label}</DropdownMenuLabel>
                  {g.items.map((i) => <DropdownMenuItem key={i.mode} onSelect={() => open(i)}>{i.icon}{i.label}</DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      </nav>
    );
  }

  return (
    <nav className={s.rail} id={STUDIO_SHELL_ID} aria-label={t('nav.navigation')}>
      <button type="button" className={s.search} onClick={search}>
        <Search /><span>{t('studio.search')}</span><kbd>⌘K</kbd>
      </button>
      <button type="button" className={s.brief} onClick={briefTeam}><SquarePen />{t('rail.newTask')}</button>

      {waiting.length > 0 && <section className={s.needs} aria-label={t('rail.needsYou')}>
        <h2 className={s.caption}><span className={s.captionText} data-hot>{t('rail.needsYou')}</span></h2>
        <ul className={s.bots} data-flat>
          {waiting.slice(0, NEEDS_SHOWN).map((a) => (
            <li key={a.agentName} className={s.botRow}>
              <button type="button" className={s.botMain} onClick={() => chat(a)} title={agentLabel(a)} aria-label={`${agentLabel(a)}, ${t('rail.waiting')}`}>
                <BotIcon icon={iconOf(a)} state="needs-yes" size={22} />
                <span className={s.botName}>{agentLabel(a)}</span>
                <span className={s.state} data-hot>{t('rail.waiting')}</span>
              </button>
            </li>
          ))}
          {waiting.length > NEEDS_SHOWN && <li>
            <button type="button" className={s.more} onClick={() => openView('ext:home')}>{t('rail.moreWaiting', { count: waiting.length - NEEDS_SHOWN })}</button>
          </li>}
        </ul>
      </section>}

      <ul className={s.nav}>
        {work.map((w) => (
          <li key={w.key}>
            <button type="button" className={s.navItem} onClick={w.run} data-active={w.active} aria-current={w.active ? 'page' : undefined}>
              {w.icon}<span className={s.navLabel}>{w.label}</span>
              {!!w.count && <span className={s.num} data-hot={w.key === 'today'}>{n(w.count)}</span>}
            </button>
          </li>
        ))}
      </ul>

      <div className={s.caption}>
        <button type="button" className={s.captionLink} onClick={() => openDept(null)} data-active={activeMode === 'ext:departments' && !bots.open}>{t('rail.departments')}</button>
        {addMenu}
      </div>
      {adding && (
        <form className={s.addForm} onSubmit={(e) => { e.preventDefault(); bots.setSections(addSection(state, deptName)); setDeptName(''); setAdding(false); }}>
          <input autoFocus value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder={t('rail.sectionName')} aria-label={t('rail.sectionName')}
            onBlur={() => { if (!deptName.trim()) setAdding(false); }} onKeyDown={(e) => { if (e.key === 'Escape') { setDeptName(''); setAdding(false); } }} />
        </form>
      )}
      <ul className={s.cards}>
        {sections.map(({ section, agents: list }) =>
          dept(section.id, nameOf(section), list, !section.collapsed, () => bots.setSections(toggleSection(state, section.id))))}
        {unsorted.length > 0 && dept(UNSORTED, t('studio.unassigned'), unsorted, unsortedOpen, () => setUnsortedOpen((o) => !o))}
      </ul>

      <div className={s.caption}><span className={s.captionText}>{t('rail.company')}</span></div>
      <ul className={s.company}>
        {groups.map((g) => {
          const isOpen = openGroup === g.id;
          const current = g.items.find((i) => i.mode === activeMode);
          return (
            <li key={g.id} data-tour={`rail-group-${g.id}`}>
              <button type="button" className={s.group} data-active={!!current} aria-expanded={isOpen} aria-controls={`mm-group-${g.id}`}
                onClick={() => setOpenGroup(isOpen ? undefined : g.id)}>
                <span className={s.groupIcon}>{COMPANY_ICON[g.id]}</span>
                <span className={s.groupLabel}>{g.label}</span>
                {!isOpen && current && <span className={s.groupCurrent}>{current.label}</span>}
                <ChevronRight className={s.chev} />
              </button>
              <Reveal open={isOpen} id={`mm-group-${g.id}`}>
                <ul className={s.sub}>
                  {g.items.map((i) => (
                    <li key={i.mode}>
                      <button type="button" className={s.subItem} data-active={i.mode === activeMode} aria-current={i.mode === activeMode ? 'page' : undefined} onClick={() => open(i)}>
                        {i.icon}<span>{i.label}</span>{!!i.count && <span className={s.num}>{n(i.count)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </Reveal>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
