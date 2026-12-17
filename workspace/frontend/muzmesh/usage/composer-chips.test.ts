// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account = (id: string, five: number, week: number) => ({
  id, provider: 'codex', label: id, accountEmail: null, windows: [
    { key: 'five_hour', usedPercent: five }, { key: 'seven_day', usedPercent: week },
  ],
});
const widgets: Record<string, unknown> = {
  'codex-2': { accounts: [account('Codex plus', 100, 16)], activity: null, attentionCount: 0 },
  'claude-2': { accounts: [account('Claude pro', 32, 38)], activity: null, attentionCount: 0 },
  general: { accounts: [account('Codex plus', 100, 16)], activity: null, attentionCount: 0 },
};
vi.mock('./store', () => ({ useUsageWidget: (agent: string | null) => ({ widget: widgets[agent ?? 'general'] ?? { accounts: [], activity: null, attentionCount: 0 }, loading: false }) }));
vi.mock('./usage-account-sheet', () => ({ UsageAccountSheet: () => null, HealthBadge: () => null, QuotaWindowBar: () => null, useNow: () => Date.now() }));
vi.mock('@/lib/i18n', () => ({ useT: () => (key: string, p?: Record<string, unknown>) => (p?.count != null ? `${key}:${p.count}` : key) }));
let participants: string[] = [];
vi.mock('@/lib/workspace-context', () => ({ useWorkspace: () => ({
  sessions: [{ sessionId: 'ch1', participants }],
  agents: [{ agentName: 'codex-2' }, { agentName: 'claude-2' }, { agentName: 'claude' }, { agentName: 'codex' }, { agentName: 'yumi', builtin: true }],
}) }));

import { UsageComposerWidget, threadAgentNames } from './usage-compact-widget';

function render(el: React.ReactElement) {
  const host = document.createElement('div');
  act(() => { createRoot(host).render(el); });
  return host;
}

it('shows one chip per thread agent, each with its own account', () => {
  participants = ['me@x.test', 'codex-2', 'claude-2'];
  const host = render(React.createElement(UsageComposerWidget, { channel: "ch1", agent: null }));
  const chips = [...host.querySelectorAll('[data-agent]')];
  expect(chips.map((c) => c.getAttribute('data-agent'))).toEqual(['codex-2', 'claude-2']);
  expect(chips[0].textContent).toContain('0%'); // codex 5h used up, shown as left
  expect(chips[1].textContent).toContain('68%');
});

it('highlights the @mentioned agent and folds extras behind +N', () => {
  participants = ['codex-2', 'claude-2', 'claude', 'codex'];
  const host = render(React.createElement(UsageComposerWidget, { channel: "ch1", agent: "claude-2" }));
  expect(host.querySelectorAll('[data-agent]')).toHaveLength(3);
  expect(host.querySelector('[aria-current]')?.getAttribute('data-agent')).toBe('claude-2');
  expect(host.textContent).toContain('usage.moreAgents:1');
});

it('uses the only thread agent even before it is mentioned, and skips the builtin assistant', () => {
  expect(threadAgentNames(['yumi', 'claude-2', 'claude-2'], [{ agentName: 'yumi', builtin: true }, { agentName: 'claude-2' }])).toEqual(['claude-2']);
  participants = ['claude-2'];
  const host = render(React.createElement(UsageComposerWidget, { channel: "ch1", agent: null }));
  expect(host.querySelector('[data-agent]')).toBeNull();
  expect(host.textContent).toContain('68%');
});
