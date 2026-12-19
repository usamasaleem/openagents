// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { workspaceApi } from '@/lib/api';
import { CompanyView } from './view';
import { BriefingPanel } from '../briefing/panel';

const { openBrief } = vi.hoisted(() => ({ openBrief: vi.fn() }));
vi.mock('../bots/directory', () => ({ useDirectory: () => ({ t: translate, openBrief }) }));
vi.mock('@/lib/i18n', () => ({ useT: () => translate, useI18n: () => ({ locale: 'en-US' }) }));
vi.mock('@/lib/workspace-context', () => ({ useWorkspace: () => ({
  workspace: { workspaceId: 'test' }, currentUser: { id: 'person', name: 'Person' },
  agents: [{ agentName: 'worker', displayName: 'Worker' }],
}) }));

function translate(key: string, values?: { id: string }) {
  return values ? `${key} ${values.id}` : key;
}

async function render(element: React.ReactElement, interact: (host: HTMLElement) => Promise<void>) {
  const host = document.createElement('div');
  const root = createRoot(host);
  document.body.append(host);
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  try {
    await act(async () => root.render(element));
    await interact(host);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
}

async function click(host: HTMLElement, text: string) {
  const button = [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === text);
  expect(button).toBeDefined();
  await act(async () => button!.click());
}

it('opens the goal brief and shows the exact routine before approval', async () => {
  const rec = {
    id: 'plan', status: 'new', department: 'sales', evidence: [], created: 0,
    routines: [{ name: 'Lead review', agent: 'worker', message: 'Read the lead board.', hour: 9, minute: 30, days: [0] }],
  };
  const requests = vi.spyOn(workspaceApi, 'extensionRequest').mockImplementation(async path => {
    if (path.includes('/decide')) {
      rec.status = 'approved';
      return { recommendation: rec };
    }
    return { enabled: true, canDecide: true, profile: {}, recommendations: [rec],
      goals: [{ id: 'goal-1', status: 'active', title: 'Review qualified leads', department: 'sales' }] };
  });
  vi.spyOn(workspaceApi, 'currentWorkspaceId').mockReturnValue('test');
  const createIssue = vi.spyOn(workspaceApi, 'createIssue');
  await render(React.createElement(CompanyView), async host => {
    await click(host, 'Goals');
    await click(host, 'briefing.planAction');
    expect(openBrief).toHaveBeenCalledWith('briefing.planRequest goal-1');
    await click(host, 'Recommendations · 1');
    expect(host.textContent).toContain('Worker · Mon · 09:30 UTC');
    expect(host.textContent).toContain('Read the lead board.');
    expect(requests.mock.calls.some(([path]) => path.includes('/decide'))).toBe(false);
    await click(host, 'briefing.planApprove');
    expect(requests).toHaveBeenCalledWith(expect.stringContaining('/plan/decide'), expect.objectContaining({ method: 'POST' }));
    expect(createIssue).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain('briefing.planApprove');
  });
});

it('enables and disables private weekly delivery from Today', async () => {
  vi.spyOn(workspaceApi, 'currentWorkspaceId').mockReturnValue('test');
  const requests = vi.spyOn(workspaceApi, 'extensionRequest').mockImplementation(async (_path, init) => {
    if (init?.method === 'PUT') return { enabled: JSON.parse(String(init.body)).enabled };
    return { generatedAt: '2026-12-20T08:00:00Z', decide: [], openRecommendations: 0,
      goals: [], leads: { board: false }, sites: [], ran: [], skipped: [], nextRuns: [], due: [],
      weekly: { dispatches: 2, skips: 1 }, weeklyDelivery: false };
  });
  await render(React.createElement(BriefingPanel), async host => {
    const toggle = () => host.querySelector('button[aria-pressed]')?.getAttribute('aria-pressed');
    expect(toggle()).toBe('false');
    await click(host, 'briefing.weeklyDelivery');
    expect(toggle()).toBe('true');
    expect(requests).toHaveBeenCalledWith(expect.stringContaining('/weekly?'), {
      method: 'PUT', body: JSON.stringify({ enabled: true, locale: 'en-US' }),
    });
    await click(host, 'briefing.weeklyDelivery');
    expect(toggle()).toBe('false');
  });
});
