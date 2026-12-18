// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({
  ws: { workspace: {workspaceId: 'ws'}, currentUser: {id: 'me'}, browserTabs: [] as any[], currentSessionId: 'dm:me,bot', activeSessionIds: new Set<string>(), refreshBrowserTabs: vi.fn() },
  layout: { selectedBrowser: null as any, showBrowserPreview: false, browserView: null as string | null, browserWatchOnly: false, setSelectedBrowser: vi.fn(), setBrowserView: vi.fn() },
  open: vi.fn(),
}));
vi.mock('@/lib/workspace-context', () => ({ useWorkspace: () => h.ws }));
vi.mock('@/components/layout/layout-context', () => ({ useLayout: () => h.layout }));
vi.mock('@/lib/thread-artifacts', () => ({ openArtifactPreview: h.open }));
vi.mock('@/lib/i18n', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/artifacts/browser-thumbnail', () => ({ BrowserThumbnail: ({ tabId, refreshMs }: any) => React.createElement('span', { 'data-thumbnail': tabId, 'data-refresh': refreshMs }) }));
vi.mock('@/components/artifacts/browser-artifact-preview', () => ({ BrowserArtifactPreview: ({ tabId }: any) => React.createElement('div', { 'data-preview': tabId }) }));
import { ThreadLiveBrowser } from '@/components/chat/thread-live-browser';
let root: Root, host: HTMLDivElement;
const tab = (id = 'tab', channel = 'dm:me,bot') => ({ id, status: 'active', createdBy: 'openagents:bot', artifactChannels: [channel], url: 'https://example.com', liveUrl: 'https://browser.example/live', lastActiveAt: '2026-10-16T06:00:00Z', activity: {actor: 'openagents:bot', action: 'navigate', at: new Date().toISOString(), channel} as any });
const render = async () => { await act(async () => root.render(React.createElement(ThreadLiveBrowser))); };
beforeEach(() => {
  vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.useFakeTimers(); vi.clearAllMocks();
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value)}); h.ws.currentSessionId = 'dm:me,bot'; h.ws.currentUser.id = 'me';
  h.ws.browserTabs = []; h.ws.activeSessionIds = new Set(['dm:me,bot']); h.ws.refreshBrowserTabs.mockResolvedValue(undefined);
  h.layout.selectedBrowser = null; h.layout.showBrowserPreview = false; h.layout.browserView = null; h.layout.browserWatchOnly = false;
  h.layout.setBrowserView.mockImplementation((view, browser, watchOnly = false) => {
    h.layout.browserWatchOnly = watchOnly;
    h.layout.browserView = view;
    if (view === 'closed' || browser === null) h.layout.selectedBrowser = null;
    else if (browser) h.layout.selectedBrowser = browser;
    root.render(React.createElement(ThreadLiveBrowser));
  });
  h.layout.setSelectedBrowser.mockImplementation(value => { h.layout.selectedBrowser = value; });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const click = async (label: string) => { await act(async () => (host.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement).click()); };
const press = async (key: string) => { await act(async () => host.querySelector('[role="separator"]')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))); };

it('docks beside the conversation, gives the width back when floated or closed, and remembers it', async () => {
  const widths: number[] = [];
  const onDockWidth = (width: number) => widths.push(width);
  h.ws.browserTabs = [tab()];
  h.layout.setBrowserView.mockImplementation((view) => { h.layout.browserView = view; root.render(React.createElement(ThreadLiveBrowser, { onDockWidth })); });
  await act(async () => root.render(React.createElement(ThreadLiveBrowser, { onDockWidth })));
  await click('mzBrowserWindow.dock');
  const aside = host.querySelector('aside')!;
  expect(aside.getAttribute('data-browser-overlay')).toBe('docked');
  expect(aside.style.width).toBe('520px');
  expect(widths.at(-1)).toBe(520);
  // Docked it is the full browser with controls, not the inert thumbnail.
  expect(host.querySelector('[data-preview="tab"]')).not.toBeNull();
  expect(JSON.parse(localStorage.getItem('muzmesh:browser-window')!).docked).toBe(true);
  await click('mzBrowserWindow.undock');
  expect(aside.getAttribute('data-browser-overlay')).toBe('compact');
  expect(widths.at(-1)).toBe(0);
  await click('mzBrowserWindow.dock');
  await click('common.close');
  expect(widths.at(-1)).toBe(0);
});

it('resizes from the keyboard handle, never below the minimum, and double-click resets', async () => {
  h.ws.browserTabs = [tab()]; await render();
  const aside = () => host.querySelector('aside')!;
  vi.spyOn(aside(), 'getBoundingClientRect').mockReturnValue({ width: 400, height: 360 } as DOMRect);
  await press('ArrowLeft');
  expect(aside().style.width).toBe('420px');
  await press('ArrowDown');
  expect(aside().style.height).toBe('380px');
  vi.spyOn(aside(), 'getBoundingClientRect').mockReturnValue({ width: 285, height: 360 } as DOMRect);
  await press('ArrowRight');
  expect(aside().style.width).toBe('280px');
  await act(async () => host.querySelector('[role="separator"]')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  expect(aside().style.width).toBe('');
});

it('offers no handles or dock button while minimized or full screen', async () => {
  h.ws.browserTabs = [tab()];
  await act(async () => root.render(React.createElement(ThreadLiveBrowser, { onDockWidth: () => {} })));
  await click('threadLiveBrowser.expand');
  expect(host.querySelector('[role="separator"]')).toBeNull();
  expect(host.querySelector('[aria-label="mzBrowserWindow.dock"]')).toBeNull();
});
