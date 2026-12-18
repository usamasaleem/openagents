'use client';
import * as React from 'react';
import { ChevronDown, FolderPlus, MoreHorizontal, Plus } from 'lucide-react';
import { useAgentAvailability } from '@/hooks/use-agent-availability';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarGroup, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { WithTooltip } from '@/components/ui/with-tooltip';
import { DmUnreadBadge } from '@/components/layout/dm-unread-badge';
import { UnreadBadge } from '@/components/ui/unread-badge';
import { BotIcon } from '../bots/bot-icon';
import { botState, guessIcon } from '../bots/jobs';
import { useBots } from '../bots/store';
import { useLayout } from '@/components/layout/layout-context';
import { dmSessionId, myAddress } from '@/lib/dm';
import { agentLabel } from '@/lib/helpers';
import { useT } from '@/lib/i18n';
import { sidebarAgents } from '@/lib/sidebar-agents';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/lib/workspace-context';
import type { WorkspaceAgent } from '@/lib/types';
import {
  addSection, arrange, isDepartment, moveAgent, toggleSection, UNSORTED, type Section,
} from './sections';

/** Opens the Departments page on one department (or all of them). */
export const DEPARTMENTS_VIEW = 'ext:departments' as const;

/**
 * Departments: Sales, Marketing, Design, Development (plus any the user
 * adds), each with a needs-you count, expanding to its agents. Kept in this
 * browser until departments are stored on the server (step 4), which is also
 * when people join departments. "Move to" on an agent sorts it.
 * Collapsed, the rail keeps the upstream avatar column.
 */
