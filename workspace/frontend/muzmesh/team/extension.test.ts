// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Projects } from './extension';
import { teamRequest } from './api';

vi.mock('./api', () => ({ teamRequest: vi.fn() }));
vi.mock('@/lib/workspace-context', () => ({ useWorkspace: () => ({}) }));
vi.mock('@/components/layout/layout-context', () => ({ useLayout: () => ({}) }));
vi.mock('@/lib/i18n', () => ({ useT: () => (key: string) => key }));
vi.stubGlobal('React', React);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

it.each(['viewer', 'member', 'owner'])('renders permitted controls for %s', async role => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const project = { id: 'p', name: 'Launch', role, roles: { me: role }, threads: [], revision: 2,
    notes: 'Brief', tasks: [{ title: 'Draft', stage: 'todo', assignee: 'me' }], activity: [] };
  vi.mocked(teamRequest).mockResolvedValue({ email: 'me', editable: role !== 'viewer', projects: [project], channels: {} });
  await act(async () => root.render(React.createElement(Projects)));
  expect(host.textContent).toContain('Launch');
  expect(!!host.querySelector('textarea')).toBe(role !== 'viewer');
  expect(!!host.querySelector('input[type=email]')).toBe(role === 'owner');
  const submit = [...host.querySelectorAll('button')].find(b => b.textContent === 'team.submit');
  expect(!!submit).toBe(role !== 'viewer');
  if (submit) {
    await act(async () => submit.click());
    expect(teamRequest).toHaveBeenCalledWith('/p', 'PATCH', { revision: 2, action: 'advance', value: '0', email: '' });
  }
  await act(async () => root.unmount());
  host.remove();
});
