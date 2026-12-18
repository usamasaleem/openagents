import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ workspaceApi: {} }));

import { bestFirst, isBestQuery, pickBest, type AgentHeadroom } from './best-available';
import type { AgentAvailability } from '@/lib/collab';
import type { WorkspaceAgent } from '@/lib/types';

const agent = (agentName: string, agentType: string) => ({ agentName, agentType, status: 'online' }) as WorkspaceAgent;
const room = (headroom: number | null): AgentHeadroom => ({
  accountId: `acct-${headroom}`, provider: 'claude_code', label: null, accountEmail: null, isOwn: true, health: 'connected',
  fiveHourUsedPercent: null, weeklyUsedPercent: null, headroom,
  basis: headroom == null ? 'unknown' : 'provider', limitedBy: headroom == null ? null : 'seven_day',
  resetsAt: null, observedAt: null,
});
const avail = (map: Record<string, AgentAvailability>) => (a: WorkspaceAgent) => map[a.agentName] ?? 'online';

describe('pickBest', () => {
  const claude = agent('claude', 'claude');
  const claude2 = agent('claude-2', 'claude');
  const codex = agent('codex', 'codex');
  const codex2 = agent('codex-2', 'codex');

  it('picks the agent with the most provider-reported room, per runtime', () => {
    const best = pickBest([claude, claude2, codex, codex2], {
      claude: room(20), 'claude-2': room(75), codex: room(60), 'codex-2': room(10),
    }, avail({}));
    expect([...best.keys()].sort()).toEqual(['claude-2', 'codex']);
    expect(best.get('claude-2')?.runtime).toBe('claude');
  });

  it('ranks known readings above unknown ones, never guessing', () => {
    const best = pickBest([claude, claude2], { claude: room(5) }, avail({}));
    expect([...best.keys()]).toEqual(['claude']);
  });

  it('prefers a free agent over a busy one on the same login, and skips unreachable ones', () => {
    const shared = { claude: room(50), 'claude-2': room(50) };
    expect([...pickBest([claude, claude2], shared, avail({ claude: 'busy' })).keys()]).toEqual(['claude-2']);
    expect([...pickBest([claude, claude2], { claude: room(90), 'claude-2': room(10) }, avail({ claude: 'offline' })).keys()]).toEqual(['claude-2']);
    expect(pickBest([claude, claude2], shared, avail({ claude: 'offline', 'claude-2': 'device_offline' })).size).toBe(0);
  });

  it('marks nothing on a tie or when there is no choice', () => {
    expect(pickBest([claude, claude2], { claude: room(40), 'claude-2': room(40) }, avail({})).size).toBe(0);
    expect(pickBest([claude, claude2], {}, avail({})).size).toBe(0);
    expect(pickBest([claude, codex], { claude: room(90) }, avail({})).size).toBe(0);
  });

  it('puts the picks first without reordering anyone else', () => {
    const best = pickBest([claude, codex, claude2], { claude: room(1), 'claude-2': room(99) }, avail({}));
    expect(bestFirst([claude, codex, claude2], best).map((a) => a.agentName)).toEqual(['claude-2', 'claude', 'codex']);
  });
});

it('treats "@be"…"@best" as a request for the best pick', () => {
  expect(isBestQuery('be')).toBe(true);
  expect(isBestQuery('best')).toBe(true);
  expect(isBestQuery('b')).toBe(false);
  expect(isBestQuery('bet')).toBe(false);
});
