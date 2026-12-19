import { describe, expect, it } from 'vitest';
import type { WorkspaceIssue } from '@/lib/types';
import { byRecipient, toPromise } from './promise';

const now = new Date(2026, 11, 18, 10); // Fri 18 Dec 2026, local
const issue = (over: Partial<WorkspaceIssue>): WorkspaceIssue => ({
  id: 'i', title: 't', description: '', status: 'open', created_by: 'x', created_at: '', updated_at: '', ...over,
});

describe('toPromise', () => {
  it('reads the recipient from a for: label and the test from Done when', () => {
    const p = toPromise(issue({ labels: ['sales', 'For: Halden'], description: 'Notes\nDone when: Halden says yes', due_date: '2026-12-25' }), now);
    expect(p.forWhom).toBe('Halden');
    expect(p.internal).toBe(false);
    expect(p.doneWhen).toBe('Halden says yes');
    expect(p.state).toBe('track');
  });
  it('treats unlabelled work as owed to Muzmesh', () => {
    expect(toPromise(issue({ due_date: '2026-12-25' }), now)).toMatchObject({ forWhom: 'Muzmesh', internal: true });
  });
  it.each([
    [{ due_date: '2026-12-17' }, 'late'],
    [{ due_date: '2026-12-18' }, 'today'],
    [{ due_date: '2026-12-20' }, 'risk'],
    [{ due_date: '2026-12-20', status: 'in_progress' as const }, 'track'],
    [{ due_date: '2026-12-30', status: 'paused' as const }, 'risk'],
    [{ due_date: '2026-12-10', status: 'closed' as const }, 'kept'],
    [{}, 'loose'],
  ])('%o is %s', (over, state) => {
    expect(toPromise(issue(over), now).state).toBe(state);
  });
});

describe('byRecipient', () => {
  it('puts clients first, the most at risk first, and Muzmesh last', () => {
    const groups = byRecipient([
      toPromise(issue({ id: 'a', due_date: '2026-12-30' }), now),
      toPromise(issue({ id: 'b', labels: ['for:Acme'], due_date: '2026-12-30' }), now),
      toPromise(issue({ id: 'c', labels: ['for:Halden'], due_date: '2026-12-17' }), now),
    ]);
    expect(groups.map((g) => g.name)).toEqual(['Halden', 'Acme', 'Muzmesh']);
  });
});
