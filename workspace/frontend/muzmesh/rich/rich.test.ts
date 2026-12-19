// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/i18n', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/chat/mermaid-block', () => ({ MermaidBlock: ({ chart }: { chart: string }) => createElement('pre', { 'data-mermaid': true }, chart) }));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));

import { MarkdownContent } from '@/components/chat/markdown-content';
import { draftStore } from '@/components/chat/chat-message-cache';
import { subscribeComposerPrefill } from '@/components/chat/composer-prefill';
import { RichReplyProvider } from './reply';
import { LIMITS, parseRich } from './schema';
import fixture from './fixture.json';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const doc = (...blocks: unknown[]) => JSON.stringify({ version: 1, blocks });
const fence = (source: string) => `Here it is.\n\n\`\`\`openagents-ui\n${source}\n\`\`\``;

const mounted: (() => void)[] = [];
async function render(content: string, inThread = false) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const markdown = createElement(MarkdownContent, { content, agentNames: ['alpha'] });
  await act(async () => { root.render(inThread ? createElement(RichReplyProvider, { sessionId: 's1', agent: 'alpha', children: markdown }) : markdown); });
  mounted.push(() => { act(() => root.unmount()); host.remove(); });
  return host;
}
const click = (element: Element) => act(async () => { element.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const button = (host: Element, label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!;

afterEach(() => { mounted.splice(0).forEach((done) => done()); delete draftStore.s1; });

describe('openagents-ui contract', () => {
  it('accepts every block type in the shared fixture', () => {
    const blocks = parseRich(JSON.stringify(fixture))!;
    expect(blocks).toHaveLength(fixture.blocks.length);
    expect(blocks.filter((b) => b.type === 'invalid')).toEqual([]);
    expect(new Set(blocks.map((b) => b.type))).toEqual(new Set(['markdown', 'metric', 'progress', 'chart', 'table', 'comparison', 'timeline', 'checklist', 'diagram', 'tabs', 'callout', 'form', 'actions']));
  });

  it.each([
    ['an unknown block', { type: 'iframe', src: 'https://example.com' }],
    ['an unknown action', { type: 'actions', buttons: [{ label: 'x', action: 'run', text: 'rm' }] }],
    ['a mismatched series', { type: 'chart', kind: 'bar', labels: ['a', 'b'], series: [{ name: 's', values: [1] }] }],
    ['oversized text', { type: 'markdown', text: 'x'.repeat(LIMITS.long + 1) }],
    ['nested tabs', { type: 'tabs', tabs: [{ label: 'a', blocks: [{ type: 'tabs', tabs: [] }] }] }],
    ['duplicate field ids', { type: 'form', fields: [{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }] }],
  ])('refuses %s and keeps the rest', (_, bad) => {
    const blocks = parseRich(doc({ type: 'markdown', text: 'ok' }, bad))!;
    expect(blocks[0]).toEqual({ type: 'markdown', text: 'ok' });
    const second = blocks[1];
    expect(second.type === 'invalid' || (second.type === 'tabs' && second.tabs[0].blocks[0].type === 'invalid')).toBe(true);
  });

  it.each([
    ['not JSON', '{"version":1,'],
    ['a later version', '{"version":2,"blocks":[{"type":"markdown","text":"a"}]}'],
    ['no blocks', '{"version":1,"blocks":[]}'],
    ['too many blocks', doc(...Array.from({ length: LIMITS.blocks + 1 }, () => ({ type: 'markdown', text: 'a' })))],
    ['too large', doc({ type: 'markdown', text: 'a' }) + ' '.repeat(LIMITS.source)],
  ])('leaves %s as a code block', (_, source) => {
    expect(parseRich(source)).toBeNull();
  });
});

describe('openagents-ui rendering', () => {
  it('draws the fixture inside an ordinary message', async () => {
    const host = await render(fence(JSON.stringify(fixture)));
    expect(host.querySelector('[data-rich-reply]')).not.toBeNull();
    expect(host.textContent).toContain('Here it is.');
    expect(host.textContent).toContain('Build time by stage');
    expect(host.querySelector('[data-mermaid]')).not.toBeNull();
    expect(host.querySelectorAll('[role="progressbar"]')).toHaveLength(2);
    expect(host.textContent).not.toContain('"version"');
  });

  it('shows invalid JSON as the code it was', async () => {
    const host = await render(fence('{"version":1,'));
    expect(host.querySelector('[data-rich-reply]')).toBeNull();
    expect(host.textContent).toContain('{"version":1,');
  });

  it('renders markup in values as text, never as HTML', async () => {
    const host = await render(fence(doc({ type: 'table', columns: ['<img src=x onerror=alert(1)>'], rows: [['<script>alert(1)</script>']] })));
    expect(host.querySelector('img, script')).toBeNull();
    expect(host.textContent).toContain('<script>alert(1)</script>');
  });

  it('does not let a rich block nest inside a rich block', async () => {
    const inner = fence(doc({ type: 'markdown', text: 'deep' }));
    const host = await render(`\`\`\`\`openagents-ui\n${doc({ type: 'markdown', text: inner })}\n\`\`\`\``);
    expect(host.querySelectorAll('[data-rich-reply]')).toHaveLength(1);
  });

  it('switches a chart to its table', async () => {
    const host = await render(fence(doc(fixture.blocks[3])));
    expect(host.querySelector('table')).toBeNull();
    await click(button(host, 'richReply.showData'));
    expect(host.querySelector('table')?.textContent).toContain('typecheck');
  });

  it('drafts a reply to the agent, keeping what was already typed, and sends nothing', async () => {
    const drafts: string[] = [];
    const stop = subscribeComposerPrefill((text) => drafts.push(text));
    draftStore.s1 = 'wait';
    const host = await render(fence(doc(fixture.blocks[13], { type: 'actions', buttons: [{ label: 'Slash', action: 'reply', text: '/clear' }] })), true);
    await click(button(host, 'Ship it'));
    delete draftStore.s1;
    await click(button(host, 'Slash'));
    stop();
    expect(drafts).toEqual(['wait\n\n@alpha ship it', '@alpha /clear']);
  });

  it('asks for required fields, then drafts the answers', async () => {
    const drafts: string[] = [];
    const stop = subscribeComposerPrefill((text) => drafts.push(text));
    const host = await render(fence(doc(fixture.blocks[12])), true);
    await click(button(host, 'richReply.addToReply'));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('richReply.required');
    const input = host.querySelector('input:not([type="checkbox"])') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '2.1.0');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(button(host, 'richReply.addToReply'));
    stop();
    expect(drafts).toEqual(['@alpha Release details\n- Version: 2.1.0\n- Channel: stable\n- Notify the team: richReply.no']);
  });

  it('disables buttons outside a thread', async () => {
    const host = await render(fence(doc(fixture.blocks[13])));
    expect(button(host, 'Ship it').disabled).toBe(true);
  });
});
