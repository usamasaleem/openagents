'use client';
import { useMemo } from 'react';
import { useAgentAvailability } from '@/hooks/use-agent-availability';
import { useWorkspace } from '@/lib/workspace-context';
import { botState } from '../bots/jobs';

/** Names of bots waiting for a yes, for the chat list's "Needs you" group. */
export function useWaitingBots(): Set<string> {
  const { agents } = useWorkspace();
  const availabilityOf = useAgentAvailability();
  return useMemo(() => new Set(agents.filter((a) => botState(availabilityOf(a)) === 'needs-yes').map((a) => a.agentName)), [agents, availabilityOf]);
}
