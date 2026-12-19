'use strict';

const R = require('./result');

/**
 * A runtime's command provider: how one CLI performs the workspace's runtime
 * commands through its own supported interface.
 *
 * The base class is also the provider for every adapter that has none yet: it
 * answers /help and /stop (the bridge does those for everyone) and says
 * plainly that everything else is not supported for this runtime. Subclasses
 * override `supports`, `run`, `nativeCommands` and `runNative`.
 */
class RuntimeCommandProvider {
  /** @param {import('../adapters/base')} adapter */
  constructor(adapter) {
    this.adapter = adapter;
  }

  /** Short runtime label shown to people, e.g. "Claude Code". */
  get runtime() {
    return this.adapter.agentType || 'agent';
  }

  /** Universal commands (catalog.js) this provider performs. */
  supports(_name) {
    return false;
  }

  /**
   * Perform a universal command.
   * @param {string} _name canonical command name
   * @param {string} _args raw argument text
   * @param {{ channel: string, busy: boolean, requester: string|null }} _ctx
   * @returns {Promise<object>} a CommandResult (result.js)
   */
  async run(_name, _args, _ctx) {
    return R.unsupported(`${this.runtime} has no supported interface for this command.`);
  }

  /**
   * The runtime's own commands: built-ins, custom commands and skills, as
   * `{ name, description, argumentHint, source }`. `terminalOnly` lists names
   * the CLI only serves in its interactive terminal UI.
   * @returns {Promise<{ commands: object[], terminalOnly: string[], version?: string }>}
   */
  async nativeCommands(_channel) {
    return { commands: [], terminalOnly: [] };
  }

  /**
   * Run one of the runtime's own commands through the CLI's command dispatch.
   * The default queues it as a turn marked `runtimeCommand`, which adapters
   * deliver to the CLI verbatim (no thread recap, no wrapping), so the CLI's
   * own dispatcher sees `/name args`. Only call this for a name the runtime
   * itself advertised.
   * @returns {Promise<object|null>} a CommandResult, or null when the turn's
   *   own output is the answer
   */
  async runNative(name, args, ctx) {
    await this.adapter._dispatchMessage({
      messageId: '',
      sessionId: ctx.channel,
      senderType: 'human',
      senderName: ctx.requesterName || 'user',
      content: `/${name}${args ? ` ${args}` : ''}`,
      originalContent: `/${name}${args ? ` ${args}` : ''}`,
      mentions: [],
      messageType: 'chat',
      metadata: {},
      runtimeCommand: { name, args },
    });
    return null;
  }

  /** Release anything the provider holds (sidecar processes). */
  async close() {}
}

module.exports = { RuntimeCommandProvider };
