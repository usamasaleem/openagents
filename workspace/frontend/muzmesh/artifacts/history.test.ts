// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ workspaceApi: { currentWorkspaceId: () => 'ws', extensionRequest: request } }));
vi.mock('@/lib/i18n', () => ({ useT: () => (key: string) => key }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ArtifactHistory } from './history';
import { ArtifactComments } from './comments';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const rev = (number: number) => ({ id: `r${number}`, number, parentId: null, author: 'openagents:alpha', sha256: `sha${number}`, size: 10, contentType: 'text/html', note: null, createdAt: null });

afterEach(() => { request.mockReset(); vi.useRealTimers(); });

describe('artifact history', () => {
  it('reloads the preview when another agent adds a version, not on first load', async () => {
    vi.useFakeTimers();
    request.mockResolvedValue({ revisions: [rev(1)] });
    const onChanged = vi.fn();
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => { root.render(createElement(ArtifactHistory, { fileId: 'f1', onChanged })); });
    expect(onChanged).not.toHaveBeenCalled();
    request.mockResolvedValue({ revisions: [rev(2), rev(1)] });
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(onChanged).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });

  it('restores against the version on screen, so a newer one is not overwritten', async () => {
    const { restoreRevision } = await import('./api');
    request.mockResolvedValue({});
    await restoreRevision('f1', 'r1', 'sha2');
    const [path, init] = request.mock.calls[0];
    expect(path).toBe('/v1/muzmesh/artifacts/files/f1/restore');
    expect(JSON.parse(init.body)).toEqual({ network: 'ws', revision_id: 'r1', base_sha256: 'sha2' });
  });

  it('offers accept and reject for a proposal, against the current version', async () => {
    const proposal = { ...rev(3), status: 'proposed' as const };
    request.mockImplementation(async (path: string) => (path.includes('/revisions') ? { revisions: [proposal, { ...rev(2), status: 'published' }, rev(1)] } : {}));
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(createElement(ArtifactHistory, { fileId: 'f1', onChanged: vi.fn() })); });
    expect(host.querySelector('[aria-label="artifactHistory.pending"]')?.textContent).toBe('1');
    await act(async () => { (host.querySelector('button') as HTMLButtonElement).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const accept = document.querySelector('[aria-label="artifactHistory.accept v3"]') as HTMLButtonElement;
    expect(document.querySelector('[aria-label="artifactHistory.restore v3"]')).toBeNull();
    await act(async () => { accept.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const call = request.mock.calls.find(([path]) => String(path).endsWith('/proposals/accept'))!;
    expect(JSON.parse(call[1].body)).toMatchObject({ revision_id: 'r3', base_sha256: 'sha2' });
    act(() => root.unmount());
    host.remove();
  });

  it('lists open comments with their quote and resolves one', async () => {
    const comment = { id: 'c1', revisionId: 'r1', quote: 'the intro', body: 'Too vague', author: 'human:mia@acme.test', resolvedBy: null, resolvedAt: null, createdAt: null };
    request.mockImplementation(async (path: string) => (path.includes('/comments?') ? { comments: [comment] } : {}));
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(createElement(ArtifactComments, { fileId: 'f1' })); });
    await act(async () => { (host.querySelector('button') as HTMLButtonElement).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(document.body.textContent).toContain('the intro');
    expect(document.body.textContent).toContain('Too vague');
    await act(async () => { (document.querySelector('[aria-label="artifactComments.resolve"]') as HTMLButtonElement).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const call = request.mock.calls.find(([path]) => String(path).endsWith('/comments/c1/resolve'))!;
    expect(JSON.parse(call[1].body)).toMatchObject({ resolved: true });
    act(() => root.unmount());
    host.remove();
  });

  it('keeps HTML previews off the app origin', () => {
    // Opaque-origin frames can run a calculator but can't read the session or call the API as the viewer.
    const body = readFileSync('components/artifacts/artifact-body.tsx', 'utf8');
    expect(body).toMatch(/srcDoc=\{loaded\.text\} sandbox="allow-scripts"/);
    expect(body).not.toMatch(/allow-same-origin/);
  });
});
