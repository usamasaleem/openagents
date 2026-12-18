'use client';

import { isValidElement, useMemo, type ReactNode } from 'react';
import { getPlainText } from '@/components/chat/mermaid-utils';
import { RichBlock, type RenderMarkdown } from './blocks';
import { parseRich } from './schema';

/** The source of a ```openagents-ui fence, or null for any other code block. */
export function getRichSource(children: ReactNode): string | null {
  for (const child of Array.isArray(children) ? children : [children]) {
    if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) continue;
    if (/(^|\s)language-openagents-ui(\s|$)/.test(child.props.className ?? '')) return getPlainText(child.props.children);
  }
  return null;
}

/** Draws the block; `fallback` (a plain code block) covers anything unreadable. */
export function RichFence({ source, renderMarkdown, fallback }: { source: string; renderMarkdown: RenderMarkdown; fallback: ReactNode }) {
  const blocks = useMemo(() => parseRich(source), [source]);
  if (!blocks) return fallback;
  return (
    <div data-rich-reply className="my-2 flex min-w-0 flex-col gap-3 text-foreground">
      {blocks.map((block, i) => <RichBlock key={i} block={block} renderMarkdown={renderMarkdown} />)}
    </div>
  );
}
