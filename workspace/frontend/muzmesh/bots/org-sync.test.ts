import { describe, expect, it } from 'vitest';
import { wouldWipe, type ServerUnit } from './org-sync';

const unit = (team: string[]): ServerUnit => ({ name: 'Sales', manager: team[0] ?? null, boss: null, boss_name: null, team });

describe('org sync guard', () => {
  it('refuses a save that empties an org the server still holds', () => {
    expect(wouldWipe({ sales: unit(['lead-scout']) }, {})).toBe(true);
    expect(wouldWipe({ sales: unit(['lead-scout']) }, { sales: unit([]) })).toBe(true);
  });
  it('allows ordinary edits and a first save', () => {
    expect(wouldWipe({ sales: unit(['lead-scout']) }, { sales: unit(['lead-scout', 'post-writer']) })).toBe(false);
    expect(wouldWipe({}, {})).toBe(false);
    expect(wouldWipe(null, { sales: unit(['a']) })).toBe(false);
  });
});

import { DEFAULT_SECTIONS } from '../rail/sections';
import { fromServerUnits, toServerUnits, worthImporting } from './org-sync';

describe('departments on the server (D2)', () => {
  const state = { sections: [...DEFAULT_SECTIONS.sections, { id: 'ops', name: 'Ops', collapsed: false }], assign: { scout: 'sales', writer: 'sales', fixer: 'ops' } };

  it('sends every department in order with its members, manager and owner', () => {
    const units = toServerUnits(state, { sales: { manager: 'writer', boss: 'muzamil@x.co', bossName: 'Muzamil' } });
    expect(Object.keys(units)).toEqual(['sales', 'marketing', 'design', 'dev', 'ops']);
    expect(units.sales).toEqual({ name: 'Sales', manager: 'writer', boss: 'muzamil@x.co', boss_name: 'Muzamil', team: ['scout', 'writer'] });
    expect(units.ops.team).toEqual(['fixer']);
  });

  it('drops a manager who has left the department', () => {
    expect(toServerUnits(state, { dev: { manager: 'scout' } }).dev.manager).toBeNull();
  });

  it('round-trips, keeping collapse state from this browser', () => {
    const units = toServerUnits(state, { sales: { manager: 'writer', boss: null } });
    const back = fromServerUnits(units, { sections: [{ id: 'ops', name: 'Ops', collapsed: false }], assign: {} });
    expect(back.sections.assign).toEqual(state.assign);
    expect(back.sections.sections.find((s) => s.id === 'ops')?.collapsed).toBe(false);
    expect(back.sections.sections.find((s) => s.id === 'sales')?.collapsed).toBe(true);
    expect(back.leads.sales.manager).toBe('writer');
    expect(toServerUnits(back.sections, back.leads)).toEqual(units);
  });

  it('always lists the four core departments first', () => {
    const back = fromServerUnits({ ops: { name: 'Ops', manager: null, boss: null, boss_name: null, team: [] } }, DEFAULT_SECTIONS);
    expect(back.sections.sections.map((s) => s.id)).toEqual(['sales', 'marketing', 'design', 'dev', 'ops']);
  });

  it('imports only a browser that has something to bring', () => {
    expect(worthImporting(toServerUnits(DEFAULT_SECTIONS, {}))).toBe(false);
    expect(worthImporting(toServerUnits(state, {}))).toBe(true);
  });
});
