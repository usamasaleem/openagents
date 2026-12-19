// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAccessSession, isAccessHost } from './cloudflare-login';

describe('isAccessHost', () => {
  it('is off unless the build flag is set', () => {
    expect(isAccessHost('workspace.example.com', undefined)).toBe(false);
  });
  it('covers any non-loopback hostname when on', () => {
    expect(isAccessHost('workspace.example.com', '1')).toBe(true);
    expect(isAccessHost('127.0.0.1', '1')).toBe(false);
    expect(isAccessHost('', '1')).toBe(false);
  });
});

describe('fetchAccessSession', () => {
  beforeEach(() => localStorage.clear());
  it('stores and returns the session the backend issues', async () => {
    const body = { code: 0, data: { session_token: 't', email: 'a@b.test', display_name: null, expires_at: '2030-01-01T00:00:00Z' } };
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
    const s = await fetchAccessSession(fetcher as unknown as typeof fetch);
    expect(s?.email).toBe('a@b.test');
    expect(fetcher.mock.calls[0][0]).toContain('/v1/muzmesh/auth/cloudflare');
    expect(JSON.parse(localStorage.getItem('oa_workspace_session')!).token).toBe('t');
  });
  it('returns null when not behind Access or refused', async () => {
    for (const status of [401, 404]) {
      const f = vi.fn().mockResolvedValue(new Response('{}', { status }));
      expect(await fetchAccessSession(f as unknown as typeof fetch)).toBeNull();
    }
    expect(await fetchAccessSession(vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch)).toBeNull();
  });
});
