import { describe, expect, it } from 'vitest';
import { percent, skipWords, when } from './api';

describe('briefing helpers', () => {
  it('computes goal progress safely', () => {
    expect(percent({ target: 100, progress: 31 })).toBe(31);
    expect(percent({ target: 10, progress: 15 })).toBe(100);
    expect(percent({ target: null, progress: 4 })).toBeNull();
  });
  it('explains skipped runs in plain words', () => {
    expect(skipWords('device_offline')).toBe('the computer was offline');
    expect(skipWords('new_reason')).toBe('new reason');
  });
  it('shows a time today and a weekday otherwise', () => {
    const now = new Date('2026-12-19T10:00:00');
    expect(when('2026-12-19T09:00:00', now)).not.toMatch(/Sat|Fri/);
    expect(when('2026-12-21T09:00:00', now)).toMatch(/^Mon/);
    expect(when(null, now)).toBe('');
  });
});
