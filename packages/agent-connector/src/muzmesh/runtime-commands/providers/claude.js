'use strict';

/**
 * Claude Code runtime commands, over the CLI's stream-json control protocol —
 * the same bidirectional protocol the Claude Agent SDK speaks on stdin/stdout:
 *
 *   → {"type":"control_request","request_id":"…","request":{"subtype":"…",…}}
 *   ← {"type":"control_response","response":{"subtype":"success"|"error","request_id":"…",…}}
 *
 * Verified against Claude Code 2.1.346 (see the audit): `initialize`
 * (commands, models with effort levels, account), `get_context_usage`,
 * `get_usage` (subscription rate limits), `get_settings`, `set_model`,
 * `apply_flag_settings` (effortLevel, applied live), `mcp_status`. The CLI's
 * local commands (`/compact`, `/clear`) are user frames its own dispatcher
 * runs without a model turn for /clear and with its own summary turn for
 * /compact; their output is captured here instead of being posted as an
 * agent reply.
 *
 * Where the thread has a live persistent process (adapters/claude.js) the
 * requests go to it, so a /model or /effort change applies to the running
 * session. Otherwise a short-lived control process is started, resuming the
 * thread's session when the request needs it, and stopped afterwards.
 */

const { spawn } = require('child_process');
const crypto = require('crypto');
const R = require('../result');
const { RuntimeCommandProvider } = require('../provider');
const { cleanEffort, cleanModel } = require('../catalog');

const CONTROL_TIMEOUT_MS = 30000;
const LOCAL_COMMAND_TIMEOUT_MS = 4 * 60 * 1000;
const INFO_TTL_MS = 5 * 60 * 1000;
const IS_WINDOWS = process.platform === 'win32';

// Interactive-only commands of the Claude Code TUI, for when no init frame
// has named them yet.
const CLAUDE_TERMINAL_ONLY = ['vim', 'theme', 'terminal-setup', 'ide', 'statusline', 'keybindings',
  'resume', 'permissions', 'memory', 'hooks', 'install-github-app', 'bug', 'feedback', 'release-notes',
  'privacy-settings', 'upgrade', 'add-dir', 'export', 'copy', 'tasks', 'bashes', 'sandbox', 'rewind'];

const SUPPORTED = new Set(['status', 'model', 'effort', 'context', 'compact', 'clear', 'usage', 'cost', 'mcp', 'skills', 'config']);

const newRequestId = () => `oa_${crypto.randomBytes(6).toString('hex')}`;

/**
 * Called by the adapter for every stdout frame of a persistent process, before
 * its own handling. Returns true when the frame belongs to a runtime command
 * and must not reach the turn handler.
 */
function interceptClaudeFrame(pp, event) {
  if (!pp || !event) return false;
  const rc = pp.__rc || (pp.__rc = { pending: new Map(), capture: null, init: null });
  if (event.type === 'system' && event.subtype === 'init') rc.init = event;
  if (event.type === 'control_response') {
    const res = event.response || {};
    const waiter = rc.pending.get(res.request_id);
    if (waiter) {
      rc.pending.delete(res.request_id);
      if (res.subtype === 'error') waiter.reject(new Error(res.error || 'control request failed'));
      else waiter.resolve(res.response || {});
    }
    return true;
  }
  if (rc.capture) {
    rc.capture.onEvent(event);
    return true;
  }
  return false;
}

/** Fail whatever a dead process still owed. */
function failPending(pp, reason) {
  const rc = pp && pp.__rc;
  if (!rc) return;
  for (const w of rc.pending.values()) w.reject(new Error(reason));
  rc.pending.clear();
  if (rc.capture) { rc.capture.fail(new Error(reason)); rc.capture = null; }
}

/**
 * The control half of one Claude process: send requests, run local commands.
 * `pp` is the adapter's persistent-process record, or a stand-in for a
 * short-lived control process (same shape: proc + __rc).
 */
class ClaudeControl {
  constructor(pp) {
    this.pp = pp;
    if (!pp.__rc) pp.__rc = { pending: new Map(), capture: null, init: null };
  }

  get alive() {
    return Boolean(this.pp.alive !== false && this.pp.proc && this.pp.proc.exitCode === null);
  }

  _write(obj) {
    this.pp.proc.stdin.write(JSON.stringify(obj) + '\n');
  }

