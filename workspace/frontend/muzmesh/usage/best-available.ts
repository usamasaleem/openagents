'use client';
/**
 * "Best available" agent pick for the composer's @ menu.
 *
 * Among agents of the same runtime (Claude, Codex, ...) that the person could already pick,
 * the one whose subscription has the most room left wins, using only provider-reported 5-hour
 * and weekly windows. Unknown readings are never guessed: they rank after known ones. Picking
 * still inserts that concrete agent, so the person always sees who they are sending to, and the
 * server still decides permissions and device consent on send.
 */
import { useEffect, useState } from 'react';
import { workspaceApi } from '@/lib/api';
import type { AgentAvailability } from '@/lib/collab';
import type { WorkspaceAgent } from '@/lib/types';

export interface AgentHeadroom {
  accountId: string;
  provider: string;
  label: string | null;
  accountEmail: string | null;
  isOwn: boolean | null;
  health: string | null;
  fiveHourUsedPercent: number | null;
  weeklyUsedPercent: number | null;
  /** 100 - the tighter window's used %, or null when the provider gave no reading. */
  headroom: number | null;
  basis: 'provider' | 'unknown';
  limitedBy: 'five_hour' | 'seven_day' | null;
  resetsAt: string | null;
  observedAt: string | null;
}

export interface HeadroomResponse {
  generatedAt: string;
  agents: Record<string, AgentHeadroom>;
}

export interface BestPick {
  runtime: string;
  headroom: AgentHeadroom | null;
}

const CACHE_MS = 60_000;
let cache: { workspace: string; at: number; data: Record<string, AgentHeadroom> } | null = null;
let inflight: Promise<Record<string, AgentHeadroom>> | null = null;

async function loadHeadroom(): Promise<Record<string, AgentHeadroom>> {
  const workspace = workspaceApi.currentWorkspaceId?.() ?? '';
  if (!workspace || !workspaceApi.isConfigured?.()) return {};
  if (cache && cache.workspace === workspace && Date.now() - cache.at < CACHE_MS) return cache.data;
  inflight ??= workspaceApi
    .extensionRequest<HeadroomResponse>(`/v1/usage/headroom?${new URLSearchParams({ network: workspace })}`)
    .then((res) => {
      const data = res?.agents ?? {};
      cache = { workspace, at: Date.now(), data };
      return data;
    })
    .catch(() => ({})) // Older server or no access: the menu works as before, just without the pick.
    .finally(() => { inflight = null; });
  return inflight;
}

/** Headroom per agent name, fetched while the @ menu is open (shared 60 s cache). */
export function useAgentHeadroom(enabled: boolean): Record<string, AgentHeadroom> {
  const [data, setData] = useState<Record<string, AgentHeadroom>>(() => cache?.data ?? {});
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void loadHeadroom().then((next) => { if (live) setData(next); });
    return () => { live = false; };
  }, [enabled]);
  return data;
}

/** "@be", "@bes", "@best" list every candidate so the best ones can be picked by name. */
export function isBestQuery(filter: string): boolean {
  const f = filter.trim().toLowerCase();
  return f.length >= 2 && 'best'.startsWith(f);
}

function runtimeOf(agent: WorkspaceAgent, room: AgentHeadroom | undefined): string | null {
  const type = (agent.agentType || '').replace(/^cloud:/, '').toLowerCase();
  if (type) return type;
  return room?.provider ?? null;
}

function tier(availability: AgentAvailability): number {
  if (availability === 'online' || availability === 'unverified' || availability === 'checking') return 0;
  if (availability === 'busy' || availability === 'waiting') return 1;
  return 2;
}

/** Lower sorts first: reachable before busy before unreachable, then more room, unknown last. */
function score(agent: WorkspaceAgent, room: AgentHeadroom | undefined, availabilityOf: (a: WorkspaceAgent) => AgentAvailability): [number, number] {
  const known = room?.basis === 'provider' && room.headroom != null;
  return [tier(availabilityOf(agent)), known ? -(room!.headroom as number) : 1];
}

function compare(a: [number, number], b: [number, number]): number {
  return a[0] - b[0] || a[1] - b[1];
}

/**
 * The best agent per runtime among `candidates`. A runtime gets a pick only when there is a real
 * choice (two or more agents) and the winner strictly beats the runner-up and is reachable, so
 * the badge never marks an arbitrary tie.
 */
export function pickBest(
  candidates: WorkspaceAgent[],
  headroom: Record<string, AgentHeadroom>,
  availabilityOf: (agent: WorkspaceAgent) => AgentAvailability,
): Map<string, BestPick> {
  const groups = new Map<string, WorkspaceAgent[]>();
  for (const agent of candidates) {
    const runtime = runtimeOf(agent, headroom[agent.agentName]);
    if (!runtime) continue;
    groups.set(runtime, [...(groups.get(runtime) ?? []), agent]);
  }
  const best = new Map<string, BestPick>();
  for (const [runtime, agents] of groups) {
    if (agents.length < 2) continue;
    const ranked = agents
      .map((agent) => ({ agent, s: score(agent, headroom[agent.agentName], availabilityOf) }))
      .sort((x, y) => compare(x.s, y.s));
    const [first, second] = ranked;
    if (first.s[0] === 2 || compare(first.s, second.s) === 0) continue;
    best.set(first.agent.agentName, { runtime, headroom: headroom[first.agent.agentName] ?? null });
  }
  return best;
}

/** Best picks first (so Enter takes one), everyone else in their existing order. */
export function bestFirst(agents: WorkspaceAgent[], best: Map<string, BestPick>): WorkspaceAgent[] {
  if (best.size === 0) return agents;
  return [...agents.filter((a) => best.has(a.agentName)), ...agents.filter((a) => !best.has(a.agentName))];
}
// timing check
