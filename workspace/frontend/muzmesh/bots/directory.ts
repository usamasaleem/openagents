import { useLayout } from '@/components/layout/layout-context';
import { useAgentAvailability } from '@/hooks/use-agent-availability';
import { dmSessionId, myAddress } from '@/lib/dm';
import { useT } from '@/lib/i18n';
import { sidebarAgents } from '@/lib/sidebar-agents';
import { useWorkspace } from '@/lib/workspace-context';
import type { WorkspaceAgent } from '@/lib/types';
import { useBots } from './store';
import { arrange, isDepartment, type Section } from '../rail/sections';
import { botState, guessIcon, type BotState, type JobIcon } from './jobs';

export function useDirectory() {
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

  const chat = (a: WorkspaceAgent) => {
    setSelectedAgentName(null);
    setCurrentSessionId(dmSessionId(myAddress(currentUser), `openagents:${a.agentName}`));
    openView('threads'); setThreadFilter('all'); openMobileDetail();
  };
  const openBrief = (draft?: string) => {
    bots.setBriefDraft(draft);
    bots.setDelegating(true);
    setSelectedAgentName(null);
    setCurrentSessionId(null);
    setThreadFilter('all');
    openView('threads');
    openMobileDetail();
  };
  return { t, briefTeam: () => openBrief(), openBrief, openView, bots, roster, sections, unsorted, stateOf, iconOf, nameOf, chat, openAddAgent, setSelectedAgentName, openMobileDetail };
}
