'use client';

import { createContext, useCallback, type ReactNode } from 'react';
import { draftStore } from '@/components/chat/chat-message-cache';
import { prefillComposer } from '@/components/chat/composer-prefill';

/** How a button or form answers: by drafting text. Null outside a thread. */
export const RichReplyContext = createContext<((text: string) => void) | null>(null);

/**
 * Wraps an agent's message so its buttons and forms can draft a reply to it.
 * Nothing is ever sent for the person: they read the draft and press send, so
 * every permission check stays where it already is. The leading mention also
 * keeps agent-written text from being read as a "/" command.
 */
export function RichReplyProvider({ sessionId, agent, children }: { sessionId: string; agent: string; children: ReactNode }) {
  const reply = useCallback((text: string) => {
    const message = text.startsWith('@') ? text : `@${agent} ${text}`;
    const draft = draftStore[sessionId]?.trim();
    prefillComposer(draft ? `${draft}\n\n${message}` : message);
  }, [sessionId, agent]);
  return <RichReplyContext.Provider value={reply}>{children}</RichReplyContext.Provider>;
}
