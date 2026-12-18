import { describe, expect, it } from 'vitest';
import type { WorkspaceIssue } from '@/lib/types';
import { toPromise } from '../promises/promise';
import { acceptLabels, advise, ideaBoard, toIdea } from './ideas';

const issue = (o: Partial<WorkspaceIssue>): WorkspaceIssue => ({
  id: o.title || 'x', title: 'x', description: '', status: 'open', created_by: 'human:a@x.io',
  created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z', labels: [], ...o,
});
const work = { on: [], queued: 0, waiting: 0, asked: 0, approved: 0, answersTo: null };

describe('ideas', () => {
  it('splits ideas by who raised them and reads the addressee', () => {
    const b = ideaBoard([
      issue({ title: 'bot idea', created_by: 'openagents:lead-scout', created_by_name: 'lead-scout', labels: ['idea'], description: '\nWhy: replies doubled\nmore' }),
      issue({ title: 'boss idea', labels: ['idea', 'to:post-writer'], created_at: '2026-12-11T00:00:00Z' }),
      issue({ title: 'declined', labels: ['idea'], status: 'closed' }),
      issue({ title: 'done', labels: ['was-idea'] }),
      issue({ title: 'plain task' }),
    ]);
    expect(b.fromBots.map((i) => [i.fromBot, i.why])).toEqual([['lead-scout', 'Why: replies doubled']]);
    expect(b.fromBosses.map((i) => i.to)).toEqual(['post-writer']);
    expect([b.accepted, b.declined]).toEqual([1, 1]);
    expect(toIdea(issue({ created_by: 'human:usama@x.io' })).fromName).toBe('usama');
  });

  it('swaps the idea label on yes', () => {
    expect(acceptLabels(['for:Acme', 'Idea'])).toEqual(['for:Acme', 'was-idea']);
  });
});

describe('advise', () => {
  const now = new Date(2026, 11, 18);
  it('puts promises at risk first, and points at a free bot', () => {
    const late = toPromise(issue({ title: 'Halden proposal', due_date: '2026-12-17' }), now);
    const a = advise([
      { agentName: 'lead-scout', label: 'lead-scout', ownerEmail: 'a@x.io', description: 'finds leads', state: 'ready', work },
      { agentName: 'post-writer', label: 'post-writer', state: 'working', work: { ...work, asked: 6, approved: 6 } },
    ], [late], 2);
    expect(a.map((x) => x.kind)).toEqual(['atRisk', 'idle', 'trust', 'noBoss', 'noJob']);
    expect(a[1]).toMatchObject({ name: 'lead-scout', detail: 'Halden proposal' });
  });

  it('says when the whole team is offline and there are no rules', () => {
    const a = advise([{ agentName: 'b', label: 'b', ownerEmail: 'a@x.io', description: 'd', state: 'offline', work }], [], 0);
    expect(a.map((x) => x.kind)).toEqual(['offline', 'noRules']);
  });
});
