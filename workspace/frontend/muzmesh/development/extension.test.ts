// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Reader, Patch } from './extension';
import { validate } from './api';
import { workspaceApi } from '@/lib/api';
import type { DeviceInfo } from '../execution/api';

vi.mock('@/lib/api', () => ({ workspaceApi: {
  enqueueNodeCommand: vi.fn().mockResolvedValue({ commandId: 'task' }),
  getNodeCommand: vi.fn(),
} }));
vi.mock('@/lib/workspace-context', () => ({ useWorkspace: () => ({}) }));
vi.mock('@/components/layout/layout-context', () => ({ useLayout: () => ({}) }));
vi.mock('@/lib/i18n', () => ({ useT: () => (key: string) => key }));
vi.stubGlobal('React', React);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const report = { name: 'demo', branch: 'main', head: 'abcd', repo: 'org/example', port: 3000,
  observedAt: new Date().toISOString(), branches: ['main'], worktrees: [{head: 'abcd', branch: 'main'}],
  total: 1, files: [{status: ' M', file: 'app.ts'}] };

it('restricts links to repository names and numeric ports', () => {
  expect(() => validate({ ...report, repo: 'example.com/../other' })).toThrow();
  expect(() => validate({ ...report, port: '3000/redirect' })).toThrow();
  expect(() => validate({ ...report, port: 65536 })).toThrow();
});

it('requires explicit refresh on an online device and sends no execution arguments', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const render = (online: boolean) => act(async () => root.render(React.createElement(Reader,
    { device: { online, nodeId: 'own' } as DeviceInfo })));
  await render(false);
  expect(host.querySelector('button')?.disabled).toBe(true);
  await render(true);
  expect(workspaceApi.enqueueNodeCommand).not.toHaveBeenCalled();
  vi.mocked(workspaceApi.getNodeCommand).mockResolvedValue({ commandId: 'task', status: 'done', action: 'development_report',
    agentName: null, createdAt: null, finishedAt: null, result: { ok: true, message: null, data: report } });
  vi.useFakeTimers();
  await act(async () => { host.querySelector('button')!.click(); await vi.advanceTimersByTimeAsync(1600); });
  vi.useRealTimers();
  expect(workspaceApi.enqueueNodeCommand).toHaveBeenCalledWith('own', 'development_report');
  expect(host.textContent).toContain('app.ts');
  expect(host.querySelector('a')?.href).toBe('https://github.com/org/example/pulls');
  expect(host.querySelectorAll('a')[1].href).toBe('http://127.0.0.1:3000/');
  await act(async () => root.unmount());
});

it('renders patch text without interpreting markup or calling the connector', async () => {
  vi.clearAllMocks();
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(React.createElement(Patch)));
  const input = host.querySelector('input')!;
  Object.defineProperty(input, 'files', { value: [{ size: 10, text: async () => '-old\n+<img>' }] });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(host.textContent).toContain('+<img>');
  expect(host.querySelector('img')).toBeNull();
  expect(workspaceApi.enqueueNodeCommand).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
