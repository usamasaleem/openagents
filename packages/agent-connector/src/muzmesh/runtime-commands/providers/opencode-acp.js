'use strict';

/**
 * OpenCode 2.x runtime commands, over the Agent Client Protocol (`opencode
 * acp`), the interface the OpenCode adapter already drives its turns through
 * (adapters/opencode-acp.js). Verified against OpenCode 2.4.0:
 *
 *   initialize                    agentInfo (version), session capabilities
 *   session/new | session/resume  configOptions: model, effort (category
 *                                 thought_level), mode — set_config_option
 *   available_commands_update     the commands OpenCode offers (init, review,
 *                                 goal, automation, compact + custom commands)
 *   session/prompt "/name args"   ACP's way to run an advertised command
 *
 * The adapter runs one `acp` process per message, so a /model or /effort
 * choice is stored for the thread and set on the session at its next turn.
 * A command's own process is started for /compact, /status and discovery.
 * OpenCode reports no subscription usage or MCP status over ACP; those
 * commands answer as unsupported.
 */

const { spawn } = require('child_process');
const { AcpClient } = require('../../../adapters/acp-client');
const R = require('../result');
const { RuntimeCommandProvider } = require('../provider');
const { cleanEffort } = require('../catalog');

const ACP_PROTOCOL_VERSION = 1;
const RPC_TIMEOUT_MS = 60000;
const COMMAND_TIMEOUT_MS = 4 * 60 * 1000;
const COMMANDS_SETTLE_MS = 1500;
const INFO_TTL_MS = 5 * 60 * 1000;
const IS_WINDOWS = process.platform === 'win32';

const SUPPORTED = new Set(['status', 'model', 'effort', 'context', 'compact', 'clear', 'cost', 'skills', 'config']);

/**
 * Called by the ACP runner for every live `session/update` of a turn: keeps
 * what OpenCode advertised (commands) and measured (usage) for this thread.
 */
function noteSessionUpdate(adapter, channel, params) {
  const update = params && params.update;
  if (!update || !adapter) return;
  if (update.sessionUpdate === 'available_commands_update' && Array.isArray(update.availableCommands)) {
    adapter._acpAdvertised = { at: Date.now(), commands: update.availableCommands };
  } else if (update.sessionUpdate === 'usage_update') {
    adapter._lastTurnUsage = adapter._lastTurnUsage || {};
    adapter._lastTurnUsage[channel] = { usage: update, at: Date.now() };
  }
}

class OpenCodeAcpCommandProvider extends RuntimeCommandProvider {
  get runtime() {
    return 'OpenCode';
  }

  supports(name) {
    return SUPPORTED.has(name);
  }

  _cli() {
    const cli = typeof this.adapter._opencodeV2 === 'function' ? this.adapter._opencodeV2() : null;
    if (!cli || !cli.bin) throw new Error('OpenCode 2.x is not on this device');
    return cli;
  }

  _runner() {
    return this.adapter._acpRunner();
  }

  _sessionFor(channel) {
    const entry = this._runner()._sessions[channel];
    return (entry && entry.sessionId) || null;
  }

