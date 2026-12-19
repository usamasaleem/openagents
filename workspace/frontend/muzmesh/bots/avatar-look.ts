'use client';
import { useWorkspace } from '@/lib/workspace-context';
import { guessIcon, type JobIcon } from './jobs';
import { useBotIcons } from './store';

/**
 * The stone an agent wears in the sidebar, for anywhere else the agent's
 * avatar is drawn (message rows, mentions, cards). Same source as the sidebar:
 * the icon someone picked, else the guess from its role and department.
 * Null outside a workspace or for names that are not agents (people, Yumi).
 */
/** useWorkspace throws outside its provider (login pages, previews): there the avatar keeps its plain look. */
function useWorkspaceIfAny() {
  try { return useWorkspace(); } catch { return null; } // eslint-disable-line react-hooks/rules-of-hooks -- the throw comes after the one hook it calls, every time
}

export function useBotLook(name: string): JobIcon | null {
  const ctx = useWorkspaceIfAny();
  const { icons, assign } = useBotIcons(ctx?.workspace?.workspaceId || '');
  const agent = ctx?.agents?.find((a) => a.agentName === name && !a.builtin);
  if (!agent) return null;
  return icons[name] ?? guessIcon(agent, assign[name]);
}
