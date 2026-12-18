import { describe, expect, it } from 'vitest';
import { blankDuty, recentSkips, runInProgress, type ActivityItem } from './api';
import { muzmeshMessagesEnUS as en } from '../messages/en-US';
import { muzmeshMessagesZhCN as zh } from '../messages/zh-CN';

const run = (status: string, at: number): ActivityItem => ({ kind: 'run', id: `r${at}`, started_at: at, status, summary: null });
const skip = (status: string, at: number): ActivityItem => ({ kind: 'skip', id: `s${at}`, started_at: at, status, summary: 'why' });

describe('employees', () => {
  it('offers cancel only while the newest run is still going', () => {
    expect(runInProgress([run('waiting', 3), run('responded', 2)])?.id).toBe('r3');
    expect(runInProgress([skip('budget', 4), run('waiting', 3)])).toBeNull();
    expect(runInProgress([run('responded', 3)])).toBeNull();
    expect(runInProgress([])).toBeNull();
  });

  it('shows the latest few skips', () => {
    const items = [skip('paused', 5), run('responded', 4), skip('budget', 3), skip('quiet_hours', 2), skip('stopped', 1)];
    expect(recentSkips(items).map((s) => s.status)).toEqual(['paused', 'budget', 'quiet_hours']);
  });

  it('a new duty only allows the person\'s own computer and has no limits yet', () => {
    const d = blankDuty();
    expect(d.allowedTargets).toEqual(['personal']);
    expect(d.dailyRunLimit).toBeNull();
    expect(d.quietStart).toBeNull();
  });

  it('every skip reason has a label in both languages', () => {
    expect(Object.keys(zh.employees.reason).sort()).toEqual(Object.keys(en.employees.reason).sort());
  });
});
