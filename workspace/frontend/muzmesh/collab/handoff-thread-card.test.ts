import { describe, expect, it } from 'vitest';
import { handoffThreadFrom } from './handoff-thread-card';
import { isHandoffSession } from '@/lib/conversation-list';

describe('hand-off side threads', () => {
  it('reads the pointer a hand-off leaves in a direct chat', () => {
    expect(handoffThreadFrom({ handoff_thread: { channel: 'handoff-ab12', to: 'codex-2', title: 'Website stack' } }))
      .toEqual({ channel: 'handoff-ab12', to: 'codex-2', title: 'Website stack' });
    expect(handoffThreadFrom({ handoff_thread: { channel: 'handoff-ab12', to: 'codex-2' } })?.title).toBe('');
  });
  it('ignores messages without one', () => {
    expect(handoffThreadFrom(undefined)).toBeNull();
    expect(handoffThreadFrom({ handoff_thread: { channel: 1 } })).toBeNull();
    expect(handoffThreadFrom({ handoff: {} })).toBeNull();
  });
  it('tells a hand-off thread from an ordinary one', () => {
    expect(isHandoffSession({ sessionId: 'handoff-ab12cd34ef' })).toBe(true);
    expect(isHandoffSession({ sessionId: 'session-1' })).toBe(false);
    expect(isHandoffSession({ sessionId: 'channel-x', title: 'A person asked: "when was the website last updated"' })).toBe(true);
    expect(isHandoffSession({ sessionId: 'channel-y', title: 'Website plan' })).toBe(false);
  });
});
