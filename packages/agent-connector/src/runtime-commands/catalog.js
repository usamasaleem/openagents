'use strict';

/**
 * The runtime command catalog: the slash commands every agent answers the same
 * way in the workspace, whatever CLI runs it.
 *
 * Each command here is a *runtime operation* a provider performs through its
 * CLI's supported interface (Claude Code's stream-json control protocol,
 * Codex's app-server JSON-RPC, OpenCode's Agent Client Protocol). None of them
 * is ever sent to the model as a prompt. A provider that has no supported
 * interface for one says so (status `unsupported`) — it never falls back to
 * prompting.
 *
 * Runtime-specific commands (a CLI's own built-ins, the user's custom commands
 * and skills) come from the provider's `nativeCommands()` and run through the
 * CLI's own command dispatch.
 */

/** @typedef {{ name: string, description: string, argumentHint?: string, aliases?: string[], mutates?: boolean, ownerOnly?: boolean }} CommandSpec */

/** @type {CommandSpec[]} */
const UNIVERSAL_COMMANDS = [
  { name: 'help', description: 'List the commands this agent supports' },
  { name: 'status', description: 'Runtime, version, account and session status' },
  { name: 'model', description: 'Show or switch the model for this thread', argumentHint: '[model]' },
  { name: 'effort', description: 'Show or set the reasoning effort for this thread', argumentHint: '[level]' },
  { name: 'context', description: 'Context window utilization for this thread' },
  { name: 'compact', description: 'Compact this thread\'s conversation', argumentHint: '[focus instructions]', mutates: true },
  { name: 'clear', description: 'Start a fresh conversation in this thread', aliases: ['new', 'reset'], mutates: true },
  { name: 'usage', description: 'Subscription usage and rate limits', ownerOnly: true },
  { name: 'cost', description: 'Tokens and cost of this thread\'s session' },
  { name: 'mcp', description: 'MCP server status' },
  { name: 'skills', description: 'Skills and custom commands available to this agent' },
  { name: 'config', description: 'Effective runtime configuration', ownerOnly: true },
  { name: 'stop', description: 'Stop the current task in this thread' },
];

const UNIVERSAL_BY_NAME = new Map();
for (const spec of UNIVERSAL_COMMANDS) {
  UNIVERSAL_BY_NAME.set(spec.name, spec);
  for (const alias of spec.aliases || []) UNIVERSAL_BY_NAME.set(alias, spec);
}

/**
 * Commands that drive a terminal UI or the CLI's own credentials. They are
 * answered as unsupported for every runtime, with this reason, even when the
 * CLI lists them.
 */
const POLICY_BLOCKED = new Map([
  ['login', 'Sign in from the agent\'s settings in OpenAgents (or `agn login`), not from the chat.'],
  ['logout', 'Sign out from the agent\'s settings in OpenAgents (or the CLI on that device), not from the chat.'],
  ['exit', 'The agent keeps running between messages; use /stop to end the current task.'],
  ['quit', 'The agent keeps running between messages; use /stop to end the current task.'],
]);

const COMMAND_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,79}$/;
const MAX_ARGS_LENGTH = 4000;

/**
 * Split `/name args` into its parts. Returns null when the text is not a
 * command (a literal `//text`, or no valid name).
 * @param {string} text
 * @returns {{ name: string, args: string } | null}
 */
function parseCommandLine(text) {
  const raw = String(text || '').trim();
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  const m = raw.slice(1).match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  const name = m[1];
  if (!COMMAND_NAME_RE.test(name)) return null;
  return { name, args:(m[2] || '').trim().slice(0, MAX_ARGS_LENGTH) };
}

/** The universal spec a name (or alias) refers to, or null. */
function universalCommand(name) {
  return UNIVERSAL_BY_NAME.get(String(name || '').toLowerCase()) || null;
}

/** A name safe to hand a CLI's command dispatch, or null. */
function cleanCommandName(name) {
  const n = String(name || '').replace(/^\//, '').trim();
  return COMMAND_NAME_RE.test(n) ? n : null;
}

/** An effort level safe to put on a CLI's command line, or null. */
function cleanEffort(value) {
  const effort = String(value || '').trim().toLowerCase();
  return /^[a-z][a-z0-9_-]{0,31}$/.test(effort) ? effort : null;
}

/** A model id safe to put on a CLI's command line, or null. */
function cleanModel(value) {
  const model = String(value || '').trim();
  return /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]{0,127}$/.test(model) ? model : null;
}

module.exports = {
  UNIVERSAL_COMMANDS,
  POLICY_BLOCKED,
  parseCommandLine,
  universalCommand,
  cleanCommandName,
  cleanEffort,
  cleanModel,
};
