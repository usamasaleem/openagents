import { describe, expect, it } from 'vitest';
import { byNeed, needOf, type NeedContext } from './by-need';
import type { ConversationRow } from '@/lib/conversation-list';

const now = Date.parse('2026-12-19T12:00:00Z');
const thread = (id: string, ageDays: number, participants: string[] = []): ConversationRow =>
  ({ kind: 'thread', id, title: id, time: now - ageDays * 864e5, thread: { sessionId: id, participants } as never });
const ctx = (over: Partial<NeedContext> = {}): NeedContext =>
  ({ unread: () => false, mentions: () => 0, running: () => false, waiting: new Set(), now, ...over });

describe('chats by need', () => {
  it('puts a chat with a bot waiting for a yes first', () => {
    expect(needOf(thread('a', 30, ['lead-scout']), ctx({ waiting: new Set(['lead-scout']) }))).toBe('needs');
  });
  it('a mention beats a running bot; running beats unread', () => {
    expect(needOf(thread('a', 0), ctx({ mentions: () => 1, running: () => true }))).toBe('needs');
    expect(needOf(thread('a', 0), ctx({ running: () => true, unread: () => true }))).toBe('working');
  });
  it('splits the rest by age and drops empty buckets', () => {
    const groups = byNeed([thread('old', 20), thread('new', 1)], ctx());
    expect(groups.map((g) => [g.need, g.rows.map((r) => r.id)])).toEqual([['week', ['new']], ['earlier', ['old']]]);
  });
});
