import { describe, expect, it } from 'vitest';
import { byDepartment, type Job } from './api';

const job = (id: string, department: string): Job => ({ id, department, name: id, summary: '', never: [], firstTask: '' });

describe('muzmesh jobs', () => {
  it('groups jobs by department in list order', () => {
    const groups = byDepartment([job('a', 'sales'), job('b', 'ops'), job('c', 'sales')]);
    expect(groups.map(([d, jobs]) => [d, jobs.map((j) => j.id)])).toEqual([['sales', ['a', 'c']], ['ops', ['b']]]);
  });
});
