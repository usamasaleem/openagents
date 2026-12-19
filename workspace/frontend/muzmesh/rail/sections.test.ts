import { describe, expect, it } from 'vitest';
import { addSection, arrange, DEFAULT_SECTIONS, loadSections, moveAgent, toggleSection, UNSORTED, withDepartments } from './sections';

const a = (...names: string[]) => names.map((agentName) => ({ agentName }));

describe('rail sections', () => {
  it('starts with the four departments and everyone unsorted', () => {
    const r = arrange(DEFAULT_SECTIONS, a('scout', 'builder'));
    expect(r.sections.map((s) => s.section.id)).toEqual(['sales', 'marketing', 'design', 'dev']);
    expect(r.unsorted.map((x) => x.agentName)).toEqual(['scout', 'builder']);
  });
  it('moves agents between sections and back to unsorted', () => {
    let s = moveAgent(DEFAULT_SECTIONS, 'scout', 'sales');
    expect(arrange(s, a('scout')).sections[0].agents).toEqual([{ agentName: 'scout' }]);
    s = moveAgent(s, 'scout', UNSORTED);
    expect(arrange(s, a('scout')).unsorted).toHaveLength(1);
  });
  it('treats an agent in a deleted section as unsorted', () => {
    const s = { sections: [], assign: { scout: 'gone' } };
    expect(arrange(s, a('scout')).unsorted).toHaveLength(1);
  });
  it('adds sections with unique ids and ignores blanks', () => {
    let s = addSection(DEFAULT_SECTIONS, 'Sales');
    expect(s.sections.at(-1)).toEqual({ id: 'sales-2', name: 'Sales' });
    s = addSection(s, '   ');
    expect(s.sections).toHaveLength(5);
  });
  it('keeps the departments first when older saved sections differ', () => {
    const old = { sections: [{ id: 'studio', name: 'Studio' }, { id: 'sales', name: 'Sales' }, { id: 'dev', name: 'Dev' }], assign: { scout: 'studio' } };
    const s = withDepartments(old);
    expect(s.sections.map((x) => x.id)).toEqual(['sales', 'marketing', 'design', 'dev', 'studio']);
    expect(s.sections[0].collapsed).toBeUndefined();
    expect(loadSections('w', { getItem: () => JSON.stringify(old) }).assign).toEqual({ scout: 'studio' });
  });
  it('toggles collapse and falls back to defaults on bad storage', () => {
    expect(toggleSection(DEFAULT_SECTIONS, 'dev').sections[3].collapsed).toBe(false);
    expect(loadSections('w', { getItem: () => '{bad' })).toBe(DEFAULT_SECTIONS);
    expect(loadSections('w', { getItem: () => null })).toBe(DEFAULT_SECTIONS);
  });
});
