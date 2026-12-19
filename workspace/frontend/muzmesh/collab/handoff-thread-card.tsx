'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { useWorkspace } from '@/lib/workspace-context';
import { useT } from '@/lib/i18n';
import { agentLabel } from '@/lib/helpers';
import { AgentAvatarStack } from '../bots/avatar-stack';
import type { WorkspaceAgent } from '@/lib/types';

export interface HandoffThreadRef { channel: string; to: string; title: string }

/** The side thread a hand-off opened, if this message is its pointer. */
export function handoffThreadFrom(metadata: unknown): HandoffThreadRef | null {
  const ref = (metadata as { handoff_thread?: Partial<HandoffThreadRef> } | null | undefined)?.handoff_thread;
  return ref && typeof ref.channel === 'string' && typeof ref.to === 'string'
    ? { channel: ref.channel, to: ref.to, title: typeof ref.title === 'string' ? ref.title : '' } : null;
}

/**
 * Stands in for the "I've brought in @agent" message in a direct chat: who is
 * on it, whether they are working or have replied, their latest line, and a
 * link to the side thread. The work stays out of the chat list.
 */
export function HandoffThreadCard({ handoff, agents }: { handoff: HandoffThreadRef; agents: WorkspaceAgent[] }) {
  const t = useT();
  const { workspace, activeSessionIds, lastMessageBySession } = useWorkspace();
  const agent = agents.find((a) => a.agentName === handoff.to);
  const name = agent ? agentLabel(agent) : handoff.to;
  const last = lastMessageBySession[handoff.channel];
  const working = activeSessionIds.has(handoff.channel);
  const replied = !working && !!last?.isAgent && last.senderName === handoff.to && !last.isStatus;
  const status = working ? t('teamwork.handoffThread.working', { name }) : replied ? t('teamwork.handoffThread.answered', { name }) : t('teamwork.handoffThread.waiting', { name });
  const preview = replied ? last?.content.replace(/\s+/g, ' ').trim().slice(0, 360) : '';
  return (
    <div className="flex max-w-xl flex-col gap-1.5 rounded-xl border bg-card/60 px-3 py-2.5 text-sm" data-handoff-thread={handoff.channel}>
      <div className="flex items-center gap-2">
        <AgentAvatarStack names={[handoff.to]} size={22} />
        <span className="min-w-0 flex-1 truncate font-medium">{handoff.title || name}</span>
        {working && <span className="size-2 shrink-0 animate-pulse rounded-full bg-success" aria-hidden="true" />}
      </div>
      <p className="text-xs text-muted-foreground">{status}</p>
      {preview && <p className="line-clamp-4 text-xs text-foreground/80">{preview}</p>}
      <Link href={`/${workspace?.workspaceId}/threads/${handoff.channel}`} className="inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline">
        {t('teamwork.handoffThread.open')}<ArrowUpRight className="size-3" aria-hidden="true" />
      </Link>
    </div>
  );
}