  request(subtype, fields = {}, timeoutMs = CONTROL_TIMEOUT_MS) {
    if (!this.alive) return Promise.reject(new Error('Claude Code is not running'));
    const id = newRequestId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pp.__rc.pending.delete(id);
        reject(new Error(`${subtype} timed out`));
      }, timeoutMs);
      this.pp.__rc.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      try {
        this._write({ type: 'control_request', request_id: id, request: { subtype, ...fields } });
      } catch (e) {
        clearTimeout(timer);
        this.pp.__rc.pending.delete(id);
        reject(e);
      }
    });
  }

  /**
   * Send `/name args` as a user frame and collect the CLI's own output for it
   * until its result (after a `conversation_reset`, the result of the new
   * conversation). Only valid while no turn is running on the process.
   */
  local(text, { timeoutMs = LOCAL_COMMAND_TIMEOUT_MS } = {}) {
    if (!this.alive) return Promise.reject(new Error('Claude Code is not running'));
    const rc = this.pp.__rc;
    if (rc.capture || this.pp.messageResolve) return Promise.reject(new Error('busy'));
    return new Promise((resolve, reject) => {
      const events = [];
      let reset = false;
      const timer = setTimeout(() => finish(new Error('the command timed out')), timeoutMs);
      const finish = (err) => {
        clearTimeout(timer);
        if (rc.capture === capture) rc.capture = null;
        if (err) reject(err); else resolve({ events, reset });
      };
      const capture = {
        onEvent: (event) => {
          events.push(event);
          if (event.type === 'conversation_reset') reset = true;
          if (event.type === 'result') finish(null);
        },
        fail: (e) => finish(e),
      };
      rc.capture = capture;
      try {
        this._write({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } });
      } catch (e) {
        finish(e);
      }
    });
  }
}

class ClaudeCommandProvider extends RuntimeCommandProvider {
  get runtime() {
    return 'Claude Code';
  }

  supports(name) {
    return SUPPORTED.has(name);
  }

  // ------------------------------------------------------------------
  // Processes
  // ------------------------------------------------------------------

  _livePP(channel) {
    const pp = this.adapter._persistentProcs && this.adapter._persistentProcs[channel];
    return pp && pp.alive ? pp : null;
  }

  _sessionFor(channel) {
    return (this.adapter._channelSessions && this.adapter._channelSessions[channel]) || null;
  }

