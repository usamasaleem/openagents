import { describe, expect, it } from 'vitest';
import { isLocalPath } from './local-file';

describe('isLocalPath', () => {
  it('spots paths on someone\'s own computer', () => {
    for (const p of ['/Users/mac/.openagents/agents/claude-2/hero-desktop.png', '~/shot.png', 'file:///tmp/a.png', 'C:\\Users\\a\\b.png', '/home/x/y.png', '/private/tmp/z.png'])
      expect(isLocalPath(p), p).toBe(true);
  });
  it('leaves shareable links alone', () => {
    for (const p of ['/v1/files/123e4567-e89b-12d3-a456-426614174000', 'https://example.com/a.png', '/threads/abc', 'relative.png', undefined, 42])
      expect(isLocalPath(p), String(p)).toBe(false);
  });
});
