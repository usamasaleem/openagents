import type { WorkspaceAgent } from '@/lib/types';
import type { HouseRule } from './crew';

/**
 * A bot's kit in plain words, from what the workspace already knows:
 * where it works, what it can use, what it knows, and what it thinks with.
 * Apps (Gmail, LinkedIn...) live in the bot's own tools on its machine and
 * are not reported to the workspace yet, so they are never guessed.
 */
export type Where = 'computer' | 'cloud';
export interface Kit {
  where: Where;
  /** The machine or folder it works in, when known. */
  place: string | null;
  engine: string | null;
  model: string | null;
  browser: boolean;
  files: boolean;
  /** Can run things on its computer (only bots that work on one). */
  computer: boolean;
  skills: string[];
}

const ENGINES: Record<string, string> = {
  claude: 'Claude Code', 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', cline: 'Cline',
  goose: 'Goose', kimi: 'Kimi', opencode: 'OpenCode', pi: 'Pi', openclaw: 'OpenClaw', hermes: 'Hermes',
};

const pretty = (id: string) => id.split(/[/:]/).pop()!.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export function kitOf(a: Pick<WorkspaceAgent, 'agentType' | 'nodeId' | 'serverHost' | 'workingDir' | 'model' | 'enabledSkills' | 'runtimeName'>): Kit {
  const skills = a.enabledSkills ?? {};
  const installed = Array.isArray(skills.installed) ? (skills.installed as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  const where: Where = a.nodeId || a.serverHost ? 'computer' : 'cloud';
  const type = (a.agentType || '').toLowerCase();
  return {
    where,
    place: a.serverHost || a.workingDir?.split('/').filter(Boolean).pop() || null,
    engine: a.runtimeName || ENGINES[type] || (a.agentType ? pretty(a.agentType) : null),
    model: a.model,
    browser: skills.browser !== false,
    files: skills.files !== false,
    computer: where === 'computer',
    skills: installed.map(pretty),
  };
}

/** Which house rule governs each thing a bot can use. */
const GOVERNS: Record<string, string[]> = {
  apps: ['external_send', 'spend'],
  computer: ['shell', 'data_delete'],
  files: ['repo_write', 'repo_read', 'data_delete'],
  browser: ['external_send', 'spend'],
};

export function rulesFor(thing: keyof typeof GOVERNS, rules: HouseRule[]): HouseRule[] {
  return rules.filter((r) => GOVERNS[thing].includes(r.kind));
}
