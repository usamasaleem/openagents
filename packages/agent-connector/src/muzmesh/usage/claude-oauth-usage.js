'use strict';

/**
 * Claude subscription limits straight from Anthropic, for the account this computer's Claude Code
 * is signed in to (the one the usage card labels).
 *
 * Why: the statusLine hook only fires in an interactive Claude Code session and carries no account
 * identity, so its numbers go stale and can belong to another login. This asks the same endpoint
 * Claude Code's own /usage screen uses.
 *
 * Credentials: the sign-in token is read locally (macOS Keychain item "Claude Code-credentials", or
 * ~/.claude/.credentials.json elsewhere) and sent ONLY to api.anthropic.com as a bearer header.
 * It is never written, logged, cached on disk, refreshed, or included in anything uploaded to the
 * workspace. Only percentages and reset times leave this file. Turn it off with
 * MUZMESH_CLAUDE_USAGE_API=0.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ENDPOINT = 'https://api.anthropic.com/api/oauth/usage';
const KEYCHAIN_SERVICE = 'Claude Code-credentials';
const TTL_MS = 60 * 1000;           // reuse a good answer for a minute
const BACKOFF_MS = 5 * 60 * 1000;   // after a failure or 429, leave Anthropic alone for 5 minutes
const TIMEOUT_MS = 10 * 1000;

let cache = { at: 0, windows: [], backoffUntil: 0 };

function homeDir(env) { return env.HOME || env.USERPROFILE || os.homedir(); }

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function readOauth({ env, platform, exec }) {
  let doc = null;
  // The Keychain belongs to the real user account: a sandboxed or test HOME never reaches it.
  if (platform === 'darwin' && path.resolve(homeDir(env)) === path.resolve(os.homedir())) {
    try {
      const raw = exec('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
      doc = JSON.parse(String(raw).trim());
    } catch { doc = null; }
  }
  if (!doc) doc = readJson(path.join(homeDir(env), '.claude', '.credentials.json'));
  const oauth = doc && doc.claudeAiOauth && typeof doc.claudeAiOauth === 'object' ? doc.claudeAiOauth : null;
  return oauth && typeof oauth.accessToken === 'string' && oauth.accessToken ? oauth : null;
}

function pct(v) {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n * 100) / 100 : null;
}

/** Pure: the endpoint's JSON to normalized windows. */
function parseUsage(body, nowMs = Date.now()) {
  if (!body || typeof body !== 'object') return [];
  const out = [];
  for (const [src, key, minutes, label] of [
    ['five_hour', 'five_hour', 300, '5-hour window'],
    ['seven_day', 'seven_day', 10080, '7-day window'],
  ]) {
    const w = body[src];
    if (!w || typeof w !== 'object') continue;
    const usedPercent = pct(w.utilization_precise != null ? w.utilization_precise : w.utilization);
    if (usedPercent == null) continue;
    const resetMs = Date.parse(w.resets_at);
    out.push({
      key,
      label,
      usedPercent,
      resetsAt: Number.isFinite(resetMs) ? Math.floor(resetMs / 1000) : null,
      windowMinutes: minutes,
      observedAt: new Date(nowMs).toISOString(),
      source: 'provider',
    });
  }
  return out;
}

async function fetchClaudeWindows({
  env = process.env, now = Date.now(), platform = process.platform,
  exec = execFileSync, fetchFn = globalThis.fetch, force = false,
} = {}) {
  if (String(env.MUZMESH_CLAUDE_USAGE_API || '').trim() === '0') return [];
  if (!force && now < cache.backoffUntil) return cache.windows;
  if (!force && now - cache.at < TTL_MS) return cache.windows;
  if (typeof fetchFn !== 'function') return [];

  const oauth = readOauth({ env, platform, exec });
  if (!oauth) return [];
  // Only the sign-in of this computer's own Claude Code, and only while its token is valid. We never refresh it.
  const config = readJson(path.join(homeDir(env), '.claude.json'));
  const configUuid = config && config.oauthAccount && config.oauthAccount.accountUuid;
  if (configUuid && oauth.accountUuid && configUuid !== oauth.accountUuid) return [];
  if (typeof oauth.expiresAt === 'number' && oauth.expiresAt <= now + 30 * 1000) return [];

  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
  try {
    const res = await fetchFn(ENDPOINT, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${oauth.accessToken}`,
        'anthropic-beta': 'oauth-2025-04-20',
        'User-Agent': 'muzmesh-usage-connector',
      },
      signal: ctl ? ctl.signal : undefined,
    });
    if (!res || !res.ok) {
      cache = { at: now, windows: [], backoffUntil: now + BACKOFF_MS };
      return [];
    }
    const windows = parseUsage(await res.json(), now);
    cache = { at: now, windows, backoffUntil: 0 };
    return windows;
  } catch {
    cache = { at: now, windows: [], backoffUntil: now + BACKOFF_MS };
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function resetCacheForTests() { cache = { at: 0, windows: [], backoffUntil: 0 }; }

module.exports = { fetchClaudeWindows, parseUsage, resetCacheForTests };
