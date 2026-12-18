// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { WorkspaceAgent } from '@/lib/types';
import { useSlashCommands } from './use-slash-commands';

vi.mock('@/lib/i18n', () => ({ useT: () => (key: string) => key }));
vi.mock('./api', () => ({
  ConfirmationRequired: class extends Error {},
  commandsApi: {
    getCatalog: vi.fn(async () => ({ canRun: true, commands: [
      { name: 'status', destructive: false, source: 'runtime' },
      { name: 'deploy', destructive: false, source: 'skill' },
    ] })),
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};

const agents = [{ agentName: 'claude', agentType: 'claude' }, { agentName: 'codex', agentType: 'codex' }] as WorkspaceAgent[];

async function mount(initial: string, replyAgent?: string, threadAgentNames?: string[]) {
  const host = document.body.appendChild(document.createElement('div'));
  let draft = initial;
  let slash!: ReturnType<typeof useSlashCommands>;
  function Probe() {
    const [message, set] = useState(initial);
    draft = message;
    slash = useSlashCommands({ channel: 'c', agents, threadAgentNames, replyAgent, message, setMessage: set, clear: () => set(''), focus: () => {} });
    return slash.overlay;
  }
  await act(async () => { createRoot(host).render(createElement(Probe)); });
  return {
    draft: () => draft,
    slash: () => slash,
    tab: async (name: string) => act(async () => {
      [...host.querySelectorAll('[role="tab"]')].find((b) => b.textContent === name)!
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    }),
    options: () => [...host.querySelectorAll('[role="option"]')].map((o) => o.textContent),
    choose: async (i: number) => act(async () => {
      host.querySelectorAll('[role="option"]')[i].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    }),
  };
}

describe('command menu', () => {
  it('lists commands at once when a thread has several agents, and names the agent on pick', async () => {
    const m = await mount('/', 'codex');
    expect(m.options()).toEqual(['/status', '/deploy']);
    await m.choose(0);
    expect(m.draft()).toBe('@codex /status ');
  });

  it('offers only the agents in this thread', async () => {
    const m = await mount('/', undefined, ['codex']);
    expect(m.options()).toEqual(['/status', '/deploy']);
    await m.choose(0);
    expect(m.draft()).toBe('/status '); // one agent here, so nothing to name
  });

  it('switches agent with the tabs', async () => {
    const m = await mount('/');
    await m.tab('codex');
    await m.choose(1);
    expect(m.draft()).toBe('@codex /deploy ');
  });

  it('lists Codex skills for $ and leaves the draft to be sent as a message', async () => {
    const m = await mount('$');
    expect(m.options()).toEqual(['$deploy']);
    await m.choose(0);
    expect(m.draft()).toBe('@codex $deploy ');
    expect(m.slash().trySubmit(m.draft())).toBe(false);
  });
});