  /**
   * Start `opencode acp`, open the thread's session (or a new one when
   * `resume` is false or there is none), run `fn`, end the process.
   */
  async _withSession(channel, fn, { resume = true } = {}) {
    const cli = this._cli();
    const runner = this._runner();
    const cwd = this.adapter._resolveCwd();
    const proc = spawn(cli.bin, ['acp'], {
      cwd, env: runner._env(), stdio: ['pipe', 'pipe', 'pipe'], detached: !IS_WINDOWS, windowsHide: true,
    });
    proc.stderr.on('data', () => {});
    const updates = [];
    let replaying = false;
    const client = new AcpClient(proc, {
      onNotification: (method, params) => {
        if (method !== 'session/update') return;
        noteSessionUpdate(this.adapter, channel, params);
        if (!replaying) updates.push(params.update || {});
      },
      // Commands never need a permission: refuse anything OpenCode asks.
      onRequest: async (method) => {
        if (method === 'session/request_permission') return { outcome: { outcome: 'cancelled' } };
        throw new Error('not supported by this client');
      },
    });
    let createdId = null;
    try {
      const init = await client.request('initialize', {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'openagents', version: '0' },
      }, { timeoutMs: RPC_TIMEOUT_MS });
      this._version = (init && init.agentInfo && init.agentInfo.version) || this._version || null;
      const caps = (init && init.agentCapabilities) || {};
      const existing = resume ? this._sessionFor(channel) : null;
      let opened;
      let sessionId;
      if (existing && caps.sessionCapabilities && caps.sessionCapabilities.resume) {
        opened = await client.request('session/resume', { sessionId: existing, cwd, mcpServers: [] }, { timeoutMs: RPC_TIMEOUT_MS });
        sessionId = existing;
      } else if (existing && caps.loadSession) {
        replaying = true;
        opened = await client.request('session/load', { sessionId: existing, cwd, mcpServers: [] }, { timeoutMs: RPC_TIMEOUT_MS });
        replaying = false;
        sessionId = existing;
      } else {
        opened = await client.request('session/new', { cwd, mcpServers: [] }, { timeoutMs: RPC_TIMEOUT_MS });
        sessionId = opened && opened.sessionId;
        createdId = sessionId;
      }
      const session = {
        id: sessionId,
        existing: Boolean(existing),
        options: (opened && opened.configOptions) || [],
        updates,
        canDelete: Boolean(caps.sessionCapabilities && caps.sessionCapabilities.delete),
      };
      return await fn(client, session);
    } finally {
      // A session opened only to answer a command is not left in the user's list.
      if (createdId) {
        await client.request('session/delete', { sessionId: createdId }, { timeoutMs: 5000 }).catch(() => {});
      }
      client.close('command finished');
      try { if (IS_WINDOWS) proc.kill(); else process.kill(-proc.pid, 'SIGTERM'); } catch { try { proc.kill(); } catch {} }
    }
  }

  _option(session, id) {
    return (session.options || []).find((o) => o && o.id === id) || null;
  }

  /** model / effort / mode options of the thread's session, cached briefly. */
  async _options(channel) {
    const cached = this._optionsCache && this._optionsCache[channel];
    if (cached && Date.now() - cached.at < INFO_TTL_MS) return cached.options;
    const options = await this._withSession(channel, async (_c, s) => s.options);
    this._optionsCache = { ...(this._optionsCache || {}), [channel]: { at: Date.now(), options } };
    return options;
  }

  // ------------------------------------------------------------------
  // Commands
  // ------------------------------------------------------------------

  async nativeCommands(channel) {
    let advertised = this.adapter._acpAdvertised;
    if (!advertised || Date.now() - advertised.at > INFO_TTL_MS) {
      await this._withSession(channel, async () => {
        // OpenCode sends its commands right after the session opens.
        await new Promise((r) => setTimeout(r, COMMANDS_SETTLE_MS));
      });
      advertised = this.adapter._acpAdvertised;
    }
    const commands = ((advertised && advertised.commands) || []).map((c) => ({
      name: c.name,
      description: c.description || '',
      argumentHint: (c.input && c.input.hint) || '',
      source: 'native',
    }));
    return { version: this._version || null, terminalOnly: ['exit', 'quit', 'themes', 'editor', 'sessions', 'share', 'unshare'], commands };
  }

  async run(name, args, ctx) {
    const ch = ctx.channel;
    switch (name) {
      case 'status': return this._status(ch);
      case 'model': return this._model(ch, args);
      case 'effort': return this._effort(ch, args);
      case 'context': return this._context(ch);
      case 'compact': return this._compact(ch, args);
      case 'clear': return this._clear(ch);
      case 'cost': return this._cost(ch);
      case 'skills': return this._skills(ch);
      case 'config': return this._config(ch);
      default: return R.unsupported(`OpenCode has no supported interface for /${name}.`);
    }
  }

  async _current(channel, options, id) {
    const override = this.adapter.runtimeOverride(channel, id);
    if (override) return override;
    if (id === 'model') {
      const wanted = this._runner()._wantedModel(channel);
      if (wanted) return wanted;
    }
    const o = (options || []).find((x) => x && x.id === id);
    return (o && o.currentValue) || 'default';
  }

  async _status(channel) {
    const options = await this._options(channel);
    return R.ok('status', {
      runtime: 'OpenCode',
      version: this._version || null,
      model: await this._current(channel, options, 'model'),
      effort: await this._current(channel, options, 'effort'),
      mode: this.adapter._mode === 'plan' ? 'plan' : 'build',
      session: this._sessionFor(channel) ? 'resumable' : 'none yet',
    });
  }

  async _model(channel, args) {
    const options = await this._options(channel);
    const opt = options.find((o) => o && o.id === 'model');
    const values = ((opt && opt.options) || []).map((o) => ({ id: o.value, label: o.name || o.value }));
    if (!args) {
      return R.ok('models', { current: await this._current(channel, options, 'model'), models: values, selectable: true },
        'OpenCode runs one process per message: a change applies from this thread\'s next message.');
    }
    const w = args.trim().toLowerCase();
    const choice = values.find((m) => m.id.toLowerCase() === w)
      || values.find((m) => m.id.toLowerCase().endsWith(`/${w}`))
      || values.find((m) => m.label.toLowerCase() === w);
    if (!choice) return R.error(`OpenCode does not offer "${args}" here. Type /model to see the list.`);
    this.adapter.setRuntimeOverride(channel, 'model', choice.id);
    if (this._optionsCache) delete this._optionsCache[channel];
    return R.ok('models', { current: choice.id, models: [choice] }, `This thread uses ${choice.label} from its next message.`);
  }

  async _effort(channel, args) {
    const options = await this._options(channel);
    const opt = options.find((o) => o && o.id === 'effort');
    const levels = ((opt && opt.options) || []).map((o) => o.value).filter((v) => v && v !== 'default');
    if (!opt) return R.unsupported('The current OpenCode model has no reasoning effort setting.');
    if (!args) {
      return R.ok('effort', { current: await this._current(channel, options, 'effort'), levels, selectable: true });
    }
    const wanted = args.trim().toLowerCase();
    if (wanted === 'default' || wanted === 'auto') {
      this.adapter.setRuntimeOverride(channel, 'effort', null);
      return R.ok('effort', { current: 'default', levels }, 'Effort is back to the model\'s default from this thread\'s next message.');
    }
    const level = cleanEffort(wanted);
    if (!level || !levels.includes(level)) return R.error(`This model supports: ${levels.join(', ') || 'no effort levels'}.`);
    this.adapter.setRuntimeOverride(channel, 'effort', level);
    return R.ok('effort', { current: level, levels }, `Effort is ${level} from this thread's next message.`);
  }

  _lastUsage(channel) {
    return (this.adapter._lastTurnUsage && this.adapter._lastTurnUsage[channel]) || null;
  }

  _context(channel) {
    const last = this._lastUsage(channel);
    if (!last) {
      return R.ok('context', {
        usedTokens: null, maxTokens: null,
        note: this._sessionFor(channel)
          ? 'OpenCode has not reported context usage in this thread since the agent started. Send a message, then ask again.'
          : 'No conversation in this thread yet.',
      });
    }
    const u = last.usage;
    const used = Number(u.used ?? u.usedTokens);
    const size = Number(u.size ?? u.contextWindow);
    return R.ok('context', {
      usedTokens: Number.isFinite(used) ? used : null,
      maxTokens: Number.isFinite(size) && size > 0 ? size : null,
      percent: Number.isFinite(used) && size > 0 ? (used / size) * 100 : null,
    });
  }

  async _compact(channel, args) {
    if (!this._sessionFor(channel)) return R.ok('text', {}, 'Nothing to compact: this thread has no OpenCode conversation yet.');
    const answer = await this._withSession(channel, (c, s) => c.request('session/prompt', {
      sessionId: s.id,
      prompt: [{ type: 'text', text: `/compact${args ? ` ${args}` : ''}` }],
    }, { timeoutMs: COMMAND_TIMEOUT_MS }));
    if (answer && answer.stopReason && answer.stopReason !== 'end_turn') {
      return R.error(`OpenCode stopped compacting (${answer.stopReason}).`);
    }
    return R.ok('text', {}, 'Conversation compacted.');
  }

  _clear(channel) {
    const runner = this._runner();
    if (!this._sessionFor(channel)) return R.ok('text', {}, 'This thread has no OpenCode conversation yet.');
    runner._forget(channel);
    runner._clearedChannels = runner._clearedChannels || new Set();
    runner._clearedChannels.add(channel);
    if (this.adapter._lastTurnUsage) delete this.adapter._lastTurnUsage[channel];
    return R.ok('text', {}, 'This thread starts a fresh OpenCode session with its next message. The previous one stays in OpenCode\'s history.');
  }

  _cost(channel) {
    const last = this._lastUsage(channel);
    const cost = last && last.usage && last.usage.cost;
    if (!cost) return R.ok('cost', {}, 'OpenCode has not reported a cost in this thread since the agent started.');
    return R.ok('cost', { amount: cost.amount ?? null, currency: cost.currency || null });
  }

  async _skills(channel) {
    const native = await this.nativeCommands(channel);
    return R.ok('skills', { items: native.commands.map((c) => ({ name: `/${c.name}`, description: c.description.slice(0, 120) })) });
  }

  async _config(channel) {
    const options = await this._options(channel);
    return R.ok('config', {
      model: await this._current(channel, options, 'model'),
      effort: await this._current(channel, options, 'effort'),
      mode: this.adapter._mode === 'plan' ? 'plan' : 'build',
      workingDir: this.adapter._resolveCwd(),
    });
  }
}

module.exports = { OpenCodeAcpCommandProvider, noteSessionUpdate };
