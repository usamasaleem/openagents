'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const { parseCommandLine, universalCommand, cleanEffort } = require('../src/muzmesh/runtime-commands/catalog');
const { RuntimeCommandBridge } = require('../src/muzmesh/runtime-commands/bridge');
const { toMarkdown, ok } = require('../src/muzmesh/runtime-commands/result');
const {
  ClaudeCommandProvider, interceptClaudeFrame,
} = require('../src/muzmesh/runtime-commands/providers/claude');

const MOCK_CLAUDE = path.join(__dirname, 'fixtures', 'mock-claude-control.js');

/** The slice of BaseAdapter the bridge and providers use. */
function fakeAdapter(overrides = {}) {
  const posted = [];
  const dispatched = [];
  const a = {
    agentName: 'claude-3',
    agentType: 'claude',
    workspaceId: 'ws',
    token: 'tok',
    _sessionId: 'join-session',
    workingDir: os.tmpdir(),
    workspaceModel: null,
    _channelBusy: new Set(),
    _runtimeOverrides: {},
    _persistentProcs: {},
    _channelSessions: {},
    _saved: 0,
    _saveSessions() { this._saved += 1; },
    _log() {},
    _redact: (s) => s,
    stopped: [],
    async _handleUserStop(channel) { this.stopped.push(channel); },
    async _dispatchMessage(msg) {
      dispatched.push(msg);
      if (typeof msg.runtimeOperation === 'function') await msg.runtimeOperation();
    },
    runtimeOverride(channel, key) { const o = this._runtimeOverrides[channel]; return (o && o[key]) || null; },
    setRuntimeOverride(channel, key, value) {
      const o = this._runtimeOverrides[channel] || (this._runtimeOverrides[channel] = {});
      if (value) o[key] = value; else delete o[key];
    },
    _findClaudeBinary: () => MOCK_CLAUDE,
    _resolveToNodeCmd: () => [process.execPath, MOCK_CLAUDE],
    client: {
      async sendMessage(workspaceId, channel, token, content, opts) {
        posted.push({ channel, content, ...opts });
      },
    },
    posted,
    dispatched,
    ...overrides,
  };
  return a;
}

async function run(bridge, adapter, command, args = '', channel = 'thread-1') {
  const before = adapter.posted.length;
  bridge.handle('command.run', { channel, command, args, request_id: `r_${command}` });
  await bridge.idle();
  const reply = adapter.posted.slice(before).find((m) => m.messageType === 'command_result');
  return reply ? reply.metadata.command_result : null;
}

describe('runtime command catalog', () => {
  it('parses /name args and refuses literal // text', () => {
    assert.deepEqual(parseCommandLine('/model sonnet'), { name: 'model', args: 'sonnet' });
    assert.deepEqual(parseCommandLine('  /compact keep the API notes '), { name: 'compact', args: 'keep the API notes' });
    assert.deepEqual(parseCommandLine('/figma:figma-use'), { name: 'figma:figma-use', args: '' });
    assert.equal(parseCommandLine('//not a command'), null);
    assert.equal(parseCommandLine('hello /model'), null);
    assert.equal(parseCommandLine('/'), null);
    assert.equal(parseCommandLine('/$(rm -rf)'), null);
  });

  it('resolves aliases to the universal command', () => {
    assert.equal(universalCommand('new').name, 'clear');
    assert.equal(universalCommand('RESET').name, 'clear');
    assert.equal(universalCommand('review'), null);
  });

  it('accepts only CLI-safe effort levels', () => {
    assert.equal(cleanEffort('XHigh'), 'xhigh');
    assert.equal(cleanEffort('high; rm'), null);
  });

  it('renders a context result as markdown with a meter', () => {
    const md = toMarkdown('context', 'Claude Code', ok('context', { percent: 25, usedTokens: 50000, maxTokens: 200000 }));
    assert.match(md, /25% of the context window/);
    assert.match(md, /50,000 \/ 200,000 tokens/);
  });
});

describe('RuntimeCommandBridge with no provider (any other adapter)', () => {
  it('answers /help with the universal commands, most marked unsupported', async () => {
    const a = fakeAdapter({ agentType: 'gemini' });
    const bridge = new RuntimeCommandBridge(a);
    const r = await run(bridge, a, 'help');
    assert.equal(r.status, 'ok');
    assert.equal(r.kind, 'help');
    const byName = Object.fromEntries(r.data.commands.map((c) => [c.name, c]));
    assert.equal(byName.help.supported, true);
    assert.equal(byName.stop.supported, true);
    assert.equal(byName.model.supported, false);
  });

  it('says plainly that a runtime operation is unsupported — never prompts the model', async () => {
    const a = fakeAdapter({ agentType: 'gemini' });
    const bridge = new RuntimeCommandBridge(a);
    const r = await run(bridge, a, 'compact');
    assert.equal(r.status, 'unsupported');
    assert.match(r.message, /no supported interface for \/compact/);
    assert.equal(a.dispatched.length, 0);
  });

  it('refuses sign-in commands and unknown names, with a reason', async () => {
    const a = fakeAdapter({ agentType: 'gemini' });
    const bridge = new RuntimeCommandBridge(a);
    assert.equal((await run(bridge, a, 'login')).status, 'unsupported');
    const unknown = await run(bridge, a, 'frobnicate');
    assert.equal(unknown.status, 'unsupported');
    assert.match(unknown.message, /not a command/);
    assert.equal(a.dispatched.length, 0);
  });

  it('/stop stops the running task through the adapter', async () => {
    const a = fakeAdapter();
    a._channelBusy.add('thread-1');
    const bridge = new RuntimeCommandBridge(a);
    bridge.handle('command.run', { channel: 'thread-1', command: 'stop' });
    await bridge.idle();
    assert.deepEqual(a.stopped, ['thread-1']);
  });

  it('ignores a request with no channel', async () => {
    const a = fakeAdapter();
    const bridge = new RuntimeCommandBridge(a);
    bridge.handle('command.run', { command: 'help' });
    await bridge.idle();
    assert.equal(a.posted.length, 0);
  });
});

