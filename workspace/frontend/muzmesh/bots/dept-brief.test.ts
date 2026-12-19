import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/chat/chat-message-cache', () => ({ draftStore: {} as Record<string, string> }));

import { draftStore } from '@/components/chat/chat-message-cache';
import type { WorkspaceAgent, WorkspaceSession } from '@/lib/types';
import { briefDepartment, deptTarget, deptThreadTitle, findDeptThread } from './dept-brief';

const bot = (agentName: string) => ({ agentName }) as WorkspaceAgent;
const roster = ['scout', 'closer', 'writer'].map(bot);
const state = { sections: [{ id: 'sales', name: 'Sales' }], assign: { scout: 'sales', closer: 'sales', writer: 'marketing' } };
const session = (sessionId: string, title: string, participants: string[], createdAt = '2026-12-01') =>
  ({ sessionId, title, participants, status: 'active', createdAt }) as WorkspaceSession;

describe('D3: briefs go to the department thread', () => {
  it('is led by the manager bot, with every bot in the department', () => {
    expect(deptTarget('sales', 'Sales', state, { sales: { manager: 'closer' } }, roster)).toEqual({ id: 'sales', name: 'Sales', manager: 'closer', members: ['closer', 'scout'] });
  });
  it('falls back to the first bot when there is no manager, and skips empty departments', () => {
    expect(deptTarget('sales', 'Sales', state, {}, roster)?.manager).toBe('scout');
    expect(deptTarget('dev', 'Development', state, {}, roster)).toBeNull();
  });
  it('finds the newest open thread with the department title', () => {
    const sessions = [session('old', 'Sales department', []), session('new', 'Sales department', [], '2026-12-09'), session('x', 'Sales', [])];
    expect(findDeptThread(sessions, 'Sales')?.sessionId).toBe('new');
    expect(findDeptThread([{ ...session('a', 'Sales department', []), status: 'archived' }], 'Sales')).toBeUndefined();
  });
  it('creates the thread once, then reuses it and adds bots that joined since', async () => {
    const target = { id: 'sales', name: 'Sales', manager: 'closer', members: ['closer', 'scout'] };
    const create = vi.fn(async (o: { title: string }) => session('t1', o.title, ['closer']));
    const add = vi.fn(async () => {});
    const open = vi.fn();
    await briefDepartment(target, 'Call the lead', [], create, add, open);
    expect(create).toHaveBeenCalledWith({ title: deptThreadTitle('Sales'), titleManuallySet: true, master: 'closer', participants: ['closer', 'scout'] });
    expect(draftStore.t1).toBe('Call the lead');
    await briefDepartment(target, 'Send the deck', [session('t1', 'Sales department', ['closer'])], create, add, open);
    expect(create).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith('t1', 'scout');
    expect(draftStore.t1).toBe('Call the lead\n\nSend the deck');
    expect(open).toHaveBeenLastCalledWith('t1');
  });
});
