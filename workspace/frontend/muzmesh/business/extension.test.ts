// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import { Business, Draft, Management } from './extension';
import { bizRequest, needsApproval, type BizRecord } from './api';

const createSession = vi.fn();
const sendMessage = vi.fn();
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), bizRequest: vi.fn() }));
vi.mock('@/lib/api', () => ({ workspaceApi: { sendMessage: (...a: unknown[]) => sendMessage(...a) } }));
vi.mock('@/lib/workspace-context', () => ({ useWorkspace: () => ({
  agents: [{ agentName: 'claude-2', status: 'online' }, { agentName: 'off', status: 'offline' }],
  createSession, currentUser: { id: 'me@x.test', name: 'Me' }, setCurrentSessionId: vi.fn(),
}) }));
vi.mock('@/components/layout/layout-context', () => ({ useLayout: () => ({ openView: vi.fn(), setSelectedAgentName: vi.fn() }) }));
vi.mock('@/lib/i18n', () => ({ useT: () => (key: string, p?: Record<string, unknown>) => p ? key + JSON.stringify(p) : key }));
vi.stubGlobal('React', React);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const STAGES = ['lead', 'research', 'draft', 'review', 'contacted', 'proposal', 'won', 'lost'];
const rec = (role: string): BizRecord => ({ id: 'r', project: 'p', module: 'sales', title: 'Acme', stage: 'review',
  assignee: 'me@x.test', due: '2020-01-01', createdBy: 'me@x.test', revision: 3, role: role as BizRecord['role'],
  details: 'Bakery', links: ['https://acme.test'], feedback: [], history: [], threads: [] });

async function mount(el: React.ReactElement) {
  const host = document.createElement('div');
  document.body.append(host);
  await act(async () => createRoot(host).render(el));
  return host;
}
const buttons = (host: HTMLElement) => [...host.querySelectorAll('button')].map(b => b.textContent);

beforeEach(() => { vi.mocked(bizRequest).mockReset(); createSession.mockReset(); sendMessage.mockReset(); });

it('gates moves past review to the project owner', () => {
  expect(needsApproval(STAGES, 'review', 'contacted')).toBe(true);
  expect(needsApproval(STAGES, 'lead', 'won')).toBe(true);
  expect(needsApproval(STAGES, 'review', 'lost')).toBe(false);
  expect(needsApproval(STAGES, 'contacted', 'proposal')).toBe(false);
});

it.each([['viewer', 'x@x.test'], ['member', 'x@x.test'], ['owner', 'me@x.test']])('shows %s controls', async (role, owner) => {
  vi.mocked(bizRequest).mockResolvedValue({ modules: { sales: STAGES, design: [], marketing: [] }, closed: ['won', 'lost'],
    email: 'me@x.test', records: [rec(role)],
    projects: [{ id: 'p', name: 'Clients', role, owner, people: ['me@x.test'] }] });
  const host = await mount(React.createElement(Business));
  expect(!!host.querySelector('input[name=title]')).toBe(role !== 'viewer');
  expect(host.textContent).toContain('business.overdue');
  const card = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Acme'))!;
  await act(async () => card.click());
  const labels = buttons(host);
  expect(labels.some(l => l?.startsWith('business.approveTo'))).toBe(role === 'owner');
  expect(labels.includes('business.delete')).toBe(role === 'owner');
  expect(!!host.querySelector('textarea[name=details]')).toBe(role !== 'viewer');
});

it('drafts in a private thread only after the person starts it', async () => {
  createSession.mockResolvedValue({ sessionId: 'thread-1' });
  const onStarted = vi.fn().mockResolvedValue(undefined);
  const host = await mount(React.createElement(Draft, { rec: rec('member'), onStarted }));
  expect(createSession).not.toHaveBeenCalled();
  expect(host.querySelectorAll('option').length).toBe(1); // offline agents are not offered
  const start = [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('business.startDraft'))!;
  await act(async () => start.click());
  expect(createSession).toHaveBeenCalledWith(expect.objectContaining({ participants: ['claude-2'], visibility: 'private' }));
  const [thread, content, , mentions] = sendMessage.mock.calls[0];
  expect(thread).toBe('thread-1');
  expect(content).toMatch(/^@claude-2 business\.prompt\.sales/);
  expect(content).toContain('https://acme.test');
  expect(mentions).toEqual(['claude-2']);
  expect(onStarted).toHaveBeenCalledWith('thread-1');
});

it('renders the management report', async () => {
  vi.mocked(bizRequest).mockResolvedValue({
    projects: [{ id: 'p', name: 'Clients', stages: { sales: { review: 2 } }, tasks: { todo: 1, review: 0, done: 3 } }],
    allocation: { 'me@x.test': 3 }, approvals: [{ kind: 'sales', id: 'r', project: 'Clients', title: 'Acme', by: 'a@x.test' }],
    overdue: [], activity: [],
  });
  const host = await mount(React.createElement(Management));
  expect(bizRequest).toHaveBeenCalledWith('/report');
  expect(host.textContent).toContain('Clients');
  expect(host.textContent).toContain('Acme');
  expect(host.textContent).toContain('me@x.test');
});
