'use strict';

/**
 * Builds and uploads a connector usage payload. Runs entirely from local files
 * and the live spool the adapters write; never calls a provider API and never
 * includes credentials. The server dedupes events idempotently.
 */

const live = require('./live');
const { collectLocalUsage } = require('./collectors');

const MAX_EVENTS_PER_POST = 500;

function eventKey(e) {
  return `${e.provider}:${e.externalEventId}`;
}

function buildUsageBatches({ env = process.env, now = Date.now(), liveDir = null, agentNames = [], maxEvents = MAX_EVENTS_PER_POST, claudeWindows = null, extraAccounts = [] } = {}) {
  const opts = { env, now, live, claudeWindows };
  if (liveDir) opts.env = { ...env, OPENAGENTS_USAGE_LIVE_DIR: liveDir };
  const local = collectLocalUsage(opts);
  const accounts = local.accounts.map((a) => ({ ...a }));
  for (const extra of extraAccounts || []) {
    if (!accounts.some((a) => a.provider === extra.provider && a.accountFingerprint === extra.accountFingerprint)) accounts.push({ ...extra });
  }
  const fpByProvider = new Map();
  for (const acct of accounts) {
    if (!fpByProvider.has(acct.provider)) fpByProvider.set(acct.provider, acct.accountFingerprint);
  }
  const liveEvents = live.readEvents({ env: opts.env }).map((e) => {
    const provider = e.provider;
    return {
      ...e,
      accountFingerprint: e.accountFingerprint || fpByProvider.get(provider) || null,
    };
  });
  const seen = new Set();
  const events = [];
  for (const e of [...local.events, ...liveEvents]) {
    if (!e || !e.externalEventId) continue;
    const key = eventKey(e);
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(e);
  }
  // Keep the newest events if the spool is huge; live spool lines are also
  // capped at upload, so drop the oldest until it fits one batch.
  if (events.length > maxEvents) {
    events.sort((a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt)));
    events.splice(0, events.length - maxEvents);
  }
  const payload = {
    deviceId: null,
    accounts,
    events,
    sync: [],
    sentAt: new Date(now).toISOString(),
    agentNames: agentNames.map((n) => String(n).slice(0, 120)).slice(0, 50),
  };
  return { payload, liveEventKeys: liveEvents.filter((e) => events.includes(e)).map(eventKey) };
}

/**
 * One sync pass for a paired workspace node.
 * `client` is a WorkspaceClient, `pairing` is { node_id, token, workspace_id }.
 * Returns { ok, accounts, eventsCreated, eventsDuplicate } and never throws on
 * upload failure (callers log it and retry next tick).
 */
async function syncUsageForNode({ client, pairing, env = process.env, now = Date.now(), log = null } = {}) {
  if (!client || !pairing || !pairing.node_id || !pairing.token) return { ok: false, skipped: true };
  let claudeWindows = null;
  try { claudeWindows = await require('./claude-oauth-usage').fetchClaudeWindows({ env, now }); } catch { claudeWindows = null; }
  let extraAccounts = [];
  try { extraAccounts = await require('./claude-oauth-usage').fetchExtraClaudeAccounts({ env, now }); } catch { extraAccounts = []; }
  const { payload, liveEventKeys } = buildUsageBatches({ env, now, claudeWindows, extraAccounts });
  if (!payload.accounts.length && !payload.events.length) return { ok: true, empty: true, accounts: 0, eventsCreated: 0 };
  payload.deviceId = String(pairing.node_id).slice(0, 80);
  const resp = await client.ingestUsage(pairing.node_id, pairing.token, payload);
  if (liveEventKeys.length) live.pruneEvents(new Set(liveEventKeys), { env });
  return {
    ok: true,
    accounts: resp.accounts || 0,
    eventsCreated: resp.eventsCreated || 0,
    eventsDuplicate: resp.eventsDuplicate || 0,
    alertsEvaluated: resp.alertsEvaluated || 0,
  };
}

module.exports = { buildUsageBatches, syncUsageForNode, MAX_EVENTS_PER_POST };
