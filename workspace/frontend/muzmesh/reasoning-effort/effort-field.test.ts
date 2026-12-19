// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { AgentModelOptions } from '@/components/agents/use-agent-model-options';
import type { WorkspaceAgent } from '@/lib/types';

vi.mock('@/lib/api', () => ({ workspaceApi: { updateMember: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ModelFieldExtensions } from '../model-fields';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = (reasoningEffort: string | null) => ({
  isCloud: false, modelApplies: true, savingModel: false, currentModel: 'opus',
  agent: { agentName: 'a', reasoningEffort } as WorkspaceAgent,
  accountModels: [{ id: 'opus', label: 'Opus', efforts: ['low', 'high'] }],
  pickerOptions: [{ id: 'opus', label: 'Opus' }],
  refreshWorkspace: vi.fn(),
}) as unknown as AgentModelOptions;

function render(node: React.ReactElement) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(node));
  return { el, unmount: () => act(() => root.unmount()) };
}

afterEach(() => { document.body.innerHTML = ''; document.documentElement.lang = ''; });

it('renders the effort field in the model section slot with the effective setting', () => {
  const { el, unmount } = render(React.createElement(ModelFieldExtensions, { m: m('high') }));
  expect(el.textContent).toContain('Reasoning effort');
  expect(el.querySelector('[data-effective-model]')?.textContent).toBe('Next reply: Opus · High effort');
  unmount();
});

it('follows the page language', () => {
  document.documentElement.lang = 'zh-CN';
  const { el, unmount } = render(React.createElement(ModelFieldExtensions, { m: m(null) }));
  expect(el.querySelector('[data-effective-model]')?.textContent).toBe('下一次回复：Opus · 默认推理强度');
  unmount();
});
