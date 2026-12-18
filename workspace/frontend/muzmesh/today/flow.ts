/**
 * Today experiment (muzmesh/plans/ops-workspace-master-plan.md, "First minute
 * on Today"): the Friday post journey with example data. Pure helpers so the
 * rules are tested apart from the screen. Nothing here is saved or posted.
 */

export type Pick = 'a' | 'b';
export type Handoff = 'none' | 'drafting' | 'waiting' | 'accepted' | 'returned';

/** Example content, labelled as such on screen. Every claim is the real offer. */
export const OPENINGS: Record<Pick, { full: string; short: string }> = {
  a: {
    full: 'Most small businesses wait months for a website. Yours can be live in five business days.',
    short: 'Months for a website? Yours can be live in five business days.',
  },
  b: {
    full: 'Five business days. That is how long it takes to go from no website to a launched brand.',
    short: 'Five business days, from no website to a launched brand.',
  },
};

export const BODY = 'The 5-Day Launch Kit: logo, brand, website, the words and your first posts. $500 to set up, $200 a month. AI-assisted, built on brand.';

/** Brand v2 section 9: words we never use. */
export const BANNED_WORDS = [
  'revolutionary', 'unlock', 'seamless', 'supercharge', 'cutting-edge', 'ai-powered', 'game-changer',
  'elevate', 'leverage', 'world-class', 'pixel-perfect',
];
const BANNED_PHRASES = ['designed by people', 'made by people', 'human-led', 'handcrafted', 'built by humans'];
const EMOJI = /\p{Extended_Pictographic}/u;

export interface VoiceResult { passed: boolean; problems: string[] }

/** A real check of the copy against the brand's voice rules. */
export function voiceCheck(text: string): VoiceResult {
  const lower = text.toLowerCase();
  const problems: string[] = [];
  for (const w of BANNED_WORDS) if (new RegExp(`(^|[^a-z])${w.replace('-', '[- ]')}([^a-z]|$)`).test(lower)) problems.push(w);
  for (const p of BANNED_PHRASES) if (lower.includes(p)) problems.push(p);
  if (EMOJI.test(text)) problems.push('emoji');
  return { passed: problems.length === 0, problems };
}

export function opening(pick: Pick, shortened: boolean): string {
  return shortened ? OPENINGS[pick].short : OPENINGS[pick].full;
}

/** Version label for what is being approved: A1, A2 (shortened), B1, B2. */
export function versionLabel(pick: Pick, shortened: boolean): string {
  return `${pick.toUpperCase()}${shortened ? 2 : 1}`;
}

/** Words removed and added between two openings, for "See what changed". */
export function wordDiff(before: string, after: string): { removed: string[]; added: string[] } {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9$ ]/g, '').split(/\s+/).filter(Boolean);
  const b = norm(before); const a = norm(after);
  return { removed: b.filter((w) => !a.includes(w)), added: a.filter((w) => !b.includes(w)) };
}

/** Which handoff moves are allowed from each state. */
const MOVES: Record<Handoff, Handoff[]> = {
  none: ['drafting'],
  drafting: ['none', 'waiting'],
  waiting: ['accepted', 'returned'],
  accepted: [],
  returned: ['drafting'],
};

export function canMove(from: Handoff, to: Handoff): boolean {
  return MOVES[from].includes(to);
}
