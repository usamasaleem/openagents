import { describe, expect, it } from 'vitest';
import { orgChart, unitsOf } from './org';

const a = (agentName: string) => ({ agentName });

describe('orgChart', () => {
  it('puts the manager above its team and counts states', () => {
    const [u] = orgChart([{ id: 'sales', name: 'Sales', list: [a('scout'), a('outbound')] }], { sales: { manager: 'outbound', boss: 'm@x.io' } },
      (x) => (x.agentName === 'scout' ? 'working' : 'needs-yes'));
    expect(u.manager?.agentName).toBe('outbound');
    expect(u.team.map((x) => x.agentName)).toEqual(['scout']);
    expect([u.working, u.waiting, u.offline]).toEqual([1, 1, 0]);
    expect(unitsOf([u], 'M@x.io')).toHaveLength(1);
  });

  it('ignores a manager that is no longer in the department', () => {
    const [u] = orgChart([{ id: 'dev', name: 'Dev', list: [a('site')] }], { dev: { manager: 'gone' } }, () => 'offline');
    expect(u.manager).toBeNull();
    expect(u.team).toHaveLength(1);
  });
});
