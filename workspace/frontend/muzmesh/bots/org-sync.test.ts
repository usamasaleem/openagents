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
