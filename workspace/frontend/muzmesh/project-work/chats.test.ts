import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ workspaceApi: {} }));
vi.mock('@/components/layout/layout-context', () => ({ useLayout: () => ({}) }));
vi.mock('@/lib/workspace-context', () => ({ useWorkspace: () => ({}) }));
vi.mock('../chats/use-need', () => ({ useWaitingBots: () => new Set() }));

import { legacyLinks } from './chats';

describe('moving browser-kept project chat links to the server', () => {
  const channels = { k1: { name: 'ch-a', title: 'Launch plan' }, k2: { name: 'ch-b', title: 'Copy review' } };
  it('maps saved chat ids to server keys, once each', () => {
    expect(legacyLinks(['ch-a', 'ch-b', 'ch-a'], channels, [])).toEqual(['k1', 'k2']);
  });
  it('skips chats already linked and chats the server does not list (private, deleted)', () => {
    expect(legacyLinks(['ch-a', 'ch-gone', 'dm:x'], channels, ['k1'])).toEqual([]);
  });
});
