// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const keep = vi.hoisted(() => vi.fn(async () => ({})));
const due = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
vi.mock('@/lib/workspace-context', () => ({ useWorkspace: () => ({
  workspace: { slug: 'ws', requireLogin: false }, currentUser: { id: 'me', name: 'Me' }, setCurrentSessionId: vi.fn(), unreadNotificationCount: 2,
  tasks: [{ id: 't1', title: 'Pick a headline', status: 'need_input', assignee: 'post-writer', channelName: 'task:t1' }],
  pendingApprovals: [
    { id: 'a1', requiredRole: 'any', assigneeEmail: null, policyRequirements: null },
    { id: 'a2', requiredRole: 'any', assigneeEmail: 'someone@else.test', policyRequirements: null },
  ],
}) }));
vi.mock('@/hooks/use-me', () => ({ useMe: () => ({ role: 'member', email: 'me@acme.test', tokenAccess: false }) }));
vi.mock('@/components/layout/layout-context', () => ({ useLayout: () => ({ openView: vi.fn(), openMobileDetail: vi.fn() }) }));
vi.mock('@/lib/i18n', () => ({ useT: () => (key: string, v?: { count?: number }) => (v?.count !== undefined ? `${key}:${v.count}` : key) }));
vi.mock('@/components/chat/approval-card', () => ({ ApprovalCard: ({ approval }: { approval: { id: string } }) => React.createElement('div', { 'data-approval': approval.id }) }));
vi.mock('../promises/tasks', () => ({
  keepPromise: keep,
  useTasks: () => ({ reload: vi.fn(), error: '', issues: [
    { id: 'i1', title: 'Homepage mockups', status: 'open', due_date: due, labels: ['for:Halden'], description: '', updated_at: new Date().toISOString() },
  ] }),
}));
vi.stubGlobal('React', React);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

import { NeedsYou } from './needs-you';

it('lists only what this person can act on, with the action on the row', async () => {
  const host = document.createElement('div'); document.body.append(host);
  await act(async () => createRoot(host).render(React.createElement(NeedsYou)));
  expect([...host.querySelectorAll('[data-approval]')].map((e) => e.getAttribute('data-approval'))).toEqual(['a1']);
  expect(host.textContent).toContain('Pick a headline');
  expect(host.textContent).toContain('Homepage mockups');
  expect(host.textContent).toContain('needsYou.unread:2');
  expect(host.textContent).toContain('needsYou.othersWaiting:1');
  // 1 approval + 1 task + 1 promise + 2 unread: the same number the rail shows
  expect(host.querySelector('h2')?.textContent).toBe('needsYou.title5');
  const kept = [...host.querySelectorAll('button')].find((b) => b.textContent === 'needsYou.keep')!;
  await act(async () => kept.click());
  expect(keep).toHaveBeenCalledWith('i1', { id: 'me', name: 'Me' });
});