describe('Claude Code provider (control protocol, short-lived control process)', () => {
  const bridges = [];
  const make = (overrides) => {
    const a = fakeAdapter(overrides);
    a.runtimeCommandProvider = () => new ClaudeCommandProvider(a);
    const bridge = new RuntimeCommandBridge(a);
    bridges.push(bridge);
    return { a, bridge };
  };
  afterEach(async () => { while (bridges.length) await bridges.pop().close(); });

  it('lists the CLI\'s own commands in the catalog, without account e-mail', async () => {
    const { a, bridge } = make();
    bridge.handle('commands.list', { channel: 'thread-1', request_id: 'cat1' });
    await bridge.idle();
    const msg = a.posted.find((m) => m.messageType === 'runtime_catalog');
    const cat = msg.metadata.runtime_catalog;
    assert.equal(cat.runtime, 'Claude Code');
    assert.equal(cat.request_id, 'cat1');
    const names = cat.commands.map((c) => c.name);
    assert.ok(names.includes('review'));
    assert.ok(names.includes('my-skill'));
    // A native /compact never shadows the universal one.
    assert.equal(names.filter((n) => n === 'compact').length, 1);
    assert.doesNotMatch(JSON.stringify(a.posted), /person@example\.com/);
  });

  it('/model lists models; /model haiku switches this thread only', async () => {
    const { a, bridge } = make();
    const list = await run(bridge, a, 'model');
    assert.equal(list.kind, 'models');
    assert.deepEqual(list.data.models.map((m) => m.id), ['default', 'opus', 'haiku']);
    const set = await run(bridge, a, 'model', 'haiku');
    assert.equal(set.status, 'ok');
    assert.equal(a.runtimeOverride('thread-1', 'model'), 'haiku');
    assert.equal(a.runtimeOverride('thread-2', 'model'), null);
    const bad = await run(bridge, a, 'model', 'gpt-9');
    assert.equal(bad.status, 'error');
  });

  it('/effort validates the level against the model', async () => {
    const { a, bridge } = make();
    const show = await run(bridge, a, 'effort');
    assert.deepEqual(show.data.levels, ['low', 'medium', 'high', 'xhigh', 'max']);
    assert.equal((await run(bridge, a, 'effort', 'xhigh')).status, 'ok');
    assert.equal(a.runtimeOverride('thread-1', 'effort'), 'xhigh');
    assert.equal((await run(bridge, a, 'effort', 'turbo')).status, 'error');
    // Switching to a model without effort levels drops the thread's level.
    await run(bridge, a, 'model', 'haiku');
    assert.equal(a.runtimeOverride('thread-1', 'effort'), null);
  });

  it('/context reads the thread session\'s utilization', async () => {
    const { a, bridge } = make();
    const none = await run(bridge, a, 'context');
    assert.match(none.data.note, /No conversation/);
    a._channelSessions['thread-1'] = 'sess-1';
    const r = await run(bridge, a, 'context');
    assert.equal(r.data.percent, 25);
    assert.equal(r.data.maxTokens, 200000);
    assert.equal(r.data.autoCompactAt, 180000);
  });

  it('/usage reports the subscription windows', async () => {
    const { a, bridge } = make();
    const r = await run(bridge, a, 'usage');
    assert.equal(r.data.plan, 'max');
    assert.deepEqual(r.data.windows.map((w) => w.key), ['five_hour', 'seven_day']);
    assert.equal(r.data.windows[0].percent, 44.3);
  });

  it('/clear runs in the thread queue and adopts the new session', async () => {
    const { a, bridge } = make();
    a._channelSessions['thread-1'] = 'sess-old';
    const r = await run(bridge, a, 'clear');
    assert.equal(r.status, 'ok');
    assert.equal(a._channelSessions['thread-1'], 'sess-cleared');
    assert.ok(a._saved > 0);
    assert.ok(a.dispatched.some((m) => m.runtimeCommand && m.runtimeCommand.name === 'clear'));
  });

  it('/compact reports success', async () => {
    const { a, bridge } = make();
    a._channelSessions['thread-1'] = 'sess-1';
    const r = await run(bridge, a, 'compact', 'keep the API notes');
    assert.equal(r.status, 'ok');
    assert.match(r.message, /compacted/);
  });

  it('runs an advertised command through the CLI\'s own dispatch, verbatim', async () => {
    const { a, bridge } = make();
    const r = await run(bridge, a, 'review', '123');
    assert.equal(r, null); // the turn's own output is the answer
    const turn = a.dispatched.find((m) => m.runtimeCommand);
    assert.equal(turn.content, '/review 123');
  });

  it('refuses terminal-only and unknown commands without dispatching', async () => {
    const { a, bridge } = make();
    assert.equal((await run(bridge, a, 'vim')).status, 'unsupported');
    assert.equal((await run(bridge, a, 'nope')).status, 'unsupported');
    assert.equal(a.dispatched.length, 0);
  });
});

