'use strict';

/**
 * Live usage spool shared between in-process adapters (Claude Code / Codex
 * stream observations) and the daemon's usage collector. Everything here is
 * normalized numeric data plus sanitized model/session ids — never prompts,
 * credentials or tool output.
 *
 * Files under ~/.openagents/usage-live (override OPENAGENTS_USAGE_LIVE_DIR):
 *   events.jsonl        additive provider_stream events awaiting upload
 *   claude-state.json   latest rate-limit windows / model / context observed
 *   codex-state.json    latest live turn summary
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { safeLabel, toIso } = require('./fingerprint');

const MAX_EVENT_LINES = 1000;

function liveDir(env = process.env) {
  return env.OPENAGENTS_USAGE_LIVE_DIR || path.join(os.homedir(), '.openagents', 'usage-live');
}

function ensureDir(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); return true; } catch { return false; }
}

function num(value) {
  if (value == null || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function usd(value) {
  if (value == null || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e6) / 1e6 : null;
}

function nonNegFloat(value) {
  if (value == null || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function appendEvent(event, { env = process.env } = {}) {
  try {
    const dir = liveDir(env);
    if (!ensureDir(dir)) return;
    const file = path.join(dir, 'events.jsonl');
    // Keep the spool bounded: drop oldest lines if it grew past the cap.
    try {
      const stat = fs.statSync(file);
      if (stat.size > 2 * 1024 * 1024) {
        const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
        fs.writeFileSync(file, lines.slice(-MAX_EVENT_LINES).join('\n') + '\n', 'utf8');
      }
    } catch {}
    fs.appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8');
  } catch {}
}

function readEvents({ env = process.env, provider = null } = {}) {
  try {
    const file = path.join(liveDir(env), 'events.jsonl');
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    const out = [];
    for (const line of lines.slice(-MAX_EVENT_LINES)) {
      try {
        const e = JSON.parse(line);
        if (!e || typeof e !== 'object') continue;
        if (provider && e.provider !== provider) continue;
        out.push(e);
      } catch {}
    }
    return out;
  } catch { return []; }
}

/** Drop uploaded events (matched by provider + externalEventId), keeping any
 *  newer ones written while the upload was in flight. */
function pruneEvents(uploadedKeys, { env = process.env } = {}) {
  try {
    if (!uploadedKeys || !uploadedKeys.size) return;
    const file = path.join(liveDir(env), 'events.jsonl');
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    const keep = [];
    for (const line of lines) {
      try {
        const e = JSON.parse(line);
        const key = `${e.provider}:${e.externalEventId}`;
        if (uploadedKeys.has(key)) continue;
        keep.push(line);
      } catch { keep.push(line); }
    }
    fs.writeFileSync(file, keep.length ? `${keep.join('\n')}\n` : '', 'utf8');
  } catch {}
}

function readState(name, { env = process.env } = {}) {
  try {
    return JSON.parse(fs.readFileSync(path.join(liveDir(env), name), 'utf8')) || {};
  } catch { return {}; }
}

function writeState(name, value, { env = process.env } = {}) {
  try {
    const dir = liveDir(env);
    if (!ensureDir(dir)) return;
    const file = path.join(dir, name);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value), 'utf8');
    fs.renameSync(tmp, file);
  } catch {}
}

function normalizeRateLimitType(type) {
  const t = String(type || '').toLowerCase();
  if (t === 'five_hour' || t === '5h' || t === 'five_hour_overage') return 'five_hour';
  if (t === 'seven_day' || t === '7d' || t === 'seven_day_overage' || t === 'seven_day_opus' || t === 'seven_day_sonnet') return 'seven_day';
  if (t.includes('spend') || t.includes('overage')) return 'spend_limit';
  return null;
}

/** Convert a utilization that may be a fraction (0..1) or percentage into 0..100. */
function utilPercent(raw, status) {
  const n = nonNegFloat(raw);
  if (n == null) return null;
  if (n <= 1 && status !== 'allowed' && n > 0) return Math.round(n * 10000) / 100;
  if (n <= 1 && status === 'allowed' && n > 0) return null; // ambiguous: don't guess
  return Math.min(10000, Math.round(n * 100) / 100);
}

function claudeRateLimitEvent(event, { env = process.env } = {}) {
  try {
    if (!event || event.type !== 'rate_limit_event') return;
    const info = event.rate_limit_info || event.rateLimitInfo || {};
    const key = normalizeRateLimitType(info.rateLimitType || info.rate_limit_type || info.limitType);
    const status = String(info.status || '');
    const usedPercent = utilPercent(
      info.usedPercent ?? info.used_percentage ?? info.utilization,
      status,
    );
    const resetsAt = info.resetsAt ?? info.resets_at ?? null;
    const state = readState('claude-state.json', { env });
    state.rateLimits = state.rateLimits && typeof state.rateLimits === 'object' ? state.rateLimits : {};
    if (key) {
      state.rateLimits[key] = {
        usedPercent: usedPercent != null ? usedPercent : (state.rateLimits[key] && state.rateLimits[key].usedPercent) ?? null,
        resetsAt: resetsAt != null ? resetsAt : (state.rateLimits[key] && state.rateLimits[key].resetsAt) ?? null,
        status: status || null,
        observedAt: new Date().toISOString(),
      };
    }
    if (status === 'rejected') state.rateLimitReached = 'rate_limit_rejected';
    else if (status === 'allowed') state.rateLimitReached = null;
    if (info.isUsingOverage != null) state.usingOverage = !!info.isUsingOverage;
    writeState('claude-state.json', state, { env });
  } catch {}
}

