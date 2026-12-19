import { describe, expect, it } from 'vitest';
import { health, shortUrl } from './api';
import { words } from './words';

describe('websites', () => {
  it('reads a check as up, down or none', () => {
    expect(health({ up: true, code: 200, ms: 90 })).toBe('up');
    expect(health({ up: false, code: null, ms: null })).toBe('down');
    expect(health(null)).toBe('none');
  });
  it('shows addresses without https://', () => {
    expect(shortUrl('https://muzmeshcreative.com/')).toBe('muzmeshcreative.com');
  });
  it('has the same words in both languages', () => {
    expect(Object.keys(words('zh-CN')).sort()).toEqual(Object.keys(words('en-US')).sort());
  });
});