describe('Claude Code provider on a live persistent process', () => {
  it('applies /model and /effort to the running session', async () => {
    const proc = spawn(process.execPath, [MOCK_CLAUDE], { stdio: ['pipe', 'pipe', 'pipe'] });
    const pp = { proc, alive: true, messageResolve: null };
    const seenByTurn = [];
    let buf = '';
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        if (!interceptClaudeFrame(pp, event)) seenByTurn.push(event);
      }
    });
    const a = fakeAdapter();
    a._persistentProcs['thread-1'] = pp;
    a.runtimeCommandProvider = () => new ClaudeCommandProvider(a);
    const bridge = new RuntimeCommandBridge(a);
    try {
      await run(bridge, a, 'model', 'opus');
      await run(bridge, a, 'effort', 'high');
      const cfg = await run(bridge, a, 'config');
      assert.equal(cfg.data.model, 'opus');
      assert.equal(cfg.data.effort, 'high');
      // Control answers never reach the turn handler.
      assert.equal(seenByTurn.filter((e) => e.type === 'control_response').length, 0);
    } finally {
      await bridge.close();
      proc.kill();
    }
  });
});

describe('Codex and OpenCode providers (no process needed)', () => {
  const { CodexCommandProvider } = require('../src/muzmesh/runtime-commands/providers/codex');
  const { OpenCodeAcpCommandProvider, noteSessionUpdate } = require('../src/muzmesh/runtime-commands/providers/opencode-acp');

  it('Codex /context reports the last request size, without inventing a window', async () => {
    const a = fakeAdapter({ agentType: 'codex', _channelThreads: { 'thread-1': 'th-1' } });
    const p = new CodexCommandProvider(a);
    assert.match(p._context('thread-1').data.note, /not reported a request/);
    a._lastTurnUsage = { 'thread-1': { usage: { input_tokens: 9000, output_tokens: 1000 }, model: 'gpt-x' } };
    const r = p._context('thread-1');
    assert.equal(r.data.usedTokens, 10000);
    assert.equal(r.data.maxTokens, null);
    assert.match(toMarkdown('context', 'Codex', r), /~10,000 tokens/);
  });

  it('Codex /clear starts a fresh thread and keeps imports from coming back', () => {
    const a = fakeAdapter({ agentType: 'codex', _channelThreads: { 'thread-1': 'th-1' } });
    const r = new CodexCommandProvider(a)._clear('thread-1');
    assert.equal(r.status, 'ok');
    assert.ok(Object.prototype.hasOwnProperty.call(a._channelThreads, 'thread-1'));
    assert.equal(a._channelThreads['thread-1'], null);
    assert.ok(a._saved > 0);
  });

  it('a Codex skill runs as a turn using Codex\'s own $skill mention', async () => {
    const a = fakeAdapter({ agentType: 'codex' });
    await new CodexCommandProvider(a).runNative('skill-creator', 'make one', { channel: 'thread-1' });
    assert.equal(a.dispatched[0].content, '$skill-creator make one');
    assert.ok(a.dispatched[0].runtimeCommand);
  });

  it('OpenCode keeps advertised commands and usage from live session updates', () => {
    const a = fakeAdapter({ agentType: 'opencode' });
    noteSessionUpdate(a, 'thread-1', { update: { sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'review' }] } });
    noteSessionUpdate(a, 'thread-1', { update: { sessionUpdate: 'usage_update', used: 30000, size: 120000, cost: { amount: 0.01, currency: 'USD' } } });
    assert.equal(a._acpAdvertised.commands[0].name, 'review');
    const p = new OpenCodeAcpCommandProvider(a);
    const ctx = p._context('thread-1');
    assert.equal(ctx.data.percent, 25);
    assert.equal(p._cost('thread-1').data.currency, 'USD');
  });

  it('OpenCode /clear forgets the session and skips the old recap', () => {
    const runner = { _sessions: { 'thread-1': { sessionId: 's1' } }, _forget(c) { delete this._sessions[c]; } };
    const a = fakeAdapter({ agentType: 'opencode', _acpRunner: () => runner });
    const r = new OpenCodeAcpCommandProvider(a)._clear('thread-1');
    assert.equal(r.status, 'ok');
    assert.equal(runner._sessions['thread-1'], undefined);
    assert.ok(runner._clearedChannels.has('thread-1'));
  });
});