function claudeAssistantEvent(event, { env = process.env, channel = null, agentName = null } = {}) {
  try {
    if (!event || event.type !== 'assistant') return;
    const model = typeof event.message?.model === 'string' ? event.message.model.trim() : '';
    if (!model) return;
    const state = readState('claude-state.json', { env });
    state.session = {
      ...(state.session && typeof state.session === 'object' ? state.session : {}),
      modelId: model.slice(0, 120),
      modelReported: true,
      channel: safeLabel(channel, null, 80),
      agentName: safeLabel(agentName, null, 120),
      observedAt: new Date().toISOString(),
    };
    writeState('claude-state.json', state, { env });
  } catch {}
}

function claudeResultEvent(event, { env = process.env, channel = null, agentName = null, model = null, sessionId = null, effort = null } = {}) {
  try {
    if (!event || event.type !== 'result') return;
    const usage = event.usage && typeof event.usage === 'object' ? event.usage : null;
    const input = num(usage?.input_tokens);
    const output = num(usage?.output_tokens);
    const cachedRead = num(usage?.cache_read_input_tokens);
    const cacheWrite = num(usage?.cache_creation_input_tokens);
    if ([input, output, cachedRead, cacheWrite].every((v) => v == null)) return;
    const resolvedModel = safeLabel(
      model || event.model || (event.modelUsage && Object.keys(event.modelUsage)[0]) || null,
      null,
      120,
    );
    const resultSession = safeLabel(sessionId || event.session_id || null, null, 160);
    const occurredAt = new Date().toISOString();
    const durationMs = num(event.duration_ms);
    const costUsd = usd(event.total_cost_usd);
    const eventId = `claude:stream:${crypto.randomUUID()}`;
    appendEvent({
      provider: 'claude_code',
      source: 'provider_stream',
      externalEventId: eventId,
      occurredAt,
      agentName: safeLabel(agentName, null, 120),
      sessionId: resultSession,
      model: resolvedModel,
      modelReported: !!resolvedModel,
      reasoningEffort: effort
        ? { configured: effort, effective: effort, source: 'local' }
        : null,
      tokens: { input, output, cachedRead, cacheWrite, reasoning: null },
      durationMs,
      cost: costUsd != null ? { amountUsd: costUsd, kind: 'provider_reported', source: 'claude_code_result' } : null,
      context: null,
    }, { env });
    const state = readState('claude-state.json', { env });
    state.session = {
      ...(state.session && typeof state.session === 'object' ? state.session : {}),
      ...(resolvedModel ? { modelId: resolvedModel, modelReported: true } : {}),
      sessionId: resultSession,
      agentName: safeLabel(agentName, state.session?.agentName || null, 120),
      channel: safeLabel(channel, state.session?.channel || null, 80),
      durationMs,
      cost: costUsd != null ? { amountUsd: costUsd, kind: 'provider_reported' } : (state.session?.cost || null),
      observedAt: occurredAt,
    };
    writeState('claude-state.json', state, { env });
  } catch {}
}

function codexTurnCompleted({ env = process.env, channel = null, agentName = null, model = null, threadId = null, usage = null, reasoningEffort = null } = {}) {
  try {
    if (!usage || typeof usage !== 'object') return;
    const rawInput = num(usage.input_tokens ?? usage.prompt_tokens);
    const cached = num(usage.cached_input_tokens ?? usage.cached_prompt_tokens ?? usage.input_tokens_details?.cached_tokens) ?? 0;
    const output = num(usage.output_tokens ?? usage.completion_tokens);
    const reasoning = num(usage.reasoning_output_tokens ?? usage.output_tokens_details?.reasoning_tokens ?? usage.reasoning_tokens);
    if ([rawInput, output, cached, reasoning].every((v) => v == null)) return;
    // OpenAI-style input_tokens includes cached input; keep components additive.
    const input = rawInput != null ? Math.max(0, rawInput - cached) : null;
    const occurredAt = new Date().toISOString();
    const resolvedModel = safeLabel(model, null, 120);
    appendEvent({
      provider: 'codex',
      source: 'provider_stream',
      externalEventId: `codex:stream:${crypto.randomUUID()}`,
      occurredAt,
      agentName: safeLabel(agentName, null, 120),
      sessionId: safeLabel(threadId || channel || null, null, 160),
      model: resolvedModel,
      modelReported: !!resolvedModel,
      reasoningEffort: reasoningEffort
        ? { configured: reasoningEffort, effective: reasoningEffort, source: 'local' }
        : null,
      tokens: { input, output, cachedRead: cached || null, cacheWrite: null, reasoning },
      durationMs: null,
      cost: null,
      context: null,
    }, { env });
    writeState('codex-state.json', {
      session: {
        modelId: resolvedModel,
        modelReported: !!resolvedModel,
        sessionId: safeLabel(threadId || channel || null, null, 160),
        agentName: safeLabel(agentName, null, 120),
        observedAt: occurredAt,
      },
    }, { env });
  } catch {}
}

module.exports = {
  liveDir,
  readEvents,
  pruneEvents,
  readState,
  writeState,
  appendEvent,
  claudeRateLimitEvent,
  claudeAssistantEvent,
  claudeResultEvent,
  codexTurnCompleted,
};
