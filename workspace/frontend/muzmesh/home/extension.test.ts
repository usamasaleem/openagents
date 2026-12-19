// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import { arrange, Agents, CARDS, Home } from './extension';

let testUserId = 'me';
vi.mock('@/lib/workspace-context', () => ({ useWorkspace: () => ({ currentUser: { id: testUserId }, agents: [
  { canStartThread: true, agentName: 'claude-2', displayName: null, status: 'online', model: 'opus', reasoningEffort: 'high' },
  { canStartThread: true, agentName: 'codex-2', displayName: 'Codex', status: 'offline', model: null },
  { canStartThread: true, agentName: 'yumi', status: 'online', builtin: true },
] }) }));
vi.mock('@/components/layout/layout-context', () => ({ useLayout: () => ({ openView: vi.fn() }) }));
vi.mock('@/lib/i18n', () => ({ useI18n: () => ({ locale: 'en-US', t: (key: string) => key }), useT: () => (key: string) => key }));
vi.mock('../usage/usage-compact-widget', () => ({
  UsageCompactWidget: () => null,
  UsageComposerWidget: () => null,
  UsageSidebarWidget: () => null,
  UsageAgentProfileWidget: () => null,
  UsageDirectoryWidget: () => null,
}));
vi.mock('../usage/store', () => ({ useUsageWidget: () => ({ widget: null, loading: false }) }));
vi.mock('../execution/composer-chip', () => ({ ExecutionComposerChip: () => null }));
vi.mock('../business/api', () => ({ bizRequest: vi.fn(() => new Promise(() => {})) }));
vi.mock('../team/api', () => ({ teamRequest: vi.fn(() => new Promise(() => {})) }));
vi.mock('@/hooks/use-me', () => ({ useMe: () => null }));
vi.mock('@/muzmesh/promises/tasks', () => ({ useTasks: () => ({ issues: [], error: '', reload: () => {} }), keepPromise: vi.fn() }));
vi.stubGlobal('React', React);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
beforeEach(() => store.clear());

async function mount(el: React.ReactElement) {
  const host = document.createElement('div');
  document.body.append(host);
  await act(async () => createRoot(host).render(el));
  return host;
}
const titles = (host: HTMLElement) => [...host.querySelectorAll('[data-card] h2')].map(h => h.textContent);
const click = (host: HTMLElement, label: string, nth = 0) =>
  act(async () => (host.querySelectorAll(`[aria-label="${label}"]`)[nth] as HTMLButtonElement).click());

it('keeps saved order, drops unknown cards and appends new ones', () => {
  const ids = CARDS.map(c => c.id);
  const out = arrange({ order: ['usage', 'gone', 'work'], hidden: ['agents', 'gone'] });
  expect(out.order.slice(0, 2)).toEqual(['usage', 'work']);
  expect([...out.order].sort()).toEqual([...ids].sort());
  expect(out.hidden).toEqual(['agents']);
});

it('reorders and hides cards and remembers the layout per person', async () => {
  const host = await mount(React.createElement(Home, { storageKey: 'k' }));
  expect(titles(host)).toEqual(CARDS.map(c => c.title));
  const customize = [...host.querySelectorAll('button')].find(b => b.textContent === 'home.customize')!;
  await act(async () => customize.click());
  await click(host, 'home.moveDown');
  await click(host, 'home.hide', 1); // "My work" is now second
  const done = [...host.querySelectorAll('button')].find(b => b.textContent === 'home.done')!;
  await act(async () => done.click());
  expect(titles(host)[0]).toBe('home.agents');
  expect(titles(host)).not.toContain('home.work');
  const saved = JSON.parse(store.get('k')!);
  expect(saved.order.slice(0, 2)).toEqual(['agents', 'work']);
  const again = await mount(React.createElement(Home, { storageKey: 'k' }));
  expect(titles(again)[0]).toBe('home.agents');
});

it('shows each agent with its status and model, without the built-in assistant', async () => {
  const host = await mount(React.createElement(Agents));
  expect(host.textContent).toContain('claude-2');
  expect(host.textContent).toContain('opus · home.effort high');
  expect(host.textContent).toContain('Codex');
  expect(host.textContent).toContain('home.defaultModel');
  expect(host.textContent).not.toContain('yumi');
});

it('My work has no Team board or Projects shortcut, only Business', async () => {
  testUserId = 'navigation-test';
  const { bizRequest } = await import('../business/api');
  const { teamRequest } = await import('../team/api');
  const { setExtensionNavigator } = await import('../navigation');
  const open = vi.fn();
  const cleanup = setExtensionNavigator(open);
  vi.mocked(bizRequest).mockImplementation((suffix?: string) => Promise.resolve(suffix === '/report'
    ? { approvals: [] } : { records: [], closed: [], email: 'me' }) as never);
  vi.mocked(teamRequest).mockResolvedValue({ projects: [], email: 'me' } as never);
  const { MyWork } = await import('./extension');
  const host = await mount(React.createElement(MyWork));
  const labels = [...host.querySelectorAll('button')].map(b => b.textContent);
  expect(labels).toContain('home.openBusiness');
  expect(labels).not.toContain('home.openTeam');
  expect(labels).not.toContain('work.projects');
  expect(open).not.toHaveBeenCalled();
  cleanup();
});
