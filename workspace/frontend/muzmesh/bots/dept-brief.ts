'use client';
import { draftStore } from '@/components/chat/chat-message-cache';
import type { WorkspaceAgent, WorkspaceSession } from '@/lib/types';
import type { SectionState } from '../rail/sections';
import type { Lead } from './store';

/**
 * D3: a brief goes to the department's thread by default. Each department
 * has one shared thread with all its bots, led by its manager bot; the
 * person briefing is in it as its creator. A private DM with one bot stays
 * available as the other option.
 */
export interface DeptTarget { id: string; name: string; manager: string; members: string[] }

/**
 * The thread's title. Kept in one language on purpose: it is how the thread
 * is found again, so every teammate must produce the same text.
 */
export const deptThreadTitle = (deptName: string) => `${deptName} department`;

/** Who a department brief goes to: its manager bot (or first bot) leading every bot in it. */
export function deptTarget(id: string, name: string, state: SectionState, leads: Record<string, Lead>, roster: WorkspaceAgent[]): DeptTarget | null {
  const members = roster.map((a) => a.agentName).filter((n) => state.assign[n] === id);
  if (!members.length) return null;
  const lead = leads[id]?.manager;
  const manager = lead && members.includes(lead) ? lead : members[0];
  return { id, name, manager, members: [manager, ...members.filter((m) => m !== manager)] };
}

/** The department's existing thread, newest first, if there is one still open. */
export function findDeptThread(sessions: WorkspaceSession[], deptName: string): WorkspaceSession | undefined {
  const title = deptThreadTitle(deptName);
  return sessions
    .filter((s) => s.title === title && s.status !== 'archived' && s.status !== 'closed')
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0];
}

/** Put the brief in a thread's composer as an unsent draft, after anything already there. */
export function addDraft(sessionId: string, brief: string) {
  const previous = draftStore[sessionId];
  if (!previous) draftStore[sessionId] = brief;
  else if (!previous.endsWith(brief)) draftStore[sessionId] = previous + '\n\n' + brief;
}

type CreateSession = (opts: { title: string; titleManuallySet: boolean; master: string; participants: string[] }) => Promise<WorkspaceSession>;

/**
 * Open the department's thread with the brief as a draft, creating the
 * thread the first time. Bots that joined the department since are added.
 */
export async function briefDepartment(target: DeptTarget, brief: string, sessions: WorkspaceSession[], createSession: CreateSession,
  addParticipant: (channel: string, agent: string) => Promise<void>, open: (sessionId: string) => void) {
  const existing = findDeptThread(sessions, target.name);
  if (existing) {
    const missing = target.members.filter((m) => !existing.participants.includes(m));
    await Promise.all(missing.map((m) => addParticipant(existing.sessionId, m).catch(() => undefined)));
    addDraft(existing.sessionId, brief);
    open(existing.sessionId);
    return existing.sessionId;
  }
  const created = await createSession({ title: deptThreadTitle(target.name), titleManuallySet: true, master: target.manager, participants: target.members });
  addDraft(created.sessionId, brief);
  open(created.sessionId);
  return created.sessionId;
}
