'use client';

import * as React from 'react';
import type { WorkspaceAgent, KnowledgeEntry } from '@/lib/types';
import { isRecentAgent } from '@/lib/helpers';
import { agentAvailability, type AgentAvailability } from '@/lib/collab'; // v1.1 M3
import { useAgentHealth } from '@/lib/agent-health-store';
import { useWorkspace } from '@/lib/workspace-context';
import { knowledgeTitle } from '@/lib/knowledge-title';
import { useTeamRoster } from '@/hooks/use-team-roster';
import { useChannelParticipants } from '@/lib/channel-participants-store';
import { useThreadMentionParticipants } from '@/hooks/use-thread-mention-emails';
import { filterMentionPeople, type MentionPerson } from '@/lib/people-mentions';
import { bestFirst, isBestQuery, pickBest, useAgentHeadroom } from '@/muzmesh/usage/best-available'; // Muzmesh

export type MentionItem =
  | { type: 'all' }
  | { type: 'agents' } // Muzmesh: every agent in the thread
  | { type: 'agent'; agent: WorkspaceAgent }
  | { type: 'person'; person: MentionPerson }
  | { type: 'knowledge'; entry: KnowledgeEntry };

const AVAILABILITY_RANK: Record<AgentAvailability, number> = { online: 0, unverified: 1, checking: 1, busy: 2, waiting: 3, unavailable: 4, device_offline: 5, offline: 6 };

/** Who and what the composer's @ picker can offer for the current filter. */
export function useComposerMentions({ conversationId, agents, knowledge, mentionFilter, showMentions }: {
  conversationId: string | null;
  agents: WorkspaceAgent[];
  knowledge: KnowledgeEntry[];
  mentionFilter: string;
  showMentions: boolean;
}) {
  const team = useTeamRoster();
  const participants = useThreadMentionParticipants(conversationId, showMentions);
  const access = useChannelParticipants(conversationId, showMentions);
  const participantEmails = participants.emails;
  const threadPeople = team.filter(person => participantEmails.includes(person.email.toLowerCase()));
  const mentionPeople = React.useMemo(() => team.map((m) => ({
    email: m.email,
    name: (m.displayName || '').trim() || m.email,
  })), [team]);

  // v1.1 M3: a pending approval makes an agent "waiting" in the picker too.
  const { pendingApprovalsByAgent, currentUser, sessions } = useWorkspace();
  // Only joined people are selectable; keep the full roster for rendering saved drafts.
  const selfEmail = currentUser.id.includes('@') ? currentUser.id : null;
  // The device health check, so a connected agent that fails it reads
  // "unavailable" here exactly as it does in the sidebar.
  const health = useAgentHealth();
  const availabilityOf = (a: WorkspaceAgent): AgentAvailability =>
    agentAvailability(a, pendingApprovalsByAgent[a.agentName] ?? 0, health.get(a.agentName));

  const filter = mentionFilter.toLowerCase();
  const bestQuery = isBestQuery(filter); // Muzmesh: "@best" lists every candidate
  const headroom = useAgentHeadroom(showMentions); // Muzmesh

  // Suggest online agents plus recently-seen / device-offline ones — the
  // request queues for those (v1.1 M3), so they stay pickable with a muted
  // hint; long-gone agents would only clutter the picker. Available first.
  // Filter matches either the ASCII agent name or the user-set display name
  // (e.g. typing "小" finds the agent labeled "小明"); the inserted mention is
  // always the agent name.
  const inThread = agents
    .filter(a => participants.agents.includes(a.agentName))
    .filter(
      (a) => (a.status === 'online' || isRecentAgent(a)) && (bestQuery ||
        a.agentName.toLowerCase().includes(filter) ||
        (a.displayName || '').toLowerCase().includes(filter)
      )
    )
    .sort((a, b) => AVAILABILITY_RANK[availabilityOf(a)] - AVAILABILITY_RANK[availabilityOf(b)]);

  // Muzmesh: agents outside this thread are offered too. Picking one adds it to
  // the thread first (the server decides if the person may), then mentions it.
  const canAddAgents = !!conversationId && !conversationId.startsWith('dm:') && !!access?.can_add_agents;
  const outside = canAddAgents
    ? agents
      .filter(a => a.status === 'online' && !participants.agents.includes(a.agentName) && (bestQuery ||
        a.agentName.toLowerCase().includes(filter) || (a.displayName || '').toLowerCase().includes(filter)))
    : [];
  const addableAgents = new Set(outside.map(a => a.agentName));
  // Muzmesh: per runtime, the pickable agent with the most subscription room goes first.
  const best = pickBest([...inThread, ...outside], headroom, availabilityOf);
  const filteredAgents = bestFirst([...inThread, ...outside], best);

  const filteredKnowledge = knowledge.filter(
    (k) => knowledgeTitle(k.title, sessions).toLowerCase().includes(filter) ||
           k.slug.toLowerCase().includes(filter) ||
           `knowledge:${k.slug}`.toLowerCase().startsWith(filter)
  );

  const filteredPeople = filterMentionPeople(threadPeople, mentionFilter, selfEmail);

  const offerAll = !!conversationId && !conversationId.startsWith('dm:') && 'all'.startsWith(filter);
  const offerAgents = !!conversationId && !conversationId.startsWith('dm:') && participants.agents.length > 1 && 'agents'.startsWith(filter); // Muzmesh

  const mentionItems: MentionItem[] = [
    ...(offerAll ? [{ type: 'all' as const }] : []),
    ...(offerAgents ? [{ type: 'agents' as const }] : []),
    ...filteredPeople.map((person): MentionItem => ({ type: 'person', person })),
    ...filteredAgents.map((agent): MentionItem => ({ type: 'agent', agent })),
    ...filteredKnowledge.map((entry): MentionItem => ({ type: 'knowledge', entry })),
  ];

  return {
    team,
    mentionPeople,
    participantEmails,
    selfEmail,
    sessions,
    availabilityOf,
    offerAll,
    offerAgents,
    filteredPeople,
    filteredAgents,
    addableAgents,
    headroom,
    best,
    filteredKnowledge,
    mentionItems,
  };
}
