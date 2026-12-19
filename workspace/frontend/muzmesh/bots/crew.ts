import type { ApprovalPolicy, ApprovalRequest, TeamMember, WorkspaceAgent, WorkspaceIssue, WorkspaceSession } from '@/lib/types';

/** A decision maker: a workspace member, or a person who owns a promise. */
export interface Decider { email: string; name: string; role: string | null }

const human = (source?: string | null) => (source?.startsWith('human:') ? source.slice(6).toLowerCase() : null);

/** Members first; anyone else who made or holds an open task is a decider too. */
export function deciders(roster: TeamMember[], issues: WorkspaceIssue[]): Decider[] {
  const out = new Map<string, Decider>();
  for (const m of roster) out.set(m.email.toLowerCase(), { email: m.email.toLowerCase(), name: m.displayName || m.email.split('@')[0], role: m.role });
  for (const i of issues) {
    if (i.status === 'closed') continue;
    for (const [email, name] of [[human(i.assignee), i.assignee_name], [human(i.created_by), i.created_by_name]] as const) {
      if (email && !out.has(email)) out.set(email, { email, name: name || email.split('@')[0], role: null });
    }
  }
  return [...out.values()];
}

export type RuleBucket = 'own' | 'ask' | 'never';
export interface HouseRule { kind: string; label: string; bucket: RuleBucket; who: string | null }

/**
 * The workspace approval rules in plain words. "allow" = bots act on their
 * own; any/member/admin/owner = they ask that person first; block = never.
 */
export function houseRules(policy: ApprovalPolicy | null): HouseRule[] {
  return (policy?.rules ?? [])
    .filter((r) => r.source !== 'default' || r.policy !== 'allow')
    .map((r) => ({
      kind: r.kind,
      label: r.label || r.description || r.kind,
      bucket: r.policy === 'allow' ? 'own' : r.policy === 'block' ? 'never' : 'ask',
      who: r.policy === 'allow' || r.policy === 'block' ? null : (r.approver_email || r.policy),
    }));
}

export interface BotWork {
  /** What it is busy with right now: a promise title when the chat is linked to one, else the chat title. */
  on: { title: string; promise: boolean }[];
  queued: number;
  waiting: number;
  /** Approval requests it raised in the last 7 days, and how many were approved. */
  asked: number;
  approved: number;
  answersTo: string | null;
}

export function workOf(
  a: WorkspaceAgent,
  ctx: { sessions: WorkspaceSession[]; issues: WorkspaceIssue[]; approvals: ApprovalRequest[]; pendingByAgent: Record<string, number>; nameOf: (email: string) => string | null },
  now = Date.now(),
): BotWork {
  const on = (a.busyChannels ?? []).map((ch) => {
    const issue = ctx.issues.find((i) => i.linked_channels?.includes(ch));
    if (issue) return { title: issue.title, promise: true };
    return { title: ctx.sessions.find((x) => x.sessionId === ch)?.title || ch, promise: false };
  });
  const recent = ctx.approvals.filter((r) => r.requestedBy === a.agentName && !!r.createdAt && now - new Date(r.createdAt).getTime() < 7 * 864e5);
  return {
    on,
    queued: a.queueDepth ?? 0,
    waiting: ctx.pendingByAgent[a.agentName] ?? 0,
    asked: recent.length,
    approved: recent.filter((r) => r.status === 'approved').length,
    answersTo: a.ownerEmail ? (ctx.nameOf(a.ownerEmail.toLowerCase()) ?? a.ownerEmail.split('@')[0]) : null,
  };
}
