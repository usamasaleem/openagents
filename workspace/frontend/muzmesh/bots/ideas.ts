import type { WorkspaceIssue } from '@/lib/types';
import type { BotState } from './jobs';
import type { BotWork } from './crew';
import type { Promise_ } from '../promises/promise';
import { needsAttention } from '../promises/promise';

/**
 * Ideas are tasks with the `idea` label. Anyone can raise one: a bot
 * suggests something to the bosses, or a boss suggests something to a bot
 * (`to:<bot>`). A boss decides: "Yes" turns it into a normal task
 * (`idea` swapped for `was-idea`), "Not now" closes it and keeps the label.
 */
export const IDEA = 'idea';
export const WAS_IDEA = 'was-idea';
const TO = /^to:\s*(.+)$/i;

export const isIdea = (i: WorkspaceIssue) => (i.labels ?? []).some((l) => l.toLowerCase() === IDEA);

export interface Idea {
  issue: WorkspaceIssue;
  /** Bot name when a bot raised it; null when a person did. */
  fromBot: string | null;
  fromName: string;
  /** The bot a person addressed it to, if any. */
  to: string | null;
  /** First line of the description: the reason. */
  why: string | null;
}

export function toIdea(issue: WorkspaceIssue): Idea {
  const by = issue.created_by || '';
  const human = by.startsWith('human:');
  const fromBot = human ? null : by.split(':').pop() || by;
  const to = (issue.labels ?? []).map((l) => TO.exec(l)?.[1]?.trim()).find(Boolean) ?? null;
  const why = (issue.description || '').split('\n').map((l) => l.trim()).find(Boolean) ?? null;
  return { issue, fromBot, fromName: issue.created_by_name || (fromBot ?? by.slice(6).split('@')[0]), to, why };
}

/** Open ideas, newest first, plus how the last ones were decided. */
export function ideaBoard(issues: WorkspaceIssue[]) {
  const ideas = issues.filter(isIdea);
  const open = ideas.filter((i) => i.status !== 'closed').map(toIdea)
    .sort((a, b) => b.issue.created_at.localeCompare(a.issue.created_at));
  const fromBots = open.filter((i) => i.fromBot);
  const fromBosses = open.filter((i) => !i.fromBot);
  const declined = ideas.filter((i) => i.status === 'closed').length;
  const accepted = issues.filter((i) => (i.labels ?? []).includes(WAS_IDEA)).length;
  return { fromBots, fromBosses, accepted, declined };
}

/** Labels after "Yes": no longer an idea, but remember where it came from. */
export const acceptLabels = (labels: string[] = []) => [...labels.filter((l) => l.toLowerCase() !== IDEA), WAS_IDEA];

export type AdviceKind = 'atRisk' | 'idle' | 'offline' | 'noRules' | 'trust' | 'noBoss' | 'noJob';
export interface Advice { kind: AdviceKind; count: number; name?: string; detail?: string; agent?: string }

interface BotFacts { agentName: string; label: string; ownerEmail?: string | null; description?: string | null; state: BotState; work: BotWork }

/**
 * What would help the bosses right now, worked out from the team's own
 * data (no model call). Most useful first; the page shows the top few.
 */
export function advise(bots: BotFacts[], promises: Promise_[], rulesCount: number): Advice[] {
  const out: (Advice & { w: number })[] = [];
  const risky = promises.filter((p) => !isIdea(p.issue) && needsAttention(p));
  if (risky.length) out.push({ w: 100, kind: 'atRisk', count: risky.length, detail: risky[0].issue.title });
  const idle = bots.filter((b) => b.state === 'ready' && b.work.on.length === 0 && b.work.queued === 0);
  if (idle.length && risky.length) out.push({ w: 90, kind: 'idle', count: idle.length, name: idle[0].label, agent: idle[0].agentName, detail: risky[0].issue.title });
  const off = bots.filter((b) => b.state === 'offline');
  if (bots.length && off.length === bots.length) out.push({ w: 85, kind: 'offline', count: off.length });
  if (bots.length && rulesCount === 0) out.push({ w: 70, kind: 'noRules', count: 0 });
  // A bot that keeps asking and always gets a yes has earned some trust.
  const trusted = bots.filter((b) => b.work.asked >= 5 && b.work.approved === b.work.asked);
  if (trusted.length) out.push({ w: 65, kind: 'trust', count: trusted[0].work.asked, name: trusted[0].label, agent: trusted[0].agentName });
  const noBoss = bots.filter((b) => !b.ownerEmail);
  if (noBoss.length) out.push({ w: 60, kind: 'noBoss', count: noBoss.length, name: noBoss[0].label, agent: noBoss[0].agentName });
  const noJob = bots.filter((b) => !b.description?.trim());
  if (noJob.length) out.push({ w: 50, kind: 'noJob', count: noJob.length, name: noJob[0].label, agent: noJob[0].agentName });
  return out.sort((a, b) => b.w - a.w).map(({ w: _w, ...a }) => a);
}
