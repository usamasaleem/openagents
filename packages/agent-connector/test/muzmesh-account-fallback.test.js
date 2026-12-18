'use strict';
/** A turn stopped by a usage limit runs again on the next listed account. */
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const home = require('./helpers/temp-home').useTempHome();

const ClaudeAdapter = require('../src/adapters/claude');
const CodexAdapter = require('../src/adapters/codex');
const fallback = require('../src/muzmesh/account-fallback');

const backup = path.join(home, 'backup');
fs.mkdirSync(backup);

// Fake CLIs: the main account is out of usage, the backup answers.
function script(name, body) {
  const file = path.join(home, name);
  fs.writeFileSync(file, `#!/usr/bin/env node\n${body}`, { mode: 0o755 });
  return file;
}
const out = 'const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");';
const codexBin = script('fake-codex.js', `${out}
let prompt = '';
process.stdin.on('data', (d) => { prompt += d; }).on('end', () => {
  const dir = process.env.CODEX_HOME || '';
  require('fs').appendFileSync(${JSON.stringify(path.join(home, 'codex.log'))},
    JSON.stringify({ dir, args: process.argv.slice(2), retried: prompt.includes('cut off by a usage limit') }) + '\\n');
  out({ type: 'thread.started', thread_id: dir ? 'backup-thread' : 'main-thread' });
  out({ type: 'turn.started' });
  if (dir === ${JSON.stringify(backup)}) {
    out({ type: 'item.completed', item: { type: 'agent_message', text: 'from backup' } });
    out({ type: 'turn.completed', usage: {} });
  } else {
    out({ type: 'turn.failed', error: { message: process.env.FAKE_ERROR || "You've hit your usage limit. Try again in 2 hours." } });
    process.exitCode = 1;
  }
});`);
const claudeBin = script('fake-claude.js', `${out}
process.stdin.on('data', () => {
  const ok = process.env.CLAUDE_CONFIG_DIR === ${JSON.stringify(backup)};
  const text = ok ? 'from backup' : "You've hit your limit · resets 3pm";
  out({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  out({ type: 'result', subtype: 'success', is_error: !ok, result: text, session_id: ok ? 'backup-session' : 'main-session' });
});`);

function mk(Adapter, env) {
  const adapter = new Adapter({
    workspaceId: `ws-${Math.random().toString(36).slice(2)}`,
    channelName: 'general', token: 'tok', agentName: 'agent',
    agentEnv: { PATH: process.env.PATH, HOME: home, ...env },
    workingDir: home,
  });
  adapter.posted = [];
  adapter.sendResponse = async (ch, t) => { adapter.posted.push(['reply', t]); };
  adapter.sendError = async (ch, t) => { adapter.posted.push(['error', t]); };
  adapter.sendStatus = async (ch, t) => { if (/usage limit/.test(t)) adapter.posted.push(['status', t]); };
  adapter.sendThinking = async () => {};
  adapter._autoTitleAndSendStatus = async () => {};
  return adapter;
}

const msg = { content: 'hello', sessionId: 'general', senderName: 'me' };
const SWITCHED = (name) => ['status', `${name} hit the usage limit on its main account. Continuing on backup account 1.`];

describe('account fallback', { skip: process.platform === 'win32' }, () => {
  beforeEach(() => fallback._cooling.clear());

  function codex(env) {
    const adapter = mk(CodexAdapter, env);
    adapter._codexBin = codexBin;
    adapter._useCliMode = true;
    adapter._channelThreads.general = 'main-thread';
    return adapter;
  }
  const calls = () => fs.readFileSync(path.join(home, 'codex.log'), 'utf8').trim().split('\n').map(JSON.parse);

  it('reruns Codex on the backup, keeps both threads, and stays there until reset', async () => {
    const adapter = codex({ MUZMESH_FALLBACK_ACCOUNTS: backup });
    await adapter._handleMessage(msg);
    assert.deepEqual(adapter.posted, [SWITCHED('Codex'), ['reply', 'from backup']]);
    assert.equal(adapter._channelThreads.general, 'main-thread');
    let [first, second] = calls();
    assert.ok(first.args.includes('main-thread'));
    assert.ok(!second.args.includes('resume'));
    assert.equal(second.retried, true);

    adapter.posted = [];
    fs.rmSync(path.join(home, 'codex.log'));
    await adapter._handleMessage(msg);
    assert.deepEqual(adapter.posted, [['reply', 'from backup']]);
    [first] = calls();
    assert.ok(first.args.includes('backup-thread'));
    assert.equal(first.dir, backup);
  });

  it('changes nothing without a list', async () => {
    const adapter = codex({});
    await adapter._handleMessage(msg);
    assert.equal(adapter.posted.length, 1);
    assert.equal(adapter.posted[0][0], 'error');
  });

  it('does not switch for an ordinary rate limit', async () => {
    const adapter = codex({ MUZMESH_FALLBACK_ACCOUNTS: backup, FAKE_ERROR: '429 Too Many Requests' });
    await adapter._handleMessage(msg);
    assert.deepEqual(adapter.posted.map((p) => p[0]), ['error']);
  });

  it('reruns Claude on the backup and leaves the main session alone', async () => {
    const adapter = mk(ClaudeAdapter, { MUZMESH_FALLBACK_ACCOUNTS: backup });
    adapter._channelSessions.general = 'main-session';
    adapter._saveSessions = () => {};
    adapter._fetchGlossary = async () => ({ error: true });
    adapter.getBrowserEnabled = async () => false;
    adapter._prepareSession = async () => {};
    adapter._queueTodoNudge = async () => {};
    adapter._buildChannelRecap = async () => '';
    adapter._buildClaudeCmd = () => ({ cmd: [claudeBin], mcpConfigFile: null });
    try {
      await adapter._handleMessage(msg);
      assert.deepEqual(adapter.posted, [SWITCHED('Claude'), ['reply', 'from backup']]);
      assert.equal(adapter._channelSessions.general, 'main-session');
    } finally {
      await adapter._killPersistentProc('general');
    }
  });

  it('reads reset times', () => {
    const now = 1_700_000_000_000;
    assert.equal(fallback.resetTime('try again in 1 day 2 hours', null, now), now + 93_600_000);
    assert.equal(fallback.resetTime('usage limit reached|1700003600', null, now), now + 3_600_000);
    assert.equal(fallback.resetTime('nothing', 1700000060, now), now + 60_000);
    assert.equal(fallback.resetTime('nothing', null, now), now + 3_600_000);
  });
});

it('a usage limit with a fallback account is not a failed health check', () => {
  const { limitIsCovered } = fallback;
  const dir = fs.mkdtempSync(path.join(home.dir || require('os').tmpdir(), 'mm-fb-'));
  assert.strictEqual(limitIsCovered('claude', { MUZMESH_FALLBACK_ACCOUNTS: dir }), true);
  assert.strictEqual(limitIsCovered('claude', {}), false);
  assert.strictEqual(limitIsCovered('opencode', { MUZMESH_FALLBACK_ACCOUNTS: dir }), false);
});