export function AgentSections() {
  const { openView, openAddAgent, setSelectedAgentName, setThreadFilter, openMobileDetail } = useLayout();
  const { workspace, agents, currentUser, setCurrentSessionId, unreadDmCounts } = useWorkspace();
  const t = useT();
  const availabilityOf = useAgentAvailability();
  const bots = useBots(workspace?.workspaceId || '');
  const state = bots.sections;
  const update = bots.setSections;
  const iconOf = (agent: WorkspaceAgent) => bots.icons[agent.agentName] ?? guessIcon(agent, state.assign[agent.agentName]);
  const openDepartment = (id: string | null) => { bots.setOpen(id); openView(DEPARTMENTS_VIEW); };
  const [adding, setAdding] = React.useState(false);
  const [name, setName] = React.useState('');
  const [unsortedOpen, setUnsortedOpen] = React.useState(true);

  const roster = sidebarAgents(agents, currentUser.id);
  const { sections, unsorted } = arrange(state, roster);
  const nameOf = (section: Section) => isDepartment(section.id) ? t(`rail.dept.${section.id}`) : section.name;
  const dm = (agent: WorkspaceAgent) => dmSessionId(myAddress(currentUser), `openagents:${agent.agentName}`);

  const rank = (agent: WorkspaceAgent) => ({ waiting: 0, busy: 1 } as Record<string, number>)[availabilityOf(agent)] ?? 2;
  const byState = (list: WorkspaceAgent[]) => [...list].sort((x, y) => rank(x) - rank(y));
  const working = (list: WorkspaceAgent[]) => list.filter((a) => availabilityOf(a) === 'busy').length;
  const waiting = (list: WorkspaceAgent[]) => list.filter((a) => availabilityOf(a) === 'waiting').length;

  const row = (agent: WorkspaceAgent) => (
    <SidebarMenuItem key={agent.agentName} className="group/agent">
      <SidebarMenuButton className="group-hover/agent:pr-8 group-focus-within/agent:pr-8" aria-label={agentLabel(agent)}
        onClick={() => { setSelectedAgentName(null); setCurrentSessionId(dm(agent)); openView('threads'); setThreadFilter('all'); openMobileDetail(); }}>
        <BotIcon icon={iconOf(agent)} state={botState(availabilityOf(agent))} size={20} />
        <span className="truncate">{agentLabel(agent)}</span>
        {availabilityOf(agent) === 'waiting' && <span className="ml-auto shrink-0 text-xs font-medium group-hover/agent:hidden">{t('rail.waiting')}</span>}
        {availabilityOf(agent) === 'busy' && <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-muted-foreground group-hover/agent:hidden"><span className="size-1.5 animate-pulse rounded-full bg-primary" />{t('rail.working')}</span>}
        <DmUnreadBadge count={unreadDmCounts[dm(agent)]} compact={false} />
      </SidebarMenuButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuAction showOnHover className="[@media(hover:none)]:opacity-100" aria-label={t('rail.agentMenu', { name: agentLabel(agent) })}>
            <MoreHorizontal />
          </SidebarMenuAction>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start">
          <DropdownMenuItem onSelect={() => { setSelectedAgentName(agent.agentName); openMobileDetail(); }}>{t('rail.agentSettings')}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{t('rail.moveTo')}</DropdownMenuLabel>
          {state.sections.map((s) => (
            <DropdownMenuItem key={s.id} disabled={state.assign[agent.agentName] === s.id} onSelect={() => update(moveAgent(state, agent.agentName, s.id))}>{nameOf(s)}</DropdownMenuItem>
          ))}
          <DropdownMenuItem disabled={!state.assign[agent.agentName]} onSelect={() => update(moveAgent(state, agent.agentName, UNSORTED))}>{t('rail.unsorted')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );

  // A department row: name, how many agents are working, and a count of
  // those waiting on you. The row expands to its agents.
  // A department row: the chevron shows or hides its bots; the name opens
  // the department's team page. Counts: working, then waiting on you.
  const header = (label: string, list: WorkspaceAgent[], collapsed: boolean, onToggle: () => void, id: string | null, muted = false) => (
    <SidebarMenuItem className="flex items-center">
      <button type="button" onClick={onToggle} aria-expanded={!collapsed} aria-label={t('rail.toggleDept', { name: label })}
        className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground">
        <ChevronDown className={cn('size-3.5 transition-transform', collapsed && '-rotate-90')} />
      </button>
      <SidebarMenuButton onClick={() => openDepartment(id)} aria-label={label}
        className={cn('flex-1 pl-1', muted && 'text-xs text-muted-foreground')}>
        <span className="truncate">{label}</span>
        {working(list) > 0 && <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><span className="size-1.5 animate-pulse rounded-full bg-[var(--ws-green)] motion-reduce:animate-none" />{working(list)}</span>}
        {waiting(list) > 0
          ? <UnreadBadge count={waiting(list)} className="ml-auto" aria-label={t('rail.needsYouCount', { count: waiting(list) })} />
          : <span className="ml-auto text-xs tabular-nums text-muted-foreground">{list.length || ''}</span>}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );

  const realSections = sections;

  return (
    <SidebarGroup className="px-1.5">
      <div className="flex items-center px-2 pb-1">
        <button type="button" className="flex-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => openDepartment(null)}>{t('rail.departments')}</button>
        <WithTooltip label={t('rail.newSection')}>
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={t('rail.newSection')} onClick={() => setAdding(true)}><FolderPlus /></Button>
        </WithTooltip>
        <WithTooltip label={t('nav.addAgent')}>
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={t('nav.addAgent')} onClick={openAddAgent}><Plus /></Button>
        </WithTooltip>
      </div>
      {adding && (
        <form className="px-2 pb-1" onSubmit={(e) => { e.preventDefault(); update(addSection(state, name)); setName(''); setAdding(false); }}>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={() => { if (!name.trim()) setAdding(false); }}
            onKeyDown={(e) => { if (e.key === 'Escape') { setName(''); setAdding(false); } }}
            placeholder={t('rail.sectionName')} aria-label={t('rail.sectionName')} className="h-7 text-sm" />
        </form>
      )}
      <SidebarMenu className="gap-0.5">
        {realSections.filter(({ section, agents: list }) => isDepartment(section.id) || list.length > 0).map(({ section, agents: list }) => (
          <React.Fragment key={section.id}>
            {header(nameOf(section), list, !!section.collapsed, () => update(toggleSection(state, section.id)), section.id)}
            {!section.collapsed && (list.length > 0
              ? <li className="ml-3 border-l pl-1"><SidebarMenu className="gap-0.5">{byState(list).map(row)}</SidebarMenu></li>
              : <li className="ml-3 border-l py-1 pl-3 text-xs text-muted-foreground">{t('rail.deptEmpty')}</li>)}
          </React.Fragment>
        ))}
        {unsorted.length > 0 && (
          <>
            {header(t('rail.unsorted'), unsorted, !unsortedOpen, () => setUnsortedOpen((o) => !o), UNSORTED, true)}
            {unsortedOpen && <li className="ml-3 border-l pl-1"><SidebarMenu className="gap-0.5">{byState(unsorted).map(row)}</SidebarMenu></li>}
          </>
        )}
      </SidebarMenu>
    </SidebarGroup>
  );
}
