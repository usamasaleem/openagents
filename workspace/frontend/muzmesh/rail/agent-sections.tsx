'use client';
import * as React from 'react';
import { ChevronDown, FolderPlus, MoreHorizontal, Plus } from 'lucide-react';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { useAgentAvailability } from '@/hooks/use-agent-availability';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarGroup, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { WithTooltip } from '@/components/ui/with-tooltip';
import { DmUnreadBadge } from '@/components/layout/dm-unread-badge';
import { useLayout } from '@/components/layout/layout-context';
import { dmSessionId, myAddress } from '@/lib/dm';
import { agentLabel } from '@/lib/helpers';
import { useT } from '@/lib/i18n';
import { sidebarAgents } from '@/lib/sidebar-agents';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/lib/workspace-context';
import type { WorkspaceAgent } from '@/lib/types';
import {
  addSection, arrange, loadSections, moveAgent, saveSections, toggleSection, UNSORTED, type SectionState,
} from './sections';

function useSections(workspaceId: string) {
  const [state, setState] = React.useState<SectionState>(() => loadSections(workspaceId));
  React.useEffect(() => { setState(loadSections(workspaceId)); }, [workspaceId]);
  const update = (next: SectionState) => { setState(next); saveSections(workspaceId, next); };
  return [state, update] as const;
}

/**
 * The labelled rail's agents, sorted into department sections (Grok's Bots
 * sections). Empty sections stay out of the way; "Move to" on any agent
 * lists them all. Collapsed, the rail keeps the upstream avatar column.
 */
export function AgentSections() {
  const { openView, openAddAgent, setSelectedAgentName, setThreadFilter, openMobileDetail } = useLayout();
  const { workspace, agents, currentUser, setCurrentSessionId, unreadDmCounts } = useWorkspace();
  const t = useT();
  const availabilityOf = useAgentAvailability();
  const [state, update] = useSections(workspace?.workspaceId || '');
  const [adding, setAdding] = React.useState(false);
  const [name, setName] = React.useState('');
  const [unsortedOpen, setUnsortedOpen] = React.useState(true);

  const roster = sidebarAgents(agents, currentUser.id);
  if (roster.length === 0) return null;
  const { sections, unsorted } = arrange(state, roster);
  const online = roster.filter((a) => a.status === 'online').length;
  const dm = (agent: WorkspaceAgent) => dmSessionId(myAddress(currentUser), `openagents:${agent.agentName}`);

  const row = (agent: WorkspaceAgent) => (
    <SidebarMenuItem key={agent.agentName} className="group/agent">
      <SidebarMenuButton className="group-hover/agent:pr-8 group-focus-within/agent:pr-8" aria-label={agentLabel(agent)}
        onClick={() => { setSelectedAgentName(null); setCurrentSessionId(dm(agent)); openView('threads'); setThreadFilter('all'); openMobileDetail(); }}>
        <AgentAvatar name={agent.agentName} size={20} availability={availabilityOf(agent)} showStatus className="[&_svg]:size-full!" />
        <span className="truncate">{agentLabel(agent)}</span>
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
            <DropdownMenuItem key={s.id} disabled={state.assign[agent.agentName] === s.id} onSelect={() => update(moveAgent(state, agent.agentName, s.id))}>{s.name}</DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => update(moveAgent(state, agent.agentName, UNSORTED))}>{t('rail.unsorted')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );

  const header = (label: string, count: number, collapsed: boolean, onToggle: () => void) => (
    <li role="presentation">
      <button type="button" onClick={onToggle} aria-expanded={!collapsed}
        className="flex w-full items-center gap-1 rounded-md px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground hover:text-foreground">
        <ChevronDown className={cn('size-3 transition-transform', collapsed && '-rotate-90')} />
        <span className="truncate">{label}</span>
        <span className="ml-auto tabular-nums">{count}</span>
      </button>
    </li>
  );

  const realSections = sections;

  return (
    <SidebarGroup className="px-1.5">
      <div className="flex items-center px-2 pb-1">
        <span className="flex-1 text-xs font-medium text-muted-foreground">{t('rail.agents', { online, total: roster.length })}</span>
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
        {realSections.filter((s) => s.agents.length > 0).map(({ section, agents: list }) => (
          <React.Fragment key={section.id}>
            {header(section.name, list.length, !!section.collapsed, () => update(toggleSection(state, section.id)))}
            {!section.collapsed && list.map(row)}
          </React.Fragment>
        ))}
        {unsorted.length > 0 && (
          <>
            {realSections.some((s) => s.agents.length > 0) && header(t('rail.unsorted'), unsorted.length, !unsortedOpen, () => setUnsortedOpen((o) => !o))}
            {unsortedOpen && unsorted.map(row)}
          </>
        )}
      </SidebarMenu>
    </SidebarGroup>
  );
}
