// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('React', React);
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), clear: () => mem.clear() });

/** Minimal renderHook: the latest value is always in result.current. */
function renderHook<T>(hook: () => T) {
  const result = { current: undefined as unknown as T };
  function Probe() { result.current = hook(); return null; }
  const host = document.createElement('div');
  act(() => { createRoot(host).render(React.createElement(Probe)); });
  return { result };
}

const request = vi.fn();
vi.mock('@/lib/api', () => {
  class ApiError extends Error { constructor(public status: number) { super(String(status)); } }
  return { ApiError, workspaceApi: { extensionRequest: (...a: unknown[]) => request(...a) } };
});

import { ApiError } from '@/lib/api';
import { moveAgent } from '../rail/sections';
import { resetBotsStore, useBots } from './store';

const unit = (team: string[]) => ({ name: 'Sales', manager: null, boss: null, boss_name: null, team });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const puts = () => request.mock.calls.filter(([, o]) => o?.method === 'PUT').map(([, o]) => JSON.parse(o.body));

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); resetBotsStore(); request.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

describe('bots store, server-backed departments', () => {
  it('shows the server\'s departments and saves an edit with its revision', async () => {
    request.mockResolvedValueOnce({ units: { sales: unit(['scout']) }, revision: 5 });
    const { result } = renderHook(() => useBots('ws1'));
    await flush();
    expect(result.current.sections.assign).toEqual({ scout: 'sales' });
    expect(result.current.synced).toBe(true);
    request.mockResolvedValueOnce({ units: {}, revision: 6 });
    act(() => { result.current.setSections(moveAgent(result.current.sections, 'writer', 'dev')); });
    await act(async () => { vi.advanceTimersByTime(700); });
    await flush();
    expect(puts()).toHaveLength(1);
    expect(puts()[0].revision).toBe(5);
    expect(puts()[0].units.dev.team).toEqual(['writer']);
  });

  it('does not save collapsing a department', async () => {
    request.mockResolvedValueOnce({ units: { sales: unit(['scout']) }, revision: 5 });
    const { result } = renderHook(() => useBots('ws1'));
    await flush();
    act(() => { result.current.setSections({ ...result.current.sections, sections: result.current.sections.sections.map((s) => ({ ...s, collapsed: false })) }); });
    await act(async () => { vi.advanceTimersByTime(700); });
    expect(puts()).toHaveLength(0);
  });

  it('imports this browser\'s departments once when the server has none', async () => {
    localStorage.setItem('muzmesh.rail.sections.ws1', JSON.stringify({ sections: [], assign: { scout: 'sales' } }));
    request.mockResolvedValueOnce({ units: {}, revision: 0 }).mockResolvedValueOnce({ units: {}, revision: 9 });
    renderHook(() => useBots('ws1'));
    await flush();
    expect(puts()).toHaveLength(1);
    expect(puts()[0]).toMatchObject({ revision: 0, units: { sales: { team: ['scout'] } } });
  });

  it('saves nothing while the server cannot be read', async () => {
    request.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useBots('ws1'));
    await flush();
    expect(result.current.syncError).toBe('load');
    act(() => { result.current.setSections(moveAgent(result.current.sections, 'writer', 'dev')); });
    await act(async () => { vi.advanceTimersByTime(700); });
    expect(puts()).toHaveLength(0);
  });

  it('on a conflict, shows the other person\'s version', async () => {
    request.mockResolvedValueOnce({ units: { sales: unit(['scout']) }, revision: 5 });
    const { result } = renderHook(() => useBots('ws1'));
    await flush();
    request.mockRejectedValueOnce(new (ApiError as unknown as new (s: number) => Error)(409))
      .mockResolvedValueOnce({ units: { sales: unit(['scout', 'closer']) }, revision: 7 });
    act(() => { result.current.setSections(moveAgent(result.current.sections, 'writer', 'dev')); });
    await act(async () => { vi.advanceTimersByTime(700); });
    await flush(); await flush();
    expect(result.current.syncError).toBe('conflict');
    expect(result.current.sections.assign).toEqual({ scout: 'sales', closer: 'sales' });
  });

  it('refuses a save that would empty the server\'s departments', async () => {
    request.mockResolvedValueOnce({ units: { sales: unit(['scout']) }, revision: 5 });
    const { result } = renderHook(() => useBots('ws1'));
    await flush();
    act(() => { result.current.setSections(moveAgent(result.current.sections, 'scout', 'unsorted')); });
    await act(async () => { vi.advanceTimersByTime(700); });
    expect(puts()).toHaveLength(0);
    expect(result.current.syncError).toBe('wipe');
  });
});
