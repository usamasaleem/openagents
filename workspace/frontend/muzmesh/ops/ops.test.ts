import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ workspaceApi: { currentWorkspaceId: () => 'ws1', extensionRequest: vi.fn() } }));

import { makeReporter } from './api';

describe('browser error reporter', () => {
  it('sends each distinct error once, caps the total and drops the query string', () => {
    const send = vi.fn().mockResolvedValue({});
    const report = makeReporter(send, 2);
    expect(report('TypeError', 'x is undefined')).toBe(true);
    expect(report('TypeError', 'x is undefined')).toBe(false);
    expect(report('Error', 'other')).toBe(true);
    expect(report('Error', 'third')).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].path ?? '').not.toContain('?');
  });
});

describe('activity chart days', () => {
  it('zero-fills the whole window, oldest first', async () => {
    const { fillDays } = await import('./ops-settings');
    const days = fillDays({ days: 3, series: [{ day: '2026-12-18', people: 2, agents: 1, runs: 0, skips: 0 }],
      totals: { people: 2, agents: 1, runs: 0, skips: 0, errors: 0 } }, new Date('2026-12-18T12:00:00Z'));
    expect(days.map((d) => d.day)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18']);
    expect(days[2].people).toBe(2);
    expect(days[0].people).toBe(0);
  });
});
