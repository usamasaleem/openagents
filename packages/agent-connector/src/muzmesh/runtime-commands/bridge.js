'use strict';

/**
 * The runtime command bridge: turns a `command.run` / `commands.list` control
 * event from the workspace into a runtime operation and posts the answer back
 * to the thread.
 *
 *   workspace composer ── workspace.agent.control {action:'command.run'} ──▶
 *   BaseAdapter._onControlAction ──▶ RuntimeCommandBridge.handle ──▶ provider
 *   ◀── chat message, messageType 'command_result' (or 'runtime_catalog')
 *
 * The control poller awaits control actions under a deadline, and it is also
 * what delivers Stop. A runtime command can take a while (compacting a long
 * conversation), so `handle` only validates and starts the work; it never
 * holds the poller.
 */

const R = require('./result');
const {
  UNIVERSAL_COMMANDS, POLICY_BLOCKED, universalCommand, cleanCommandName,
} = require('./catalog');
const { RuntimeCommandProvider } = require('./provider');

const PROTOCOL_VERSION = 1;
const COMMAND_TIMEOUT_MS = 5 * 60 * 1000;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} timed out`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

class RuntimeCommandBridge {
  /** @param {import('../adapters/base')} adapter */
  constructor(adapter) {
    this.adapter = adapter;
    this._provider = null;
    this._inflight = new Set();
  }

  /** The adapter's provider, or the explicit-unsupported default. */
  provider() {
    if (!this._provider) {
      const p = typeof this.adapter.runtimeCommandProvider === 'function'
        ? this.adapter.runtimeCommandProvider()
        : null;
      this._provider = p || new RuntimeCommandProvider(this.adapter);
    }
    return this._provider;
  }

  /**
   * Entry point from `_onControlAction`. Returns once the work has started.
   * @param {'command.run'|'commands.list'} action
   * @param {object} payload
   */
  handle(action, payload) {
    const p = payload || {};
    const channel = typeof p.channel === 'string' && p.channel ? p.channel : null;
    if (!channel) {
      this.adapter._log(`${action}: no channel in the request — ignored`, 'warn');
      return;
    }
    const requestId = REQUEST_ID_RE.test(String(p.request_id || '')) ? String(p.request_id) : null;
    const work = action === 'commands.list'
      ? this._postCatalog(channel, requestId)
      : this._run(channel, requestId, p);
    this._inflight.add(work);
    work.catch((e) => this.adapter._log(`${action} failed: ${e && e.message}`, 'error'))
      .finally(() => this._inflight.delete(work));
  }

  async _run(channel, requestId, p) {
    const provider = this.provider();
    const rawName = cleanCommandName(p.command);
    const args = typeof p.args === 'string' ? p.args.trim().slice(0, 4000) : '';
    if (!rawName) {
      await this._post(channel, requestId, String(p.command || '?'), R.error('That is not a valid command name.'));
      return;
    }
    const ctx = {
      channel,
      busy: this.adapter._channelBusy ? this.adapter._channelBusy.has(channel) : false,
      requesterName: typeof p.requester === 'string' ? p.requester.slice(0, 120) : null,
    };
    const spec = universalCommand(rawName);
    const name = spec ? spec.name : rawName;
    let result;
    try {
      if (spec) {
        result = await withTimeout(this._runUniversal(provider, spec, args, ctx), COMMAND_TIMEOUT_MS, `/${name}`);
      } else {
        result = await withTimeout(this._runNative(provider, rawName, args, ctx), COMMAND_TIMEOUT_MS, `/${name}`);
      }
    } catch (e) {
      result = R.error(this.adapter._redact ? this.adapter._redact(e.message) : e.message);
    }
    if (result) await this._post(channel, requestId, name, result);
  }

  async _runUniversal(provider, spec, args, ctx) {
    if (spec.name === 'help') return this._help(provider, ctx.channel);
    if (spec.name === 'stop') {
      if (!ctx.busy) return R.ok('text', {}, 'Nothing is running in this thread.');
      await this.adapter._handleUserStop(ctx.channel);
      return null; // the stop notice is the answer
    }
    if (!provider.supports(spec.name)) {
      return R.unsupported(`${provider.runtime} has no supported interface for /${spec.name}.`);
    }
    if (spec.mutates) return this._runQueued(provider, spec.name, args, ctx);
    return provider.run(spec.name, args, ctx);
  }

  /**
   * Run a state-changing command in the thread's own queue: after the turn
   * in progress (if any) and before the next message, never under a turn.
   */
  _runQueued(provider, name, args, ctx) {
    return new Promise((resolve, reject) => {
      Promise.resolve(this.adapter._dispatchMessage({
        messageId: '',
        sessionId: ctx.channel,
        senderType: 'human',
        senderName: ctx.requesterName || 'user',
        content: `/${name}${args ? ` ${args}` : ''}`,
        mentions: [],
        messageType: 'chat',
        metadata: {},
        runtimeCommand: { name, args },
        runtimeOperation: async () => {
          try { resolve(await provider.run(name, args, ctx)); } catch (e) { reject(e); }
        },
      })).catch(reject);
    });
  }

  async _runNative(provider, name, args, ctx) {
    const blocked = POLICY_BLOCKED.get(name.toLowerCase());
    if (blocked) return R.unsupported(blocked);
    const native = await provider.nativeCommands(ctx.channel);
    const terminalOnly = new Set((native.terminalOnly || []).map((n) => n.toLowerCase()));
    const match = (native.commands || []).find((c) => c.name === name)
      || (native.commands || []).find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (terminalOnly.has(name.toLowerCase()) && !match) {
      return R.unsupported(`/${name} only works in ${provider.runtime}'s interactive terminal.`);
    }
    if (!match) {
      return R.unsupported(`/${name} is not a command ${provider.runtime} offers here. Type / to see the list.`);
    }
    if (terminalOnly.has(match.name.toLowerCase())) {
      return R.unsupported(`/${match.name} only works in ${provider.runtime}'s interactive terminal.`);
    }
    return provider.runNative(match.name, args, ctx);
  }

  async _catalog(provider, channel) {
    let native = { commands: [], terminalOnly: [] };
    try {
      native = await withTimeout(provider.nativeCommands(channel), 60000, 'command discovery');
    } catch (e) {
      this.adapter._log(`command discovery failed: ${e.message}`, 'warn');
    }
    const universal = UNIVERSAL_COMMANDS.map((c) => ({
      name: c.name,
      description: c.description,
      argumentHint: c.argumentHint || '',
      aliases: c.aliases || [],
      source: 'runtime',
      supported: c.name === 'help' || c.name === 'stop' || provider.supports(c.name),
      ...(c.ownerOnly ? { ownerOnly: true } : {}),
    }));
    const taken = new Set(UNIVERSAL_COMMANDS.flatMap((c) => [c.name, ...(c.aliases || [])]));
    const terminalOnly = new Set((native.terminalOnly || []).map((n) => n.toLowerCase()));
    const own = [];
    for (const c of native.commands || []) {
      const name = cleanCommandName(c && c.name);
      if (!name || taken.has(name.toLowerCase()) || POLICY_BLOCKED.has(name.toLowerCase())) continue;
      taken.add(name.toLowerCase());
      own.push({
        name,
        description: String(c.description || '').slice(0, 200),
        argumentHint: String(c.argumentHint || '').slice(0, 80),
        source: c.source || 'native',
        supported: !terminalOnly.has(name.toLowerCase()),
      });
    }
    return {
      protocol: PROTOCOL_VERSION,
      agent: this.adapter.agentName,
      runtime: provider.runtime,
      version: native.version || null,
      commands: [...universal, ...own.slice(0, 400)],
    };
  }

  async _help(provider, channel) {
    const catalog = await this._catalog(provider, channel);
    return R.ok('help', catalog, '');
  }

  async _postCatalog(channel, requestId) {
    const catalog = await this._catalog(this.provider(), channel);
    await this.adapter.client.sendMessage(
      this.adapter.workspaceId, channel, this.adapter.token,
      `${catalog.runtime}: ${catalog.commands.filter((c) => c.supported).length} commands available`,
      {
        senderType: 'agent',
        senderName: this.adapter.agentName,
        messageType: 'runtime_catalog',
        metadata: { runtime_catalog: { ...catalog, request_id: requestId } },
        sessionId: this.adapter._sessionId,
      },
    );
  }

  async _post(channel, requestId, command, result) {
    const provider = this.provider();
    const md = R.toMarkdown(command, provider.runtime, result);
    await this.adapter.client.sendMessage(this.adapter.workspaceId, channel, this.adapter.token, md, {
      senderType: 'agent',
      senderName: this.adapter.agentName,
      messageType: 'command_result',
      metadata: {
        command_result: {
          protocol: PROTOCOL_VERSION,
          request_id: requestId,
          command,
          runtime: provider.runtime,
          status: result.status,
          kind: result.kind,
          data: result.data,
          message: result.message,
        },
      },
      sessionId: this.adapter._sessionId,
    });
  }

  /** Resolves once every command started so far has answered. */
  async idle() {
    await Promise.allSettled([...this._inflight]);
  }

  /** Wait for running commands and release the provider. */
  async close() {
    await Promise.allSettled([...this._inflight]);
    if (this._provider) await this._provider.close();
  }
}

module.exports = { RuntimeCommandBridge, PROTOCOL_VERSION };
