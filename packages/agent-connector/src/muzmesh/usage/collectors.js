'use strict';

/**
 * Local, read-only usage collectors for the CLI agents on this device.
 *
 * Everything collected here is local history: provider CLIs do not expose a
 * complete account-usage API to third-party processes, so we read the same
 * logs the CLIs themselves write (never prompts/tool output) and only report
 * numbers that are actually present. Missing metrics stay null + unsupported;
 * nothing is estimated into a quota field.
 *
 * Credentials never leave this module: account identities are one-way
 * fingerprints, and no token/key value is copied into the payload.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  fingerprint, localUserIdentity, safeLabel, toIso, toEpochSeconds,
} = require('./fingerprint');

const DEFAULT_LOOKBACK_DAYS = 14;
const MAX_FILES = 80;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

function num(value) {
  if (value == null || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function int(value) {
  const n = num(value);
  return n == null ? null : Math.round(n);
}

function clampPercent(value) {
  const n = num(value);
  if (n == null) return null;
  return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
}

function homeDir(env) {
  return env.HOME || env.USERPROFILE || os.homedir();
}

function readJsonFile(file, maxBytes = 512 * 1024) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { return null; }
}

function walkFiles(root, { sinceMs, maxFiles = MAX_FILES, suffix = '.jsonl' } = {}) {
  const out = [];
  const stack = [{ dir: root, depth: 0 }];
  while (stack.length && out.length < maxFiles * 3) {
    const { dir, depth } = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 5) stack.push({ dir: full, depth: depth + 1 });
      } else if (entry.isFile() && entry.name.endsWith(suffix)) {
        try {
          const st = fs.statSync(full);
          if (!sinceMs || st.mtimeMs >= sinceMs) out.push({ file: full, mtimeMs: st.mtimeMs, size: st.size });
        } catch {}
      }
    }
  }
  // Newest first so a capped read still catches the live sessions.
  out.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return out.slice(0, maxFiles);
}

function readJsonLines(file, maxLines = 4000) {
  let text;
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_FILE_BYTES) {
      // Read only the tail of very large transcripts; newest usage is there.
      const fd = fs.openSync(file, 'r');
      try {
        const length = Math.min(MAX_FILE_BYTES, st.size);
        const buf = Buffer.alloc(length);
        fs.readSync(fd, buf, 0, length, st.size - length);
        text = buf.toString('utf8');
      } finally { fs.closeSync(fd); }
    } else {
      text = fs.readFileSync(file, 'utf8');
    }
  } catch { return []; }
  const lines = text.split('\n').filter(Boolean).slice(-maxLines);
  const out = [];
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object') out.push(parsed);
    } catch {}
  }
  return out;
}

function projectInfo(cwd) {
  const clean = safeLabel(cwd, null, 240);
  if (!clean) return { projectKey: null, projectLabel: null };
  return { projectKey: `path:${clean}`, projectLabel: path.basename(clean) || clean };
}

// USD per million tokens. Only used to produce clearly-labelled estimates
// (cost.kind = "estimated", source = "local_pricing") when the provider/CLI
// itself did not report a cost for the turn. Unknown models stay null.
const PRICING = [
  { match: /claude.*opus-4[-.]?5/i, input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  { match: /claude.*opus/i, input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 },
  { match: /claude.*sonnet/i, input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  { match: /claude.*haiku/i, input: 0.8, output: 4, cacheRead: 0.08, cacheWrite: 1 },
  { match: /gpt-5.*codex|codex/i, input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 0 },
  { match: /gpt-5/i, input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 0 },
  { match: /^o3|^o4/i, input: 2, output: 8, cacheRead: 0.5, cacheWrite: 0 },
];

function estimateCost(model, tokens = {}) {
  if (!model) return null;
  const rule = PRICING.find((p) => p.match.test(model));
  if (!rule) return null;
  const input = num(tokens.input) || 0;
  const output = num(tokens.output) || 0;
  const cacheRead = num(tokens.cachedRead) || 0;
  const cacheWrite = num(tokens.cacheWrite) || 0;
  if (!input && !output && !cacheRead && !cacheWrite) return null;
  const usd = (
    input * rule.input + output * rule.output
    + cacheRead * rule.cacheRead + cacheWrite * rule.cacheWrite
  ) / 1e6;
  if (!Number.isFinite(usd) || usd <= 0) return null;
  return { amountUsd: Math.round(usd * 1e6) / 1e6, kind: 'estimated', source: 'local_pricing' };
}

// ---------------------------------------------------------------------------
// Claude Code (~/.claude)
// ---------------------------------------------------------------------------

function claudeCapabilities({ hasWindows = false } = {}) {
  return {
    model: { status: 'reported' },
    model_version: { status: 'unavailable', reason: 'not_exposed' },
    effective_effort: { status: 'unavailable', reason: 'not_exposed' },
    context_window: { status: 'unavailable', reason: 'not_exposed' },
    context_utilization: { status: 'unavailable', reason: 'not_exposed' },
    tokens: { status: 'reported' },
    session_duration: { status: 'local' },
    estimated_cost: { status: 'local' },
    actual_cost: { status: 'unavailable', reason: 'requires_admin_key' },
    subscription_windows: hasWindows ? { status: 'reported' } : { status: 'unavailable', reason: 'not_exposed' },
    credits: { status: 'unavailable', reason: 'not_exposed' },
    health: { status: 'local' },
  };
}

// Only the sign-in email is read for display. No token is ever sent.
function cleanEmail(v) {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(e) ? e.slice(0, 254) : null;
}

function jwtEmail(idToken) {
  try {
    const part = String(idToken || '').split('.')[1];
    if (!part) return null;
    const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return cleanEmail(claims && claims.email);
  } catch { return null; }
}

function claudeIdentity(env, home) {
  const creds = readJsonFile(path.join(home, '.claude', '.credentials.json'));
  const oauth = creds && creds.claudeAiOauth && typeof creds.claudeAiOauth === 'object' ? creds.claudeAiOauth : null;
  const config = readJsonFile(path.join(home, '.claude.json'));
  const oauthAccount = config && config.oauthAccount && typeof config.oauthAccount === 'object' ? config.oauthAccount : null;
  const rawIdentity = (oauthAccount && (oauthAccount.accountUuid || oauthAccount.emailAddress || oauthAccount.organizationUuid))
    || (oauth && (oauth.accountUuid || oauth.subscriptionType))
    || env.ANTHROPIC_API_KEY
    || localUserIdentity('claude_code');
  const hasOauth = !!(oauth && (oauth.accessToken || oauth.refreshToken || oauth.expiresAt));
  const hasApiKey = !!(env.ANTHROPIC_API_KEY || (oauth && !hasOauth));
  const authKind = hasOauth ? 'subscription_cli' : (hasApiKey ? 'api_key' : 'unknown');
  let expired = false;
  if (hasOauth && num(oauth.expiresAt) != null) {
    const expiresMs = oauth.expiresAt > 1e12 ? oauth.expiresAt : oauth.expiresAt * 1000;
    if (expiresMs <= Date.now() + 30_000) expired = true;
  }
  const planType = safeLabel(
    (oauth && (oauth.subscriptionType || oauth.rateLimitTier))
      || (oauthAccount && oauthAccount.planType) || null,
    null, 40,
  );
  return {
    fingerprint: fingerprint('claude_code', rawIdentity),
    authKind,
    planType,
    email: cleanEmail(oauthAccount && oauthAccount.emailAddress),
    expired,
    label: safeLabel(planType ? `Claude ${planType}` : 'Claude Code', 'Claude Code', 60),
  };
}

function collectClaude({ env = process.env, now = Date.now(), live = null, home = homeDir(env), lookbackDays = DEFAULT_LOOKBACK_DAYS, claudeWindows = null } = {}) {
  const claudeDir = path.join(home, '.claude');
  if (!fs.existsSync(claudeDir)) return { accounts: [], events: [] };
  const identity = claudeIdentity(env, home);
  const sinceMs = now - lookbackDays * 24 * 3600 * 1000;
  const liveState = live && typeof live.readState === 'function'
    ? live.readState('claude-state.json', { env })
    : {};
  const windows = [];
  const rateLimits = liveState.rateLimits && typeof liveState.rateLimits === 'object' ? liveState.rateLimits : null;
  if (rateLimits) {
    for (const [key, entry] of Object.entries(rateLimits)) {
      if (!entry || typeof entry !== 'object') continue;
      const usedPercent = clampPercent(entry.usedPercent);
      if (usedPercent == null) continue;
      const resetsAt = toEpochSeconds(entry.resetsAt);
      windows.push({
        key,
        label: key === 'five_hour' ? '5-hour window' : key === 'seven_day' ? '7-day window' : key,
        usedPercent,
        resetsAt,
        windowMinutes: key === 'five_hour' ? 300 : key === 'seven_day' ? 10080 : null,
      });
    }
  }
  // Claude Code's own statusLine hook (claude-statusline.js): real percentages, newer than the stream's.
  // When Anthropic's own answer for this computer's signed-in account is available it replaces both
  // of the above: the statusLine hook carries no account identity and only updates while an
  // interactive session is open, so it can be stale or belong to another login.
  if (Array.isArray(claudeWindows) && claudeWindows.length) {
    windows.length = 0;
    windows.push(...claudeWindows);
  } else {
    const hook = require('./claude-statusline').readWindows({ env, nowMs: now });
    for (const w of hook) {
      const i = windows.findIndex((x) => x.key === w.key);
      if (i >= 0) windows[i] = w; else windows.push(w);
    }
  }
  const events = [];
  const projectsDir = path.join(claudeDir, 'projects');
  const files = walkFiles(projectsDir, { sinceMs, maxFiles: MAX_FILES });
  const projectsSeen = new Set();
  for (const { file } of files) {
    const lines = readJsonLines(file);
    // One assistant message can span several transcript entries (one per
    // content block), each carrying the same usage snapshot. Keep the entry
    // with the largest output for each message id.
    const byMessage = new Map();
    for (const entry of lines) {
      if (!entry || entry.type !== 'assistant' || entry.isSidechain === true) continue;
      const message = entry.message && typeof entry.message === 'object' ? entry.message : null;
      const usage = message && message.usage && typeof message.usage === 'object' ? message.usage : null;
      if (!message || !usage) continue;
      const msgId = safeLabel(message.id || entry.requestId || entry.uuid, null, 160);
      const occurredAt = toIso(entry.timestamp || message.timestamp) || new Date(now).toISOString();
      if (new Date(occurredAt).getTime() < sinceMs) continue;
      const tokens = {
        input: int(usage.input_tokens),
        output: int(usage.output_tokens),
        cachedRead: int(usage.cache_read_input_tokens),
        cacheWrite: int(usage.cache_creation_input_tokens),
        reasoning: null,
      };
      if ([tokens.input, tokens.output, tokens.cachedRead, tokens.cacheWrite].every((v) => v == null)) continue;
      const key = msgId || `${occurredAt}:${tokens.output ?? 0}:${tokens.input ?? 0}`;
      const prior = byMessage.get(key);
      if (!prior || (tokens.output || 0) >= (prior.tokens.output || 0)) {
        byMessage.set(key, {
          entry, message, tokens, msgId: key, occurredAt,
        });
      }
    }
    for (const { entry, message, tokens, msgId, occurredAt } of byMessage.values()) {
      const cwd = entry.cwd || null;
      const project = projectInfo(cwd);
      if (project.projectKey) projectsSeen.add(project.projectKey);
      const model = safeLabel(message.model, null, 120);
      const cost = estimateCost(model, tokens);
      events.push({
        provider: 'claude_code',
        accountFingerprint: identity.fingerprint,
        source: 'local_history',
        externalEventId: `claude:msg:${msgId}`,
        occurredAt,
        agentName: null,
        projectKey: project.projectKey,
        projectLabel: project.projectLabel,
        sessionId: safeLabel(entry.sessionId, null, 160),
        model,
        modelReported: !!model,
        reasoningEffort: null,
        tokens,
        context: null,
        durationMs: null,
        cost,
      });
    }
  }
  events.sort((a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt)));
  const latest = events.length ? events[events.length - 1] : null;
  const session = liveState.session && typeof liveState.session === 'object' ? liveState.session : {};
  const liveModel = safeLabel(session.modelId || (latest && latest.model) || null, null, 120);
  const liveSessionId = safeLabel(session.sessionId || (latest && latest.sessionId) || null, null, 160);
  const liveSession = (liveModel || liveSessionId || session.cost) ? {
    sessionId: liveSessionId,
    agentName: safeLabel(session.agentName, null, 120),
    modelId: liveModel,
    modelVersion: safeLabel(session.modelVersion, null, 80),
    modelReported: !!liveModel,
    reasoningEffort: session.reasoningEffort || null,
    context: session.context || null,
    durationMs: int(session.durationMs),
    cost: session.cost || null,
    observedAt: toIso(session.observedAt) || new Date(now).toISOString(),
  } : null;
  const health = identity.expired
    ? { status: 'auth_expired', errorCode: 'auth_expired' }
    : (liveState.rateLimitReached ? { status: 'rate_limited', errorCode: 'rate_limit_reached' } : { status: 'connected' });
  const accounts = [{
    provider: 'claude_code',
    accountFingerprint: identity.fingerprint,
    label: identity.label,
    authKind: identity.authKind,
    meta: identity.email ? { accountEmail: identity.email } : undefined,
    staleAfterSeconds: 900,
    snapshot: {
      observedAt: now,
      planType: identity.planType,
      windows: identity.authKind === 'api_key' ? [] : windows,
      rateLimitReached: liveState.rateLimitReached || null,
      health,
      capabilities: claudeCapabilities({ hasWindows: windows.length > 0 && identity.authKind !== 'api_key' }),
      liveSession,
    },
    sync: {
      collector: 'claude_code',
      lastAttemptAt: now,
      lastSuccessAt: now,
      projectsSeen: projectsSeen.size,
      eventsInWindow: events.length,
    },
  }];
  return { accounts, events };
}

// ---------------------------------------------------------------------------
// Codex (~/.codex)
// ---------------------------------------------------------------------------

function codexCapabilities({ hasWindows = false } = {}) {
  return {
    model: { status: 'reported' },
    model_version: { status: 'unavailable', reason: 'not_exposed' },
    effective_effort: { status: 'local' },
    context_window: { status: 'local' },
    context_utilization: { status: 'local' },
    tokens: { status: 'local' },
    session_duration: { status: 'local' },
    estimated_cost: { status: 'local' },
    actual_cost: { status: 'unavailable', reason: 'not_exposed' },
    subscription_windows: hasWindows ? { status: 'reported' } : { status: 'unavailable', reason: 'not_exposed' },
    credits: { status: 'reported' },
    health: { status: 'local' },
  };
}

function codexRateWindows(rateLimits) {
  if (!rateLimits || typeof rateLimits !== 'object') return [];
  const windows = [];
  for (const slot of ['primary', 'secondary']) {
    const raw = rateLimits[slot];
    if (!raw || typeof raw !== 'object') continue;
    const usedPercent = clampPercent(raw.used_percent ?? raw.usedPercent);
    if (usedPercent == null) continue;
    const windowMinutes = int(raw.window_minutes ?? raw.windowMinutes);
    const resetsAt = toEpochSeconds(raw.resets_at ?? raw.resetsAt);
    let key = slot;
    if (windowMinutes === 300) key = 'five_hour';
    else if (windowMinutes === 10080) key = 'seven_day';
    windows.push({
      key,
      label: windowMinutes === 300 ? '5-hour window' : windowMinutes === 10080 ? '7-day window' : `${slot} window`,
      usedPercent,
      windowMinutes,
      resetsAt,
    });
  }
  return windows;
}

function collectCodex({ env = process.env, now = Date.now(), live = null, home = homeDir(env), lookbackDays = DEFAULT_LOOKBACK_DAYS } = {}) {
  const codexDir = path.join(home, '.codex');
  if (!fs.existsSync(codexDir)) return { accounts: [], events: [] };
  const auth = readJsonFile(path.join(codexDir, 'auth.json'));
  const tokensObj = auth && auth.tokens && typeof auth.tokens === 'object' ? auth.tokens : null;
  const apiKey = (auth && (auth.OPENAI_API_KEY || auth.openai_api_key)) || env.OPENAI_API_KEY || null;
  const rawIdentity = (tokensObj && (tokensObj.account_id || tokensObj.accountId))
    || (apiKey ? `key:${String(apiKey)}` : null)
    || localUserIdentity('codex');
  let authKind = 'unknown';
  if (tokensObj && (tokensObj.account_id || tokensObj.access_token || tokensObj.refresh_token)) authKind = 'subscription_cli';
  else if (apiKey) authKind = 'api_key';
  const fp = fingerprint('codex', rawIdentity);

  const sinceMs = now - lookbackDays * 24 * 3600 * 1000;
  const sessionsDir = path.join(codexDir, 'sessions');
  const files = walkFiles(sessionsDir, { sinceMs, maxFiles: MAX_FILES });
  const events = [];
  const windowsByKey = new Map();
  let planType = null;
  let credits = null;
  let latestModel = null;
  let latestEffort = null;
  let latestContext = null;
  let latestSessionId = null;
  let latestObservedAt = null;
  let latestRateLimitSeen = false;

  for (const { file } of files) {
    const lines = readJsonLines(file);
    if (!lines.length) continue;
    let sessionId = null;
    let cwd = null;
    let model = null;
    let effort = null;
    let prevTotals = null;
    let lastOccurredAt = null;
    let sessionStartedAt = null;
    const pending = [];
    const pushRate = (rl, seenAt) => {
      if (!rl || typeof rl !== 'object') return;
      latestRateLimitSeen = true;
      const wins = codexRateWindows(rl);
      for (const w of wins) {
        // A newer window (later reset) always wins. Readings of the same window (resets within a
        // minute of each other) are ordered by when they were seen, not by file order: an older
        // session's lower percentage must never replace a newer one.
        const seenMs = Date.parse(seenAt) || 0;
        const existing = windowsByKey.get(w.key);
        const resets = w.resetsAt || 0;
        const had = existing ? (existing.resetsAt || 0) : 0;
        const newerWindow = resets > had + 60;
        const sameWindow = Math.abs(resets - had) <= 60;
        if (!existing || newerWindow || (sameWindow && seenMs >= (existing._seenMs || 0))) {
          windowsByKey.set(w.key, Object.assign({}, w, { _seenMs: seenMs }));
        }
      }
      if (rl.plan_type || rl.planType) planType = safeLabel(rl.plan_type || rl.planType, planType, 40);
      if (rl.credits && typeof rl.credits === 'object') {
        const c = rl.credits;
        const nextCredits = {
          hasCredits: typeof c.has_credits === 'boolean' ? c.has_credits : (typeof c.hasCredits === 'boolean' ? c.hasCredits : null),
          unlimited: typeof c.unlimited === 'boolean' ? c.unlimited : null,
          balance: num(c.balance),
          balanceCurrency: 'USD',
          source: 'provider',
        };
        if (nextCredits.hasCredits != null || nextCredits.unlimited != null || nextCredits.balance != null) credits = nextCredits;
      }
    };
    for (const entry of lines) {
      const type = entry.type;
      const payload = entry.payload && typeof entry.payload === 'object' ? entry.payload : {};
      if (type === 'session_meta') {
        sessionId = safeLabel(payload.id || sessionId, null, 160);
        cwd = safeLabel(payload.cwd || cwd, null, 240);
        sessionStartedAt = toIso(payload.timestamp) || toIso(entry.timestamp) || sessionStartedAt;
      } else if (type === 'turn_context') {
        if (typeof payload.model === 'string' && payload.model.trim()) model = safeLabel(payload.model, null, 120);
        const eff = payload.effort ?? payload.reasoning_effort ?? payload.reasoningEffort ?? null;
        if (eff != null) effort = safeLabel(eff, null, 30);
        if (payload.cwd) cwd = safeLabel(payload.cwd, cwd, 240);
      } else if (type === 'event_msg' && payload.type === 'token_count') {
        const occurredAt = toIso(entry.timestamp) || new Date(now).toISOString();
        lastOccurredAt = occurredAt;
        pushRate(payload.rate_limits || (payload.info && payload.info.rate_limits) || null, occurredAt);
        const info = payload.info && typeof payload.info === 'object' ? payload.info : null;
        if (!info) continue;
        const total = info.total_token_usage && typeof info.total_token_usage === 'object' ? info.total_token_usage : null;
        const last = info.last_token_usage && typeof info.last_token_usage === 'object' ? info.last_token_usage : null;
        const windowSize = int(info.model_context_window);
        if (last) {
          const ctxUsed = int(last.input_tokens) != null && int(last.output_tokens) != null
            ? int(last.input_tokens) + int(last.output_tokens) : null;
          if (windowSize && ctxUsed != null) {
            latestContext = {
              windowSize,
              usedTokens: Math.min(ctxUsed, windowSize * 4),
              usedPercent: clampPercent((ctxUsed / windowSize) * 100),
            };
          }
        }
        if (total) {
          const cur = {
            input: int(total.input_tokens) || 0,
            cached: int(total.cached_input_tokens) || 0,
            output: int(total.output_tokens) || 0,
            reasoning: int(total.reasoning_output_tokens) || 0,
            total: int(total.total_tokens) || 0,
          };
          if (prevTotals == null) {
            prevTotals = cur;
            // First cumulative snapshot in a resumed file: emit the turn's
            // own last_token_usage if the transcript carried one.
            if (last) {
              const rawInput = int(last.input_tokens) || 0;
              const cached = int(last.cached_input_tokens) || 0;
              const output = int(last.output_tokens) || 0;
              const reasoning = int(last.reasoning_output_tokens);
              pending.push({
                key: `${sessionId || path.basename(file)}:${cur.total}:last`,
                occurredAt,
                tokens: {
                  input: Math.max(0, rawInput - cached),
                  output,
                  cachedRead: cached || null,
                  cacheWrite: null,
                  reasoning,
                },
              });
            }
          } else if (cur.total > prevTotals.total || cur.input > prevTotals.input || cur.output > prevTotals.output) {
            const delta = {
              input: Math.max(0, cur.input - prevTotals.input),
              cached: Math.max(0, cur.cached - prevTotals.cached),
              output: Math.max(0, cur.output - prevTotals.output),
              reasoning: Math.max(0, cur.reasoning - prevTotals.reasoning),
            };
            prevTotals = cur;
            if (delta.input || delta.output || delta.cached || delta.reasoning) {
              pending.push({
                key: `${sessionId || path.basename(file)}:${cur.total}`,
                occurredAt,
                tokens: {
                  input: Math.max(0, delta.input - delta.cached),
                  output: delta.output,
                  cachedRead: delta.cached || null,
                  cacheWrite: null,
                  reasoning: delta.reasoning || null,
                },
              });
            }
          }
        } else if (last) {
          const rawInput = int(last.input_tokens) || 0;
          const cached = int(last.cached_input_tokens) || 0;
          const output = int(last.output_tokens) || 0;
          pending.push({
            key: `${sessionId || path.basename(file)}:${occurredAt}:${rawInput}:${output}`,
            occurredAt,
            tokens: {
              input: Math.max(0, rawInput - cached),
              output,
              cachedRead: cached || null,
              cacheWrite: null,
              reasoning: int(last.reasoning_output_tokens),
            },
          });
        }
        if (model) latestModel = model;
        if (effort) latestEffort = effort;
      }
    }
    if (sessionId || model || pending.length) {
      const project = projectInfo(cwd);
      const seenKeys = new Set();
      for (const item of pending) {
        if (seenKeys.has(item.key)) continue;
        seenKeys.add(item.key);
        const cost = estimateCost(model, item.tokens);
        const durationMs = sessionStartedAt && lastOccurredAt
          ? Math.max(0, new Date(lastOccurredAt).getTime() - new Date(sessionStartedAt).getTime()) : null;
        events.push({
          provider: 'codex',
          accountFingerprint: fp,
          source: 'local_history',
          externalEventId: `codex:evt:${item.key}`,
          occurredAt: item.occurredAt,
          agentName: null,
          projectKey: project.projectKey,
          projectLabel: project.projectLabel,
          sessionId: sessionId || null,
          model,
          modelReported: !!model,
          reasoningEffort: effort ? { configured: effort, effective: effort, source: 'local' } : null,
          tokens: item.tokens,
          context: latestContext,
          durationMs,
          cost,
        });
        if (item.occurredAt > (latestObservedAt || '')) {
          latestObservedAt = item.occurredAt;
          latestSessionId = sessionId || latestSessionId;
        }
      }
    }
  }
  events.sort((a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt)));
  const latest = events.length ? events[events.length - 1] : null;
  const liveState = live && typeof live.readState === 'function' ? live.readState('codex-state.json', { env }) : {};
  const liveSessionState = liveState.session && typeof liveState.session === 'object' ? liveState.session : {};
  const liveModel = safeLabel(liveSessionState.modelId || (latest && latest.model) || latestModel || null, null, 120);
  const liveSession = (liveModel || latestSessionId) ? {
    sessionId: safeLabel(liveSessionState.sessionId || latestSessionId, null, 160),
    agentName: safeLabel(liveSessionState.agentName, null, 120),
    modelId: liveModel,
    modelReported: !!liveModel,
    reasoningEffort: latestEffort ? { configured: latestEffort, effective: latestEffort, source: 'local' } : null,
    context: latestContext,
    observedAt: toIso(liveSessionState.observedAt) || latestObservedAt || new Date(now).toISOString(),
  } : null;
  const windows = Array.from(windowsByKey.values()).map(({ _seenMs, ...w }) => w);
  const hasAuth = !!(auth || apiKey);
  const health = hasAuth ? { status: 'connected' } : { status: 'unavailable', errorCode: 'not_exposed' };
  const accounts = [{
    provider: 'codex',
    accountFingerprint: fp,
    label: planType ? `Codex ${planType}` : 'Codex',
    authKind,
    meta: (authKind === 'subscription_cli' && tokensObj && jwtEmail(tokensObj.id_token)) ? { accountEmail: jwtEmail(tokensObj.id_token) } : undefined,
    staleAfterSeconds: 900,
    snapshot: {
      observedAt: now,
      planType,
      windows: authKind === 'api_key' ? [] : windows,
      credits: authKind === 'api_key' ? null : credits,
      health,
      capabilities: codexCapabilities({ hasWindows: windows.length > 0 && authKind !== 'api_key' }),
      liveSession,
    },
    sync: {
      collector: 'codex',
      lastAttemptAt: now,
      lastSuccessAt: now,
      eventsInWindow: events.length,
      rateLimitsObserved: latestRateLimitSeen,
    },
  }];
  return { accounts, events };
}

// ---------------------------------------------------------------------------
// OpenCode (~/.local/share/opencode/opencode.db)
// ---------------------------------------------------------------------------

function opencodeCapabilities() {
  return {
    model: { status: 'reported' },
    model_version: { status: 'unavailable', reason: 'not_exposed' },
    effective_effort: { status: 'unavailable', reason: 'not_exposed' },
    context_window: { status: 'unavailable', reason: 'not_exposed' },
    context_utilization: { status: 'unavailable', reason: 'not_exposed' },
    tokens: { status: 'local' },
    session_duration: { status: 'local' },
    estimated_cost: { status: 'local' },
    actual_cost: { status: 'unavailable', reason: 'not_exposed' },
    subscription_windows: { status: 'unavailable', reason: 'not_exposed' },
    credits: { status: 'unavailable', reason: 'not_exposed' },
    health: { status: 'local' },
  };
}

function opencodeDbPath(env, home) {
  if (env.OPENCODE_DB && path.isAbsolute(env.OPENCODE_DB)) return env.OPENCODE_DB;
  const dataHome = env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return path.join(dataHome, 'opencode', 'opencode.db');
}

function collectOpenCode({ env = process.env, now = Date.now(), home = homeDir(env), lookbackDays = DEFAULT_LOOKBACK_DAYS } = {}) {
  const dbPath = opencodeDbPath(env, home);
  if (!fs.existsSync(dbPath)) return { accounts: [], events: [] };
  let query;
  try { query = require('../../sqlite-readonly'); } catch { return { accounts: [], events: [] }; }
  let rows = [];
  try {
    const tables = new Set(query(dbPath, "SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name));
    let messageTable = null;
    if (tables.has('message_v2')) messageTable = 'message_v2';
    else if (tables.has('message')) messageTable = 'message';
    if (!messageTable) return { accounts: [], events: [] };
    const sessionTable = tables.has('session_v2') ? 'session_v2' : (tables.has('session') ? 'session' : null);
    const cutoff = now - lookbackDays * 24 * 3600 * 1000;
    const sessionJoin = sessionTable
      ? `LEFT JOIN ${sessionTable} s ON s.id = m.session_id`
      : '';
    const dirCol = sessionTable ? 's.directory' : 'NULL';
    const idCol = sessionTable ? 's.id' : 'm.session_id';
    rows = query(dbPath, `SELECT m.id AS id, m.session_id AS session_id, m.time_created AS time_created,
        m.data AS data, ${dirCol} AS directory, ${idCol} AS sid
      FROM ${messageTable} m ${sessionJoin}
      WHERE m.time_created >= ${Math.floor(cutoff)}
        AND json_extract(m.data, '$.role') = 'assistant'
        AND json_extract(m.data, '$.tokens') IS NOT NULL
      ORDER BY m.time_created DESC LIMIT 2000`);
  } catch { return { accounts: [], events: [] }; }
  const identity = fingerprint('opencode', localUserIdentity('opencode'));
  const events = [];
  let latestContext = null;
  for (const row of rows) {
    let data;
    try { data = JSON.parse(row.data); } catch { continue; }
    if (!data || data.role !== 'assistant') continue;
    const tokensRaw = data.tokens && typeof data.tokens === 'object' ? data.tokens : null;
    if (!tokensRaw) continue;
    const cache = tokensRaw.cache && typeof tokensRaw.cache === 'object' ? tokensRaw.cache : {};
    const tokens = {
      input: int(tokensRaw.input),
      output: int(tokensRaw.output),
      cachedRead: int(cache.read),
      cacheWrite: int(cache.write),
      reasoning: int(tokensRaw.reasoning),
    };
    if ([tokens.input, tokens.output, tokens.cachedRead, tokens.cacheWrite, tokens.reasoning].every((v) => v == null)) continue;
    const time = data.time && typeof data.time === 'object' ? data.time : {};
    const occurredMs = num(time.completed) || num(time.created) || num(row.time_created);
    if (!occurredMs) continue;
    const occurredAt = new Date(occurredMs).toISOString();
    const model = safeLabel(data.modelID || data.modelId || data.model || null, null, 120);
    const project = projectInfo((data.path && data.path.cwd) || row.directory);
    const durationMs = num(time.completed) && num(time.created)
      ? Math.max(0, num(time.completed) - num(time.created)) : null;
    const rawCost = num(data.cost);
    const estimated = estimateCost(model, tokens);
    const cost = rawCost != null && rawCost > 0
      ? { amountUsd: Math.round(rawCost * 1e6) / 1e6, kind: 'provider_reported', source: 'opencode' }
      : estimated;
    events.push({
      provider: 'opencode',
      accountFingerprint: identity,
      source: 'local_history',
      externalEventId: `opencode:msg:${safeLabel(row.id, row.id, 160)}`,
      occurredAt,
      agentName: null,
      projectKey: project.projectKey,
      projectLabel: project.projectLabel,
      sessionId: safeLabel(row.session_id, null, 160),
      model,
      modelReported: !!model,
      reasoningEffort: null,
      tokens,
      context: latestContext,
      durationMs,
      cost,
    });
  }
  events.sort((a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt)));
  const latest = events.length ? events[events.length - 1] : null;
  const liveSession = latest ? {
    sessionId: latest.sessionId,
    agentName: null,
    modelId: latest.model,
    modelReported: !!latest.model,
    context: null,
    observedAt: latest.occurredAt,
  } : null;
  const accounts = [{
    provider: 'opencode',
    accountFingerprint: identity,
    label: 'OpenCode',
    authKind: 'unknown',
    staleAfterSeconds: 900,
    snapshot: {
      observedAt: now,
      health: { status: 'connected' },
      windows: [],
      capabilities: opencodeCapabilities(),
      liveSession,
    },
    sync: {
      collector: 'opencode',
      lastAttemptAt: now,
      lastSuccessAt: now,
      eventsInWindow: events.length,
    },
  }];
  return { accounts, events };
}

function collectLocalUsage(opts = {}) {
  const env = opts.env || process.env;
  const now = opts.now || Date.now();
  const home = opts.home || homeDir(env);
  const out = { accounts: [], events: [] };
  for (const fn of [collectClaude, collectCodex, collectOpenCode]) {
    try {
      const r = fn({ ...opts, env, now, home });
      if (r && Array.isArray(r.accounts)) out.accounts.push(...r.accounts);
      if (r && Array.isArray(r.events)) out.events.push(...r.events);
    } catch {}
  }
  return out;
}

module.exports = {
  collectLocalUsage,
  collectClaude,
  collectCodex,
  collectOpenCode,
  estimateCost,
  projectInfo,
  PRICING,
};
