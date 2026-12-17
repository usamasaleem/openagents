'use strict';

/**
 * Codex runtime commands, over `codex app-server` (JSON-RPC 2.0 on stdio).
 *
 * The Codex adapter runs every turn as a one-shot `codex exec`, so there is no
 * live Codex process between turns. For a command, a short-lived app-server
 * is started with the same binary, environment and working directory, asked,
 * and stopped. Verified against codex-cli 0.178.0-alpha.5:
 *
 *   model/list               models + supportedReasoningEfforts per model
 *   account/read             auth mode and plan
 *   account/rateLimits/read  5-hour / weekly windows, credits (ChatGPT sign-in)
 *   config/read              effective model / reasoning effort
 *   skills/list              skills for the working directory
 *   mcpServerStatus/list     MCP servers
 *   thread/resume + thread/compact/start   compaction of the thread's Codex thread
 *
 * What follows from exec: a /model or /effort choice applies from the thread's
 * next message (the exec flags carry it), /compact needs the thread idle (the
 * bridge queues it behind the running turn), and /context reports the last
 * request's token count — Codex sends the context window only to turns run
 * through app-server.
 *
 * Codex has no request that lists its TUI's slash commands. The commands it
 * offers here are its skills, run through Codex's own `$skill` mention.
 */

const { AcpClient, AcpRpcError } = require('../../../adapters/acp-client');
const { spawn } = require('../../../wsl');
const R = require('../result');
const { RuntimeCommandProvider } = require('../provider');
const { cleanEffort } = require('../catalog');

const RPC_TIMEOUT_MS = 30000;
const COMPACT_TIMEOUT_MS = 4 * 60 * 1000;
const INFO_TTL_MS = 5 * 60 * 1000;
const IS_WINDOWS = process.platform === 'win32';

const SUPPORTED = new Set(['status', 'model', 'effort', 'context', 'compact', 'clear', 'usage', 'cost', 'mcp', 'skills', 'config']);

class CodexCommandProvider extends RuntimeCommandProvider {
  get runtime() {
    return 'Codex';
  }

  supports(name) {
    return SUPPORTED.has(name);
  }

  // ------------------------------------------------------------------
  // The app-server sidecar
  // ------------------------------------------------------------------

  _env() {
    const a = this.adapter;
    const env = { ...(a.agentEnv || process.env) };
    if (a._directApiKey) env.OPENAI_API_KEY = a._directApiKey;
    if (a._directBaseUrl) env.OPENAI_BASE_URL = a._directBaseUrl;
    return env;
  }

