import { describe, expect, it } from 'vitest';
import { companyGroups, companyOfMode, moreItems } from './groups';

const m = (...modes: string[]) => modes.map((mode) => ({ mode }));
const ALL = m('threads', 'issues', 'files', 'browser', 'routines', 'knowledge', 'inbox', 'skills', 'workflows', 'agents',
  'ext:home', 'ext:usage', 'ext:team', 'ext:business', 'ext:development', 'ext:floor', 'ext:new-thing', 'ext:today');

describe('sidebar map', () => {
  it('puts Team and Playbook views under Company, main view first', () => {
    const g = companyGroups(ALL);
    expect(g.map((x) => x.id)).toEqual(['team', 'playbook']);
    expect(g[0].items.map((i) => i.mode)).toEqual(['ext:team', 'agents', 'ext:floor']);
    expect(g[1].items.map((i) => i.mode)).toEqual(['knowledge', 'skills', 'workflows', 'routines', 'files']);
  });
  it('lists every other view in More, so nothing is lost', () => {
    const more = moreItems(ALL).map((i) => i.mode);
    expect(more).toEqual(['threads', 'issues', 'ext:home', 'ext:business', 'ext:development', 'browser', 'inbox', 'ext:usage', 'ext:new-thing']);
    const reachable = new Set([...more, ...companyGroups(ALL).flatMap((g) => g.items.map((i) => i.mode))]);
    expect(ALL.every((i) => i.mode === 'ext:today' || reachable.has(i.mode))).toBe(true);
    expect(more).not.toContain('ext:today');
  });
  it('drops empty Company rows and finds a mode\'s row', () => {
    expect(companyGroups(m('threads'))).toEqual([]);
    expect(companyOfMode('ext:floor')).toBe('team');
    expect(companyOfMode('threads')).toBeUndefined();
  });
});
