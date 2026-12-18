import { describe, expect, it } from 'vitest';
import { BODY, OPENINGS, canMove, opening, versionLabel, voiceCheck, wordDiff } from './flow';

describe('Today experiment rules', () => {
  it('passes the example copy through the real voice check', () => {
    for (const o of Object.values(OPENINGS)) {
      expect(voiceCheck(`${o.full} ${BODY}`).passed).toBe(true);
      expect(voiceCheck(o.short).passed).toBe(true);
    }
  });
  it('flags banned words, retired lines and emoji', () => {
    expect(voiceCheck('Unlock a seamless launch').problems).toEqual(['unlock', 'seamless']);
    expect(voiceCheck('Designed by people 🚀').problems).toEqual(['designed by people', 'emoji']);
    expect(voiceCheck('An AI powered site').problems).toEqual(['ai-powered']);
    expect(voiceCheck('The leverage-free plan').passed).toBe(false);
  });
  it('labels versions and picks the right opening', () => {
    expect(versionLabel('a', false)).toBe('A1');
    expect(versionLabel('b', true)).toBe('B2');
    expect(opening('a', true)).toBe(OPENINGS.a.short);
  });
  it('shows what changed between openings', () => {
    const d = wordDiff(OPENINGS.a.full, OPENINGS.a.short);
    expect(d.removed).toContain('small');
    expect(d.added).toEqual([]);
  });
  it('only allows real handoff moves', () => {
    expect(canMove('none', 'drafting')).toBe(true);
    expect(canMove('none', 'accepted')).toBe(false);
    expect(canMove('waiting', 'returned')).toBe(true);
    expect(canMove('returned', 'drafting')).toBe(true);
    expect(canMove('accepted', 'none')).toBe(false);
  });
});
