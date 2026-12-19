/**
 * Agents as a team of bots, Grok Bot style: each has a job icon, a job name,
 * a line on what it does and a live status. The icon is guessed from the
 * agent's name, role and description, and can be changed (kept per
 * workspace in this browser; departments themselves are on the server).
 */
export const JOB_ICONS = [
  'writer', 'sales', 'scout', 'designer', 'builder', 'marketer', 'support', 'analyst', 'planner', 'reviewer', 'assistant',
] as const;
export type JobIcon = (typeof JOB_ICONS)[number];

/** First match wins; words are matched against name, role, description and purpose. */
const KEYWORDS: [JobIcon, RegExp][] = [
  ['writer', /writ|copy|content|blog|caption|editor/],
  ['sales', /sales|outbound|lead|deal|prospect|crm|closer/],
  ['scout', /scout|research|search|find|crawl|intel/],
  ['designer', /design|brand|logo|figma|visual|image|art/],
  ['builder', /build|dev|code|engineer|web|site|deploy|frontend|backend|claude|codex/],
  ['marketer', /market|social|post|seo|ads|campaign|linkedin/],
  ['support', /support|help|ticket|inbox|reply|customer/],
  ['analyst', /analy|data|report|metric|finance|invoice|account/],
  ['planner', /plan|schedul|calendar|project|ops|chief|coordinat|manager/],
  ['reviewer', /review|qa|check|test|audit/],
];

/** Department a bot sits in, used when its own words say nothing. */
const DEPARTMENT_ICON: Record<string, JobIcon> = { sales: 'sales', marketing: 'marketer', design: 'designer', dev: 'builder' };

export interface BotLike { agentName: string; displayName?: string | null; role?: string | null; description?: string | null; purpose?: string | null }

export function guessIcon(bot: BotLike, departmentId?: string): JobIcon {
  const words = [bot.agentName, bot.displayName, bot.role, bot.description, bot.purpose].filter(Boolean).join(' ').toLowerCase();
  for (const [icon, re] of KEYWORDS) if (re.test(words)) return icon;
  return (departmentId && DEPARTMENT_ICON[departmentId]) || 'assistant';
}

/** One line on what the bot does, from what the agent says about itself. */
export function jobLine(bot: BotLike): string | null {
  const text = (bot.purpose || bot.description || '').trim();
  if (!text) return null;
  const first = text.split(/(?<=[.!?])\s|\n/)[0].trim();
  return first.length > 90 ? `${first.slice(0, 89).trimEnd()}…` : first;
}

export type BotState = 'working' | 'needs-yes' | 'ready' | 'offline' | 'checking';

/** Business words for the upstream availability. */
export function botState(availability: string): BotState {
  switch (availability) {
    case 'busy': return 'working';
    case 'waiting': return 'needs-yes';
    case 'online': return 'ready';
    case 'checking': case 'unverified': return 'checking';
    default: return 'offline';
  }
}

/** Working and waiting bots first, then ready, then the rest; names break ties. */
export function sortBots<T extends BotLike>(bots: T[], stateOf: (b: T) => BotState): T[] {
  const rank: Record<BotState, number> = { 'needs-yes': 0, working: 1, ready: 2, checking: 3, offline: 4 };
  return [...bots].sort((a, b) => rank[stateOf(a)] - rank[stateOf(b)] || a.agentName.localeCompare(b.agentName));
}

const iconsKey = (workspaceId: string) => `muzmesh.bots.icons.${workspaceId}`;

export function loadIcons(workspaceId: string, storage: Pick<Storage, 'getItem'> = localStorage): Record<string, JobIcon> {
  try {
    const parsed = JSON.parse(storage.getItem(iconsKey(workspaceId)) || '{}') as Record<string, string>;
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => (JOB_ICONS as readonly string[]).includes(v))) as Record<string, JobIcon>;
  } catch { return {}; }
}

export function saveIcons(workspaceId: string, icons: Record<string, JobIcon>, storage: Pick<Storage, 'setItem'> = localStorage) {
  try { storage.setItem(iconsKey(workspaceId), JSON.stringify(icons)); } catch { /* storage full or blocked */ }
}
