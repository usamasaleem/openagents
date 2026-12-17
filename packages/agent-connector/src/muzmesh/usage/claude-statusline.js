#!/usr/bin/env node
'use strict';

/**
 * Claude Code subscription limits, through Claude Code's own documented `statusLine` hook.
 *
 * Claude Code runs the configured statusLine command in interactive sessions and pipes it a JSON
 * document that includes `rate_limits.five_hour` and `rate_limits.seven_day` (`used_percentage`,
 * `resets_at`) for Claude.ai subscribers. This file is that command. It keeps ONLY those numbers
 * (plus the time they were seen) in a local file that the usage collector reads. It never reads or
 * stores credentials, prompts or transcripts, and it sends nothing anywhere.
 *
 *   claude-statusline.js            (what Claude Code runs: JSON on stdin)
 *   claude-statusline.js enable     opt in: set Claude Code's statusLine to this script
 *   claude-statusline.js disable    undo it and restore the previous statusLine
 *   claude-statusline.js status
 *
 * Provider-specific and replaceable: the rest of the workspace only sees normalized windows.
 * Data exists only while a Claude Code session is open on that computer. Headless runs (the
 * workspace's own agent) do not invoke the statusLine, so the numbers can be minutes or hours old;
 * the collector labels each window with when it was observed.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SNAPSHOT = 'claude-statusline.json';
const CHAIN = 'claude-statusline.chain.json';
const MAX_STDIN = 1024 * 1024;

function liveDir(env = process.env) {
  return env.OPENAGENTS_USAGE_LIVE_DIR || path.join(os.homedir(), '.openagents', 'usage-live');
}
function claudeSettingsPath(env = process.env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  return path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'settings.json');
}

function pct(v) {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n * 100) / 100 : null;
}
function epoch(v) {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n > 1e12 ? n / 1000 : n);
}

/** The only fields we keep from Claude Code's statusLine JSON. Pure, for tests. */
function extractRateLimits(doc, nowMs = Date.now()) {
  const rl = doc && typeof doc === 'object' ? doc.rate_limits : null;
  if (!rl || typeof rl !== 'object') return null;
  const out = {};
  for (const key of ['five_hour', 'seven_day']) {
    const w = rl[key];
    if (!w || typeof w !== 'object') continue;
    const usedPercent = pct(w.used_percentage);
    if (usedPercent == null) continue;
    out[key] = { usedPercent, resetsAt: epoch(w.resets_at) };
  }
  return Object.keys(out).length ? { observedAt: new Date(nowMs).toISOString(), rateLimits: out } : null;
}

function writeAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

/**
 * Windows from the last statusLine observation, for the collector. Windows whose reset time has
 * passed are dropped (their number no longer describes anything), as are observations older than
 * `maxAgeMs`. Each window carries the time it was observed.
 */
function readWindows({ env = process.env, nowMs = Date.now(), maxAgeMs = 12 * 3600 * 1000 } = {}) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(path.join(liveDir(env), SNAPSHOT), 'utf8')); } catch { return []; }
  const observedMs = Date.parse(doc && doc.observedAt);
  if (!Number.isFinite(observedMs) || nowMs - observedMs > maxAgeMs) return [];
  const out = [];
  for (const [key, w] of Object.entries((doc && doc.rateLimits) || {})) {
    if (!w || pct(w.usedPercent) == null) continue;
    if (w.resetsAt && w.resetsAt * 1000 <= nowMs) continue;
    out.push({
      key,
      label: key === 'five_hour' ? '5-hour window' : '7-day window',
      usedPercent: w.usedPercent,
      resetsAt: w.resetsAt || null,
      windowMinutes: key === 'five_hour' ? 300 : 10080,
      observedAt: doc.observedAt,
    });
  }
  return out;
}

function readStdin() {
  try {
    const chunks = []; let size = 0; const buf = Buffer.alloc(65536); let n;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      try { n = fs.readSync(0, buf, 0, buf.length, null); } catch (e) { if (e.code === 'EAGAIN') continue; if (e.code === 'EOF') break; throw e; }
      if (!n) break;
      size += n; if (size > MAX_STDIN) break;
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
    return Buffer.concat(chunks).toString('utf8');
  } catch { return ''; }
}

function runHook(env = process.env) {
  const input = readStdin();
  try {
    const snap = extractRateLimits(JSON.parse(input));
    if (snap) writeAtomic(path.join(liveDir(env), SNAPSHOT), snap);
  } catch { /* never break the status line */ }
  // Keep the person's own status line, if they had one.
  try {
    const chain = JSON.parse(fs.readFileSync(path.join(liveDir(env), CHAIN), 'utf8'));
    if (chain && typeof chain.command === 'string' && chain.command) {
      const r = spawnSync(chain.command, { input, shell: true, encoding: 'utf8', timeout: 3000, env });
      if (r.stdout) process.stdout.write(r.stdout);
    }
  } catch { /* none */ }
}

function ownCommand() {
  return `"${process.execPath}" "${__filename}"`;
}
function isOurs(sl) {
  return !!(sl && typeof sl.command === 'string' && sl.command.includes('claude-statusline.js'));
}

function enable(env = process.env, print = console.log) {
  const file = claudeSettingsPath(env);
  let settings = {};
  if (fs.existsSync(file)) {
    try { settings = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { print(`Not changed: ${file} is not valid JSON.`); return 1; }
    const backup = `${file}.muzmesh-backup`;
    if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
  }
  if (isOurs(settings.statusLine)) { print('Already enabled.'); return 0; }
  const prev = settings.statusLine && typeof settings.statusLine === 'object' ? settings.statusLine : null;
  writeAtomic(path.join(liveDir(env), CHAIN), { command: prev && prev.type === 'command' ? prev.command : null, previous: prev });
  settings.statusLine = { type: 'command', command: ownCommand(), ...(prev && prev.padding != null ? { padding: prev.padding } : {}) };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  print(`Enabled. Claude Code will pass its usage limits to ${path.basename(__filename)} while a session is open.`);
  print(prev ? 'Your existing status line keeps working.' : 'You had no status line; nothing visible changes.');
  print('Undo with: node ' + __filename + ' disable');
  return 0;
}

function disable(env = process.env, print = console.log) {
  const file = claudeSettingsPath(env);
  let settings;
  try { settings = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { print('Nothing to undo.'); return 0; }
  if (!isOurs(settings.statusLine)) { print('Not enabled.'); return 0; }
  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(path.join(liveDir(env), CHAIN), 'utf8')).previous; } catch { /* none */ }
  if (previous) settings.statusLine = previous; else delete settings.statusLine;
  fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  print('Disabled. Your previous status line setting is restored.');
  return 0;
}

function status(env = process.env, print = console.log) {
  let enabled = false;
  try { enabled = isOurs(JSON.parse(fs.readFileSync(claudeSettingsPath(env), 'utf8')).statusLine); } catch { /* no file */ }
  print(`Claude usage hook: ${enabled ? 'enabled' : 'not enabled'}`);
  const w = readWindows({ env });
  print(w.length ? w.map((x) => `  ${x.key}: ${x.usedPercent}% (seen ${x.observedAt})`).join('\n') : '  no current limits seen yet (open Claude Code and send a message)');
  return 0;
}

module.exports = { extractRateLimits, readWindows, enable, disable, status, SNAPSHOT };

if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'enable') process.exitCode = enable();
  else if (cmd === 'disable') process.exitCode = disable();
  else if (cmd === 'status') process.exitCode = status();
  else runHook();
}
