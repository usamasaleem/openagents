import { describe, expect, it } from 'vitest';
import { companyGroups, companyOfMode, moreItems } from './groups';

const m = (...modes: string[]) => modes.map((mode) => ({ mode }));
const ALL = m('threads', 'issues', 'files', 'browser', 'routines', 'knowledge', 'inbox', 'skills', 'workflows', 'agents',
  'ext:home', 'ext:usage', 'ext:departments', 'ext:business', 'ext:development', 'ext:floor', 'ext:new-thing');

describe('sidebar map', () => {
  it('puts Team and Playbook views under Company, main view first', () => {
    const g = companyGroups(ALL);
    expect(g.map((x) => x.id)).toEqual(['team', 'playbook']);
    expect(g[0].items.map((i) => i.mode)).toEqual(['ext:departments', 'agents', 'ext:floor']);
    expect(g[1].items.map((i) => i.mode)).toEqual(['workflows', 'skills', 'knowledge', 'routines']);
  });
  it('lists every other view in More, so nothing is lost', () => {
    const more = moreItems(ALL).map((i) => i.mode);
    // Today, Chats and Work's views sit on the rail itself; the studio rail drops them from More.
    expect(more).toEqual(['files', 'inbox', 'ext:business', 'ext:development', 'browser', 'ext:usage', 'threads', 'issues', 'ext:home', 'ext:new-thing']);
    const reachable = new Set([...more, ...companyGroups(ALL).flatMap((g) => g.items.map((i) => i.mode))]);
    expect(ALL.every((i) => reachable.has(i.mode))).toBe(true);
  });
  it('drops empty Company rows and finds a mode\'s row', () => {
    expect(companyGroups(m('threads'))).toEqual([]);
    expect(companyOfMode('ext:floor')).toBe('team');
    expect(companyOfMode('threads')).toBeUndefined();
  });
});