  /** Start a control-only Claude process (no prompt, no MCP, no system prompt). */
  _spawnControl({ resume = null, model = null } = {}) {
    const a = this.adapter;
    const bin = a._findClaudeBinary();
    if (!bin) throw new Error('claude CLI not found on this device');
    let cmd = [bin, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
    if (resume) cmd.push('--resume', resume);
    if (model) cmd.push('--model', model);
    const resolved = typeof a._resolveToNodeCmd === 'function' ? a._resolveToNodeCmd(cmd[0]) : null;
    if (resolved) cmd = [...resolved, ...cmd.slice(1)];
    else if (IS_WINDOWS && cmd[0].toLowerCase().endsWith('.cmd')) cmd = ['cmd.exe', '/c', ...cmd];
    const env = a.constructor._buildChildEnv ? a.constructor._buildChildEnv(a.agentEnv || process.env) : { ...process.env };
    const proc = spawn(cmd[0], cmd.slice(1), {
      stdio: ['pipe', 'pipe', 'pipe'], env, cwd: a.workingDir || undefined, windowsHide: true,
    });
    const pp = { proc, alive: true, messageResolve: null, __rc: { pending: new Map(), capture: null, init: null } };
    let buf = '';
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf-8');
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        let event;
        try { event = JSON.parse(line); } catch { continue; }
        interceptClaudeFrame(pp, event);
      }
    });
    proc.stderr.on('data', () => {});
    proc.on('error', () => { pp.alive = false; failPending(pp, 'Claude Code could not start'); });
    proc.on('exit', () => { pp.alive = false; failPending(pp, 'Claude Code exited'); });
    return pp;
  }

  _endControl(pp) {
    if (!pp || !pp.proc || pp.proc.exitCode !== null) return;
    try { pp.proc.stdin.end(); } catch {}
    const t = setTimeout(() => { try { pp.proc.kill('SIGKILL'); } catch {} }, 3000);
    t.unref();
    pp.proc.once('exit', () => clearTimeout(t));
    try { pp.proc.kill('SIGTERM'); } catch {}
  }

  /**
   * Run `fn(control)` against the thread's live process, or a control process
   * started for it (resuming the thread's session when `needsSession`).
   */
  async _withControl(channel, fn, { needsSession = false } = {}) {
    const live = this._livePP(channel);
    if (live) return fn(new ClaudeControl(live), { live: true });
    const resume = needsSession ? this._sessionFor(channel) : null;
    const model = this.adapter.runtimeOverride(channel, 'model') || this.adapter.workspaceModel || null;
    const pp = this._spawnControl({ resume, model });
    try {
      return await fn(new ClaudeControl(pp), { live: false });
    } finally {
      this._endControl(pp);
    }
  }

  /**
   * `initialize` answer (commands, models, account), cached for a while.
   * Always asked of a fresh control process: the catalog does not depend on
   * the thread, and a live session is never re-initialized under its turn.
   */
  async _info(channel) {
    const cached = this._infoCache;
    if (cached && Date.now() - cached.at < INFO_TTL_MS) return cached.info;
    const init = await this._withControlFresh((c) => c.request('initialize'));
    // The CLI names its terminal-only commands in its init frame, which only
    // a process that has run a turn has sent; fall back on the known ones.
    const live = this._livePP(channel);
    const fromInit = live && live.__rc && live.__rc.init && live.__rc.init.terminal_slash_commands;
    const terminal = (Array.isArray(fromInit) ? fromInit : CLAUDE_TERMINAL_ONLY)
      .map((n) => (typeof n === 'string' ? n : n && n.name)).filter(Boolean)
      .map((n) => n.replace(/^\//, ''));
    const out = { ...init, terminalOnly: terminal };
    this._infoCache = { at: Date.now(), info: out };
    return out;
  }

  async _withControlFresh(fn) {
    const pp = this._spawnControl({});
    try { return await fn(new ClaudeControl(pp)); } finally { this._endControl(pp); }
  }

  _models(info) {
    return (info.models || [])
      .filter((m) => m && m.value)
      .map((m) => ({
        id: m.value,
        label: m.displayName || m.value,
        resolved: m.resolvedModel || null,
        efforts: m.supportsEffort === false ? [] : (m.supportedEffortLevels || []),
      }));
  }

  // ------------------------------------------------------------------
  // Commands
  // ------------------------------------------------------------------

  async nativeCommands(channel) {
    const info = await this._info(channel);
    return {
      version: info.claude_code_version || null,
      terminalOnly: info.terminalOnly || [],
      commands: (info.commands || []).map((c) => ({
        name: c.name,
        description: c.description || '',
        argumentHint: c.argumentHint || '',
        source: 'native',
      })),
    };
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
      case 'usage': return this._usage(ch);
      case 'cost': return this._cost(ch);
      case 'mcp': return this._mcp(ch);
      case 'skills': return this._skills(ch);
      case 'config': return this._config(ch);
      default: return R.unsupported(`Claude Code has no supported interface for /${name}.`);
    }
  }

  async _settings(channel) {
    return this._withControl(channel, (c) => c.request('get_settings'));
  }

  async _status(channel) {
    const [info, settings, mcp] = await Promise.all([
      this._info(channel),
      this._settings(channel).catch(() => null),
      this._withControl(channel, (c) => c.request('mcp_status')).catch(() => null),
    ]);
    const applied = (settings && settings.applied) || {};
    const servers = (mcp && mcp.mcpServers) || [];
    const account = info.account || {};
    return R.ok('status', {
      runtime: 'Claude Code',
      version: info.claude_code_version || null,
      model: this.adapter.runtimeOverride(channel, 'model') || applied.model || this.adapter.workspaceModel || 'default',
      effort: this.adapter.runtimeOverride(channel, 'effort') || applied.effort || 'default',
      permissionMode: info.current_permission_mode || null,
      plan: account.subscriptionType || null,
      provider: account.apiProvider || null,
      session: this._sessionFor(channel) ? 'resumable' : 'none yet',
      liveProcess: this._livePP(channel) ? 'running' : 'idle',
      mcpServers: servers.length ? `${servers.filter((s) => s.status === 'connected').length}/${servers.length} connected` : 'none',
    });
  }

  async _currentModel(channel) {
    const override = this.adapter.runtimeOverride(channel, 'model');
    if (override) return override;
    if (this._livePP(channel)) {
      const s = await this._settings(channel).catch(() => null);
      if (s && s.applied && s.applied.model) return s.applied.model;
    }
    return this.adapter.workspaceModel || 'default';
  }

  _findModel(models, wanted) {
    const w = String(wanted || '').trim().toLowerCase();
    return models.find((m) => m.id.toLowerCase() === w)
      || models.find((m) => (m.resolved || '').toLowerCase() === w)
      || models.find((m) => m.label.toLowerCase() === w)
      || null;
  }

  async _model(channel, args) {
    const info = await this._info(channel);
    const models = this._models(info);
    if (!args) {
      return R.ok('models', {
        current: await this._currentModel(channel),
        models: models.map(({ id, label, efforts }) => ({ id, label, efforts })),
        selectable: true,
      });
    }
    const choice = this._findModel(models, args);
    const id = choice ? choice.id : cleanModel(args);
    if (!choice) {
      return R.error(`Claude Code does not list "${args}". Type /model to see the models it offers.`);
    }
    this.adapter.setRuntimeOverride(channel, 'model', id);
    const live = this._livePP(channel);
    if (live) await new ClaudeControl(live).request('set_model', { model: id });
    // An effort level the new model does not have is dropped.
    const effort = this.adapter.runtimeOverride(channel, 'effort');
    let note = '';
    if (effort && !choice.efforts.includes(effort)) {
      this.adapter.setRuntimeOverride(channel, 'effort', null);
      note = ` ${choice.label} has no "${effort}" effort; effort is back to its default.`;
    }
    return R.ok('models', {
      current: id,
      models: [{ id, label: choice.label, efforts: choice.efforts }],
    }, `This thread now uses ${choice.label}${live ? '' : ' from its next message'}.${note}`);
  }

  async _effort(channel, args) {
    const info = await this._info(channel);
    const models = this._models(info);
    const currentModel = await this._currentModel(channel);
    const model = this._findModel(models, currentModel) || this._findModel(models, 'default');
    const levels = (model && model.efforts) || [];
    const current = this.adapter.runtimeOverride(channel, 'effort');
    if (!args) {
      return R.ok('effort', { current: current || 'default', levels, model: model ? model.label : currentModel, selectable: true });
    }
    const wanted = args.trim().toLowerCase();
    const live = this._livePP(channel);
    if (wanted === 'default' || wanted === 'auto') {
      this.adapter.setRuntimeOverride(channel, 'effort', null);
      if (live) await new ClaudeControl(live).request('apply_flag_settings', { settings: { effortLevel: null } }).catch(() => {});
      return R.ok('effort', { current: 'default', levels, model: model && model.label }, 'Effort is back to the model\'s default for this thread.');
    }
    const level = cleanEffort(wanted);
    if (!level || (levels.length && !levels.includes(level))) {
      return R.error(`${model ? model.label : 'This model'} supports: ${levels.join(', ') || 'no effort levels'}.`);
    }
    this.adapter.setRuntimeOverride(channel, 'effort', level);
    if (live) await new ClaudeControl(live).request('apply_flag_settings', { settings: { effortLevel: level } });
    return R.ok('effort', { current: level, levels, model: model && model.label },
      `Effort is ${level} for this thread${live ? '' : ' from its next message'}.`);
  }

  async _context(channel) {
    if (!this._sessionFor(channel) && !this._livePP(channel)) {
      return R.ok('context', { percent: 0, usedTokens: 0, maxTokens: null, note: 'No conversation in this thread yet.' });
    }
    const u = await this._withControl(channel, (c) => c.request('get_context_usage'), { needsSession: true });
    const categories = Array.isArray(u.categories)
      ? u.categories.map((c) => ({ name: c.name || c.label || '?', tokens: c.tokens ?? c.totalTokens ?? 0 })).filter((c) => c.tokens > 0)
      : [];
    return R.ok('context', {
      percent: u.percentage,
      usedTokens: u.totalTokens,
      maxTokens: u.maxTokens,
      model: u.model || null,
      autoCompactAt: u.isAutoCompactEnabled ? (u.autoCompactThreshold || null) : null,
      categories,
    });
  }

  /** Adopt the session a local command left the thread in. */
  _adoptSession(channel, events) {
    const a = this.adapter;
    if (typeof a._effectiveMode === 'function' && a._effectiveMode(channel) === 'guest') return;
    const result = [...events].reverse().find((e) => e.type === 'result' && e.session_id);
    if (!result) return;
    a._channelSessions[channel] = result.session_id;
    if (typeof a._saveSessions === 'function') a._saveSessions();
  }

  async _local(channel, text) {
    if (!this._sessionFor(channel) && !this._livePP(channel)) return null;
    return this._withControl(channel, async (c) => {
      const out = await c.local(text);
      this._adoptSession(channel, out.events);
      return out;
    }, { needsSession: true });
  }

  async _compact(channel, args) {
    const out = await this._local(channel, `/compact${args ? ` ${args}` : ''}`);
    if (!out) return R.ok('text', {}, 'Nothing to compact: this thread has no conversation yet.');
    const status = out.events.filter((e) => e.type === 'system' && e.subtype === 'status' && e.compact_result).pop();
    if (status && status.compact_result !== 'success') {
      return R.error(status.compact_error || 'Claude Code could not compact this conversation.');
    }
    const after = await this._context(channel).catch(() => null);
    return R.ok('context', after ? after.data : {}, 'Conversation compacted.');
  }

  async _clear(channel) {
    const out = await this._local(channel, '/clear');
    if (!out) return R.ok('text', {}, 'This thread has no conversation yet.');
    if (!out.reset) return R.error('Claude Code did not start a new conversation.');
    return R.ok('text', {}, 'Started a fresh conversation for this thread. Earlier messages stay visible here, but the agent no longer has them in context.');
  }

  async _usage(channel) {
    const u = await this._withControl(channel, (c) => c.request('get_usage'));
    const rl = u.rate_limits || {};
    const windows = [];
    const add = (key, label) => {
      const w = rl[key];
      if (w && Number.isFinite(Number(w.utilization))) {
        windows.push({ key, label, percent: w.utilization_precise ?? w.utilization, resetsAt: w.resets_at || null });
      }
    };
    add('five_hour', '5-hour session');
    add('seven_day', 'Weekly (all models)');
    add('seven_day_opus', 'Weekly (Opus)');
    add('seven_day_sonnet', 'Weekly (Sonnet)');
    const extra = rl.extra_usage;
    return R.ok('usage', {
      plan: u.subscription_type || null,
      windows,
      extraUsage: extra && extra.is_enabled ? { utilization: extra.utilization, currency: extra.currency } : null,
      note: u.rate_limits_available === false
        ? 'Claude Code reports usage limits only for a Claude subscription sign-in, not for API keys.'
        : null,
    });
  }

  async _cost(channel) {
    const u = await this._withControl(channel, (c) => c.request('get_usage'));
    const s = u.session || {};
    const models = Object.entries(s.model_usage || {}).map(([model, m]) => ({
      name: model,
      status: `${(m.inputTokens || 0) + (m.cacheReadInputTokens || 0)} in / ${m.outputTokens || 0} out`,
    }));
    return R.ok('cost', {
      costUsd: Number.isFinite(Number(s.total_cost_usd)) ? Number(s.total_cost_usd).toFixed(4) : null,
      apiDurationMs: s.total_api_duration_ms ?? null,
      linesAdded: s.total_lines_added ?? null,
      linesRemoved: s.total_lines_removed ?? null,
      items: models,
    }, this._livePP(channel) ? '' : 'Figures cover the running Claude Code process; it is not running for this thread right now.');
  }

  async _mcp(channel) {
    const r = await this._withControl(channel, (c) => c.request('mcp_status'));
    const items = (r.mcpServers || []).map((s) => ({ name: s.name, status: s.status }));
    return R.ok('mcp', { items }, items.length ? '' : 'No MCP servers are configured.');
  }

  async _skills(channel) {
    const info = await this._info(channel);
    const items = (info.commands || [])
      .filter((c) => c && c.name)
      .map((c) => ({ name: `/${c.name}`, description: (c.description || '').slice(0, 120) }));
    return R.ok('skills', { items });
  }

  async _config(channel) {
    const s = await this._settings(channel);
    const a = s.applied || {};
    // A safe subset: never hooks, env or anything that can hold a secret.
    return R.ok('config', {
      model: a.model || null,
      effort: a.effort || null,
      permissionMode: (await this._info(channel)).current_permission_mode || null,
      workingDir: this.adapter.workingDir || null,
    });
  }
}

module.exports = { ClaudeCommandProvider, ClaudeControl, interceptClaudeFrame, failPending };