  _spawnServer() {
    const a = this.adapter;
    if (!a._codexBin) throw new Error('codex CLI not found on this device');
    const exec = a._resolveExec(a._codexBin);
    const { argv, windowsVerbatimArguments } = a._spawnArgv(exec, ['app-server']);
    return spawn(exec.file, argv, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: this._env(),
      cwd: a.workingDir || undefined,
      detached: !IS_WINDOWS,
      windowsHide: true,
      shell: exec.shell,
      windowsVerbatimArguments,
    });
  }

  /** Start app-server, initialize it, run `fn(client, notifications)`, stop it. */
  async _withServer(fn) {
    const proc = this._spawnServer();
    const listeners = new Set();
    const client = new AcpClient(proc, {
      onNotification: (method, params) => { for (const l of listeners) l(method, params); },
      onRequest: async () => { throw new Error('not supported by this client'); },
    });
    proc.stderr && proc.stderr.on('data', () => {});
    const notifications = {
      /** Resolves with the first notification `match` accepts. */
      wait: (match, timeoutMs) => new Promise((resolve, reject) => {
        const timer = setTimeout(() => { listeners.delete(l); reject(new Error('timed out')); }, timeoutMs);
        const l = (method, params) => {
          if (match(method, params)) { clearTimeout(timer); listeners.delete(l); resolve({ method, params }); }
        };
        listeners.add(l);
      }),
    };
    try {
      const init = await client.request('initialize', {
        clientInfo: { name: 'openagents', version: this._clientVersion() },
      }, { timeoutMs: RPC_TIMEOUT_MS });
      client.notify('initialized', undefined);
      this._version = this._version || parseVersion(init && init.userAgent);
      return await fn(client, notifications);
    } finally {
      client.close('command finished');
      try { if (IS_WINDOWS) proc.kill(); else process.kill(-proc.pid, 'SIGTERM'); } catch { try { proc.kill(); } catch {} }
    }
  }

  _rpc(client, method, params) {
    return client.request(method, params, { timeoutMs: RPC_TIMEOUT_MS });
  }

  _clientVersion() {
    try { return require('../../../../package.json').version || '0.0.0'; } catch { return '0.0.0'; }
  }

  async _models() {
    const cached = this._modelCache;
    if (cached && Date.now() - cached.at < INFO_TTL_MS) return cached.models;
    const models = await this._withServer(async (c) => {
      const all = [];
      let cursor = null;
      for (let page = 0; page < 5; page++) {
        const r = await this._rpc(c, 'model/list', cursor ? { cursor } : {});
        all.push(...((r && r.data) || []));
        cursor = r && r.nextCursor;
        if (!cursor) break;
      }
      // What `codex exec` runs when no model is passed: the user's config.
      const cfg = await this._rpc(c, 'config/read', {}).catch(() => null);
      this._configModel = (cfg && cfg.config && cfg.config.model) || null;
      return all;
    });
    const out = models
      .filter((m) => m && !m.hidden && (m.id || m.model))
      .map((m) => ({
        id: m.id || m.model,
        label: m.displayName || m.id || m.model,
        efforts: (m.supportedReasoningEfforts || []).map((e) => e && (e.reasoningEffort || e.effort)).filter(Boolean),
        defaultEffort: m.defaultReasoningEffort || null,
        isDefault: Boolean(m.isDefault),
      }));
    this._modelCache = { at: Date.now(), models: out };
    return out;
  }

  _currentModelId(channel, models) {
    const a = this.adapter;
    const chosen = a.runtimeOverride(channel, 'model') || (typeof a._effectiveModel === 'function' ? a._effectiveModel() : '');
    if (chosen) return chosen;
    if (this._configModel) return this._configModel;
    const def = models.find((m) => m.isDefault);
    return def ? def.id : 'default';
  }

  _thread(channel) {
    return (this.adapter._channelThreads && this.adapter._channelThreads[channel]) || null;
  }

  // ------------------------------------------------------------------
  // Commands
  // ------------------------------------------------------------------

  async nativeCommands() {
    const skills = await this._skillList().catch(() => []);
    return {
      version: this._version || null,
      terminalOnly: ['init', 'diff', 'mention', 'approvals', 'permissions', 'quit', 'exit', 'undo', 'resume', 'theme'],
      commands: skills.map((s) => ({
        name: s.name,
        description: s.description || '',
        argumentHint: '',
        source: 'skill',
      })),
    };
  }

  /** A Codex skill runs as a turn that mentions it — Codex's own `$skill` syntax. */
  async runNative(name, args, ctx) {
    await this.adapter._dispatchMessage({
      messageId: '',
      sessionId: ctx.channel,
      senderType: 'human',
      senderName: ctx.requesterName || 'user',
      content: `$${name}${args ? ` ${args}` : ''}`,
      originalContent: `$${name}${args ? ` ${args}` : ''}`,
      mentions: [],
      messageType: 'chat',
      metadata: {},
      runtimeCommand: { name, args },
    });
    return null;
  }

  async _skillList() {
    const cached = this._skillCache;
    if (cached && Date.now() - cached.at < INFO_TTL_MS) return cached.skills;
    const cwd = this.adapter.workingDir || process.cwd();
    const r = await this._withServer((c) => this._rpc(c, 'skills/list', { cwds: [cwd] }));
    const skills = (((r && r.data) || [])[0] || {}).skills || [];
    const out = skills.filter((s) => s && s.name && s.enabled !== false)
      .map((s) => ({ name: s.name, description: String(s.description || '').slice(0, 200) }));
    this._skillCache = { at: Date.now(), skills: out };
    return out;
  }

  async run(name, args, ctx) {
    const ch = ctx.channel;
    try {
      switch (name) {
        case 'status': return await this._status(ch);
        case 'model': return await this._model(ch, args);
        case 'effort': return await this._effort(ch, args);
        case 'context': return this._context(ch);
        case 'compact': return await this._compact(ch);
        case 'clear': return this._clear(ch);
        case 'usage': return await this._usage();
        case 'cost': return this._cost(ch);
        case 'mcp': return await this._mcp();
        case 'skills': return R.ok('skills', { items: (await this._skillList()).map((s) => ({ name: `$${s.name}`, description: s.description.slice(0, 120) })) });
        case 'config': return await this._config(ch);
        default: return R.unsupported(`Codex has no supported interface for /${name}.`);
      }
    } catch (e) {
      if (e instanceof AcpRpcError && /holds the thread|in use|busy/i.test(e.message)) return R.busy();
      throw e;
    }
  }

  async _status(channel) {
    const [account, config] = await this._withServer(async (c) => Promise.all([
      this._rpc(c, 'account/read', {}).catch(() => null),
      this._rpc(c, 'config/read', {}).catch(() => null),
    ]));
    const acct = (account && account.account) || {};
    const cfg = (config && config.config) || {};
    return R.ok('status', {
      runtime: 'Codex',
      version: this._version || null,
      model: this.adapter.runtimeOverride(channel, 'model') || this.adapter.workspaceModel || cfg.model || 'default',
      effort: this.adapter.runtimeOverride(channel, 'effort') || cfg.model_reasoning_effort || 'default',
      auth: acct.type || (this.adapter._directApiKey ? 'apiKey' : null),
      plan: acct.planType || null,
      thread: this._thread(channel) ? 'resumable' : 'none yet',
    });
  }

  async _model(channel, args) {
    const models = await this._models();
    if (!args) {
      return R.ok('models', {
        current: this._currentModelId(channel, models),
        models: models.map(({ id, label, efforts }) => ({ id, label, efforts })),
        selectable: true,
      }, 'Codex runs one process per message: a change applies from this thread\'s next message.');
    }
    const w = args.trim().toLowerCase();
    const choice = models.find((m) => m.id.toLowerCase() === w) || models.find((m) => m.label.toLowerCase() === w);
    if (!choice) return R.error(`Codex does not list "${args}". Type /model to see the models it offers.`);
    this.adapter.setRuntimeOverride(channel, 'model', choice.id);
    const effort = this.adapter.runtimeOverride(channel, 'effort');
    let note = '';
    if (effort && !choice.efforts.includes(effort)) {
      this.adapter.setRuntimeOverride(channel, 'effort', null);
      note = ` ${choice.label} has no "${effort}" effort; effort is back to its default.`;
    }
    return R.ok('models', { current: choice.id, models: [{ id: choice.id, label: choice.label, efforts: choice.efforts }] },
      `This thread uses ${choice.label} from its next message.${note}`);
  }

  async _effort(channel, args) {
    const models = await this._models();
    const currentId = this._currentModelId(channel, models);
    const model = models.find((m) => m.id === currentId) || models.find((m) => m.isDefault);
    const levels = (model && model.efforts) || [];
    if (!args) {
      return R.ok('effort', {
        current: this.adapter.runtimeOverride(channel, 'effort') || 'default',
        levels, model: model ? model.label : currentId, selectable: true,
      });
    }
    const wanted = args.trim().toLowerCase();
    if (wanted === 'default' || wanted === 'auto') {
      this.adapter.setRuntimeOverride(channel, 'effort', null);
      return R.ok('effort', { current: 'default', levels, model: model && model.label }, 'Effort is back to the model\'s default from this thread\'s next message.');
    }
    const level = cleanEffort(wanted);
    if (!level || (levels.length && !levels.includes(level))) {
      return R.error(`${model ? model.label : 'This model'} supports: ${levels.join(', ') || 'no effort levels'}.`);
    }
    this.adapter.setRuntimeOverride(channel, 'effort', level);
    return R.ok('effort', { current: level, levels, model: model && model.label }, `Effort is ${level} from this thread's next message.`);
  }

  _lastUsage(channel) {
    return (this.adapter._lastTurnUsage && this.adapter._lastTurnUsage[channel]) || null;
  }

  _context(channel) {
    const last = this._lastUsage(channel);
    if (!last) {
      return R.ok('context', {
        usedTokens: null, maxTokens: null,
        note: this._thread(channel)
          ? 'Codex has not reported a request in this thread since the agent started. Send a message, then ask again.'
          : 'No conversation in this thread yet.',
      });
    }
    const u = last.usage;
    return R.ok('context', {
      usedTokens: (u.input_tokens || 0) + (u.output_tokens || 0),
      maxTokens: null,
      model: last.model,
      note: 'Size of the last request. Codex reports its context window only to app-server turns, so no percentage is shown.',
    });
  }

  async _compact(channel) {
    const threadId = this._thread(channel);
    if (!threadId) return R.ok('text', {}, 'Nothing to compact: this thread has no Codex conversation yet.');
    await this._withServer(async (c, n) => {
      await this._rpc(c, 'thread/resume', { threadId, excludeTurns: true });
      const done = n.wait((method, params) => (method === 'thread/compacted' || method === 'turn/completed')
        && (!params || !params.threadId || params.threadId === threadId), COMPACT_TIMEOUT_MS);
      await this._rpc(c, 'thread/compact/start', { threadId });
      await done;
    });
    return R.ok('text', {}, 'Conversation compacted.');
  }

  _clear(channel) {
    const a = this.adapter;
    if (!this._thread(channel)) return R.ok('text', {}, 'This thread has no Codex conversation yet.');
    // null, not deleted: an imported local session is adopted only on a
    // channel with no entry, and it must not come back after /clear.
    a._channelThreads[channel] = null;
    if (a._lastTurnUsage) delete a._lastTurnUsage[channel];
    if (typeof a._saveSessions === 'function') a._saveSessions();
    return R.ok('text', {}, 'This thread starts a fresh Codex conversation with its next message. The previous one is kept in Codex\'s history.');
  }

  async _usage() {
    const [limits, account] = await this._withServer(async (c) => Promise.all([
      this._rpc(c, 'account/rateLimits/read', undefined).catch((e) => ({ error: e.message })),
      this._rpc(c, 'account/read', {}).catch(() => null),
    ]));
    const acct = (account && account.account) || {};
    if (!limits || limits.error || !limits.rateLimits) {
      return R.ok('usage', {
        plan: acct.planType || null, windows: [],
        note: 'Codex reports usage limits only for a ChatGPT sign-in, not for API keys.',
      });
    }
    const rl = limits.rateLimits;
    const label = (w, fallback) => {
      const mins = w && w.windowDurationMins;
      if (mins === 300) return '5-hour';
      if (mins === 10080) return 'Weekly';
      return mins ? `${Math.round(mins / 60)}-hour` : fallback;
    };
    const windows = [];
    if (rl.primary) windows.push({ key: 'primary', label: label(rl.primary, 'Primary'), percent: rl.primary.usedPercent, resetsAt: rl.primary.resetsAt || null });
    if (rl.secondary) windows.push({ key: 'secondary', label: label(rl.secondary, 'Secondary'), percent: rl.secondary.usedPercent, resetsAt: rl.secondary.resetsAt || null });
    const credits = rl.credits || null;
    return R.ok('usage', {
      plan: rl.planType || acct.planType || null,
      windows,
      credits: credits ? { balance: credits.balance ?? null, unlimited: Boolean(credits.unlimited) } : null,
      limitReached: rl.rateLimitReachedType || null,
      note: rl.rateLimitReachedType ? 'A usage limit is reached: Codex refuses new requests until it resets.' : null,
    });
  }

  _cost(channel) {
    const last = this._lastUsage(channel);
    if (!last) return R.ok('cost', {}, 'No Codex request in this thread since the agent started.');
    const u = last.usage;
    return R.ok('cost', {
      inputTokens: u.input_tokens ?? null,
      cachedInputTokens: u.cached_input_tokens ?? null,
      outputTokens: u.output_tokens ?? null,
    }, 'Tokens of the last request. Codex reports no cost for a subscription.');
  }

  async _mcp() {
    const r = await this._withServer((c) => this._rpc(c, 'mcpServerStatus/list', {}));
    const items = ((r && r.data) || []).map((s) => ({
      name: s.name,
      status: s.toolsError ? 'error' : (s.runtimeStatus || (s.tools && Object.keys(s.tools).length ? 'ready' : 'configured')),
    }));
    return R.ok('mcp', { items }, items.length ? '' : 'No MCP servers are configured.');
  }

  async _config(channel) {
    const r = await this._withServer((c) => this._rpc(c, 'config/read', {}));
    const cfg = (r && r.config) || {};
    return R.ok('config', {
      model: this.adapter.runtimeOverride(channel, 'model') || this.adapter.workspaceModel || cfg.model || null,
      effort: this.adapter.runtimeOverride(channel, 'effort') || cfg.model_reasoning_effort || null,
      approvalPolicy: typeof cfg.approval_policy === 'string' ? cfg.approval_policy : null,
      sandbox: typeof cfg.sandbox_mode === 'string' ? cfg.sandbox_mode : null,
      workingDir: this.adapter.workingDir || null,
    });
  }
}

function parseVersion(userAgent) {
  const m = String(userAgent || '').match(/\/(\d+\.\d+\.\d+[\w.-]*)/);
  return m ? m[1] : null;
}

module.exports = { CodexCommandProvider };
