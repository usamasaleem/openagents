import { describe, expect, it } from 'vitest';
import { groupRailItems, groupOfMode } from './groups';

const m = (...modes: string[]) => modes.map((mode) => ({ mode }));

describe('groupRailItems', () => {
  it('puts every view in one of four groups, in group order', () => {
    const g = groupRailItems(m('threads', 'issues', 'files', 'browser', 'routines', 'knowledge', 'inbox', 'skills', 'workflows', 'agents', 'ext:home', 'ext:usage', 'ext:team', 'ext:business', 'ext:development', 'ext:floor'));
    expect(g.map((x) => x.id)).toEqual(['today', 'floor', 'spaces', 'library']);
    expect(g[0].items.map((i) => i.mode)).toEqual(['ext:home', 'inbox']);
    expect(g[1].items.map((i) => i.mode)).toEqual(['ext:floor', 'agents', 'browser']);
    expect(g[2].items.map((i) => i.mode)).toEqual(['threads', 'issues', 'ext:business', 'ext:team', 'ext:development']);
  });
  it('hides usage (footer card and palette) and keeps unknown views in Library', () => {
    const g = groupRailItems(m('ext:usage', 'ext:new-thing'));
    expect(g).toEqual([{ id: 'library', items: [{ mode: 'ext:new-thing' }] }]);
  });
  it('drops empty groups and finds a mode\'s group', () => {
    expect(groupRailItems(m('threads')).map((x) => x.id)).toEqual(['spaces']);
    expect(groupOfMode('ext:business')).toBe('spaces');
    expect(groupOfMode('nope')).toBeUndefined();
  });
});
