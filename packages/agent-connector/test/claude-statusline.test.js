'use strict';
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const sl = require('../src/muzmesh/usage/claude-statusline');

const SCRIPT = path.join(__dirname, '../src/muzmesh/usage/claude-statusline.js');
let home; let env;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-'));
  env = { ...process.env, HOME: home, USERPROFILE: home, OPENAGENTS_USAGE_LIVE_DIR: path.join(home, 'live'), CLAUDE_CONFIG_DIR: path.join(home, '.claude') };
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const doc = (five, week, now = Math.floor(Date.now() / 1000)) => ({
  model: { id: 'x' }, cwd: '/secret/place', transcript_path: '/secret/t.jsonl',
  rate_limits: { five_hour: { used_percentage: five, resets_at: now + 3600 }, seven_day: { used_percentage: week, resets_at: now + 86400 } },
});

describe('claude statusline hook', () => {
  it('keeps only the two limits, nothing else from the document', () => {
    const out = sl.extractRateLimits(doc(23.5, 41));
    assert.deepEqual(Object.keys(out.rateLimits), ['five_hour', 'seven_day']);
    assert.equal(out.rateLimits.five_hour.usedPercent, 23.5);
    assert.ok(!JSON.stringify(out).includes('secret'));
  });
  it('ignores documents without limits or with bad numbers', () => {
    assert.equal(sl.extractRateLimits({}), null);
    assert.equal(sl.extractRateLimits({ rate_limits: { five_hour: { used_percentage: 'x' } } }), null);
  });
  it('running it writes a private snapshot the collector reads, and prints nothing', () => {
    const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(doc(12, 34)), env, encoding: 'utf8' });
    assert.equal(r.status, 0); assert.equal(r.stdout, '');
    const w = sl.readWindows({ env });
    assert.deepEqual(w.map((x) => [x.key, x.usedPercent]), [['five_hour', 12], ['seven_day', 34]]);
    assert.ok(w[0].observedAt);
    if (process.platform !== 'win32') {                         // Windows has no POSIX permission bits
      assert.equal(fs.statSync(path.join(home, 'live', sl.SNAPSHOT)).mode & 0o077, 0);
    }
  });
  it('a document without limits does not erase the last good numbers', () => {
    spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(doc(12, 34)), env });
    spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify({ model: {} }), env });
    assert.equal(sl.readWindows({ env }).length, 2);
  });
  it('drops windows after their reset and observations that are too old', () => {
    spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(doc(12, 34)), env });
    const later = Date.now() + 2 * 3600 * 1000;               // past the 5-hour reset (1h), before the weekly one
    assert.deepEqual(sl.readWindows({ env, nowMs: later }).map((x) => x.key), ['seven_day']);
    assert.deepEqual(sl.readWindows({ env, nowMs: Date.now() + 13 * 3600 * 1000 }), []);
  });
  it('enable keeps a previous status line working, disable restores it', () => {
    const settings = path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, JSON.stringify({ theme: 'dark', statusLine: { type: 'command', command: 'echo mine' } }));
    const lines = []; assert.equal(sl.enable(env, (l) => lines.push(l)), 0);
    let s = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert.equal(s.theme, 'dark'); assert.ok(s.statusLine.command.includes('claude-statusline.js'));
    assert.ok(fs.existsSync(`${settings}.muzmesh-backup`));
    const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(doc(1, 2)), env, encoding: 'utf8' });
    assert.equal(r.stdout.trim(), 'mine');                      // the person's own status line still renders
    assert.equal(sl.disable(env, () => {}), 0);
    s = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert.deepEqual(s.statusLine, { type: 'command', command: 'echo mine' });
  });
  it('enable refuses a settings file it cannot parse', () => {
    const settings = path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, '{ not json');
    assert.equal(sl.enable(env, () => {}), 1);
    assert.equal(fs.readFileSync(settings, 'utf8'), '{ not json');
  });
  it('the Claude collector reports the hook windows with their observation time', () => {
    spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(doc(12, 34)), env });
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    const { collectClaude } = require('../src/muzmesh/usage/collectors');
    const { accounts } = collectClaude({ env, home });
    const wins = accounts[0].snapshot.windows;
    assert.deepEqual(wins.map((x) => [x.key, x.usedPercent]).sort(), [['five_hour', 12], ['seven_day', 34]]);
    assert.ok(wins.every((x) => x.observedAt));
  });
});
