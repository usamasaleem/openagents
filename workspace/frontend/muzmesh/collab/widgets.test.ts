// @vitest-environment jsdom
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({
  workspaceApi: { isConfigured: () => true, currentWorkspaceId: () => 'ws', extensionRequest: request },
}));
vi.mock('@/lib/i18n', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/chat/human-avatar', () => ({ HumanAvatar: () => null }));

import { HandoffStatus, TaskList, ThreadCollab } from './widgets';
import type { Delegation } from './api';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const task = (over: Partial<Delegation>): Delegation => ({
  key: 'm1:beta', messageId: 'm1', parentKey: null, depth: 0, from: 'alpha', to: 'beta', request: 'review it',
  expected: null, status: 'open', blockedReason: null, createdAt: 1, ...over,
});

async function render(node: React.ReactNode) {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => { root.render(node); });
  await act(async () => { await Promise.resolve(); });
  return { host, unmount: () => act(() => root.unmount()) };
}

afterEach(() => request.mockReset());

describe('collaboration widgets', () => {
  it('shows each task with its status, and offline targets', async () => {
    const view = await render(createElement(TaskList, { tasks: [task({ status: 'done' }), task({ key: 'm2:c', to: 'c', targetOffline: true })] }));
    expect(view.host.textContent).toContain('alpha → beta');
    expect(view.host.textContent).toContain('teamwork.status.done');
    expect(view.host.textContent).toContain('teamwork.offline');
    view.unmount();
  });

  it('puts the status under its own handoff card', async () => {
    request.mockResolvedValue({ delegations: [task({ status: 'cancelled' })] });
    const view = await render(createElement(HandoffStatus, { channel: 'thread-a', messageId: 'm1', to: 'beta' }));
    expect(view.host.textContent).toBe('teamwork.status.cancelled');
    expect(request.mock.calls[0][0]).toContain('channel=thread-a');
    view.unmount();
  });

  it('shows the task button only when a multi-agent thread has tasks', async () => {
    request.mockImplementation(async (path: string) => path.includes('presence') ? { people: [] } : { delegations: [task({})] });
    const solo = await render(createElement(ThreadCollab, { channel: 'thread-b', agents: 1 }));
    expect(solo.host.textContent).toBe('');
    solo.unmount();
    const team = await render(createElement(ThreadCollab, { channel: 'thread-b', agents: 2 }));
    expect(team.host.textContent).toContain('teamwork.tasks');
    team.unmount();
  });
});
