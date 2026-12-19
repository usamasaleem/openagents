import { describe, expect, it } from 'vitest';
import { pct, taskFrom, type Goal, type Recommendation } from './api';

const rec: Recommendation = {
  id: 'r1', title: 'Follow up quiet UAE leads', why: 'Three leads went quiet.', nextAction: 'Draft follow-ups',
  department: 'sales', source: 'agent', by: 'claude-4', evidence: [{ text: 'Lead records', url: 'https://x.test/a' }],
  supported: true, value: 'Possible 1 launch', urgency: 'high', confidence: 'medium', uncertainties: '', goalId: null,
  status: 'new', created: 0,
};

describe('company brain', () => {
  it('builds the approved task from the whole card', () => {
    const t = taskFrom(rec);
    expect(t.title).toBe('Follow up quiet UAE leads');
    expect(t.description).toContain('Next action: Draft follow-ups');
    expect(t.description).toContain('- Lead records (https://x.test/a)');
    expect(t.description).toContain('by claude-4 (sales)');
    expect(t.description).not.toContain('Uncertain');
  });
  it('shows goal progress as a capped percentage', () => {
    const g = { target: 100, progress: 31 } as Goal;
    expect(pct(g)).toBe(31);
    expect(pct({ ...g, progress: 150 })).toBe(100);
    expect(pct({ ...g, target: null })).toBeNull();
  });
});
