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
 *
 * More than one login: list extra Claude Code config directories (what CLAUDE_CONFIG_DIR points at,
 * e.g. an Orca managed account's `home`) in ~/.openagents/usage-extra-claude.json as
 * {"configDirs": ["/abs/path", ...]}. Each is read the same way, from its own Keychain item
 * ("Claude Code-credentials-" + first 8 hex of sha256(dir)) or its own .credentials.json, and shows
 * up as its own account with its own email. Nothing is discovered automatically.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { fingerprint } = require('./fingerprint');

const ENDPOINT = 'https://api.anthropic.com/api/oauth/usage';
const KEYCHAIN_SERVICE = 'Claude Code-credentials';
const TTL_MS = 60 * 1000;           // reuse a good answer for a minute
const BACKOFF_MS = 5 * 60 * 1000;   // after a failure or 429, leave Anthropic alone for 5 minutes
const TIMEOUT_MS = 10 * 1000;

const caches = new Map(); // one per config dir ('' = this computer's default login)
const MAX_EXTRA = 5;

function homeDir(env) { return env.HOME || env.USERPROFILE || os.homedir(); }

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function locations(env, configDir) {
  if (!configDir) {
    const home = homeDir(env);
    return {
      service: KEYCHAIN_SERVICE,
      // The Keychain belongs to the real user account: a sandboxed or test HOME never reaches it.
      keychain: path.resolve(home) === path.resolve(os.homedir()),
      credsFile: path.join(home, '.claude', '.credentials.json'),
      configFile: path.join(home, '.claude.json'),
    };
  }
  const dir = path.resolve(configDir);
  return {
    service: `${KEYCHAIN_SERVICE}-${crypto.createHash('sha256').update(dir, 'utf8').digest('hex').slice(0, 8)}`,
    keychain: true,
    credsFile: path.join(dir, '.credentials.json'),
    configFile: path.join(dir, '.claude.json'),
  };
}

function readOauth({ loc, platform, exec }) {
  let doc = null;
  if (platform === 'darwin' && loc.keychain) {
    try {
      const raw = exec('security', ['find-generic-password', '-s', loc.service, '-w'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
      doc = JSON.parse(String(raw).trim());
    } catch { doc = null; }
  }
  if (!doc) doc = readJson(loc.credsFile);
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

/** Returns { windows, oauth, account } for one login; windows empty when unavailable. The token never leaves this call. */
async function fetchLogin({ env, now, platform, exec, fetchFn, force, configDir = null }) {
  const none = { windows: [], oauth: null, account: null };
  const key = configDir ? path.resolve(configDir) : '';
  const cache = caches.get(key) || { at: 0, result: none, backoffUntil: 0 };
  if (!force && now < cache.backoffUntil) return cache.result;
  if (!force && now - cache.at < TTL_MS) return cache.result;
  if (typeof fetchFn !== 'function') return none;

  const loc = locations(env, configDir);
  const oauth = readOauth({ loc, platform, exec });
  if (!oauth) return none;
  // Only this login's own account, and only while its token is valid. We never refresh it.
  const config = readJson(loc.configFile);
  const account = config && config.oauthAccount && typeof config.oauthAccount === 'object' ? config.oauthAccount : null;
  if (account && account.accountUuid && oauth.accountUuid && account.accountUuid !== oauth.accountUuid) return none;
  if (typeof oauth.expiresAt === 'number' && oauth.expiresAt <= now + 30 * 1000) return none;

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
      caches.set(key, { at: now, result: none, backoffUntil: now + BACKOFF_MS });
      return none;
    }
    const windows = parseUsage(await res.json(), now);
    // Keep only what may leave this function: no token.
    const result = {
      windows,
      oauth: { accountUuid: oauth.accountUuid || null, subscriptionType: oauth.subscriptionType || null },
      account: account ? { accountUuid: account.accountUuid || null, emailAddress: account.emailAddress || null } : null,
    };
    caches.set(key, { at: now, result, backoffUntil: 0 });
    return result;
  } catch {
    caches.set(key, { at: now, result: none, backoffUntil: now + BACKOFF_MS });
    return none;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function disabled(env) { return String(env.MUZMESH_CLAUDE_USAGE_API || '').trim() === '0'; }

async function fetchClaudeWindows({
  env = process.env, now = Date.now(), platform = process.platform,
  exec = execFileSync, fetchFn = globalThis.fetch, force = false, configDir = null,
} = {}) {
  if (disabled(env)) return [];
  return (await fetchLogin({ env, now, platform, exec, fetchFn, force, configDir })).windows;
}

function extraConfigFile(env) {
  return env.MUZMESH_CLAUDE_EXTRA_FILE || path.join(homeDir(env), '.openagents', 'usage-extra-claude.json');
}

function cleanEmail(v) {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(e) ? e.slice(0, 254) : null;
}

/** Extra Claude logins listed in the config file, each as its own usage account (limits only). */
async function fetchExtraClaudeAccounts({
  env = process.env, now = Date.now(), platform = process.platform,
  exec = execFileSync, fetchFn = globalThis.fetch, force = false,
} = {}) {
  if (disabled(env)) return [];
  const cfg = readJson(extraConfigFile(env));
  const dirs = (cfg && Array.isArray(cfg.configDirs) ? cfg.configDirs : [])
    .filter((d) => typeof d === 'string' && path.isAbsolute(d)).slice(0, MAX_EXTRA);
  const accounts = [];
  for (const configDir of dirs) {
    const r = await fetchLogin({ env, now, platform, exec, fetchFn, force, configDir });
    if (!r.windows.length || !r.account) continue;
    const identity = r.account.accountUuid || r.account.emailAddress;
    if (!identity) continue;
    const plan = r.oauth && r.oauth.subscriptionType ? String(r.oauth.subscriptionType).slice(0, 40) : null;
    const email = cleanEmail(r.account.emailAddress);
    accounts.push({
      provider: 'claude_code',
      accountFingerprint: fingerprint('claude_code', identity),
      label: plan ? `Claude ${plan}` : 'Claude Code',
      authKind: 'subscription_cli',
      meta: email ? { accountEmail: email } : undefined,
      staleAfterSeconds: 900,
      snapshot: {
        observedAt: now,
        planType: plan,
        windows: r.windows,
        health: { status: 'connected' },
        capabilities: { subscription_windows: { status: 'reported' }, health: { status: 'local' } },
        liveSession: null,
      },
      sync: { collector: 'claude_code', lastAttemptAt: now, lastSuccessAt: now, eventsInWindow: 0 },
    });
  }
  return accounts;
}

function resetCacheForTests() { caches.clear(); }

module.exports = { fetchClaudeWindows, fetchExtraClaudeAccounts, parseUsage, resetCacheForTests };
