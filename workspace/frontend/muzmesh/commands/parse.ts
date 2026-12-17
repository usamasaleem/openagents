import type { CommandSpec } from './types';

export interface SlashInput {
  /** Agent named by a leading `@agent`, if any. */
  agent: string | null;
  /** Text after the `@agent ` prefix and before the command (always ''), kept so the menu can rebuild the draft. */
  prefix: string;
  /** Command name typed so far, without the slash. */
  name: string;
  /** Arguments, once a space follows the name; null while still typing the name. */
  args: string | null;
}

const SLASH = /^(@([^\s@]+)\s+)?\/([A-Za-z0-9._-]*)(?:\s+([\s\S]*))?$/;

/** A draft is a slash command only when it begins with `/` or `@agent /`. Anything else stays a normal message. */
export function parseSlash(text: string): SlashInput | null {
  const m = SLASH.exec(text.trimStart());
  if (!m) return null;
  const hasSpace = /^(@[^\s@]+\s+)?\/[A-Za-z0-9._-]*\s/.test(text.trimStart());
  return { agent: m[2] ?? null, prefix: m[1] ?? '', name: m[3], args: hasSpace ? (m[4] ?? '').trim() : null };
}

export function findCommand(commands: CommandSpec[], name: string): CommandSpec | null {
  const n = name.toLowerCase();
  return commands.find((c) => c.name.toLowerCase() === n || (c.aliases ?? []).some((a) => a.toLowerCase() === n)) ?? null;
}

export function filterCommands(commands: CommandSpec[], typed: string): CommandSpec[] {
  const q = typed.toLowerCase();
  if (!q) return commands;
  const starts = commands.filter((c) => c.name.toLowerCase().startsWith(q) || (c.aliases ?? []).some((a) => a.toLowerCase().startsWith(q)));
  const rest = commands.filter((c) => !starts.includes(c) && (c.name.toLowerCase().includes(q) || (c.description ?? '').toLowerCase().includes(q)));
  return [...starts, ...rest];
}
