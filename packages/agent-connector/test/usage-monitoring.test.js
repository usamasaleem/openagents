'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { collectLocalUsage, collectClaude, collectCodex, estimateCost } = require('../src/muzmesh/usage/collectors');
const live = require('../src/muzmesh/usage/live');
const { buildUsageBatches, syncUsageForNode } = require('../src/muzmesh/usage/sync');
const { WorkspaceClient } = require('../src/workspace-client');

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'openagents-usage-test-'));
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

test('Claude collector parses transcripts, dedupes streamed message ids, and never leaks auth identity', () => {
  const home = tempHome();
  const env = { HOME: home, USERPROFILE: home, OPENAGENTS_USAGE_LIVE_DIR: path.join(home, 'live') };
  writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify({
    claudeAiOauth: { accessToken: 'sk-ant-secret-oauth', refreshToken: 'refresh-secret', expiresAt: Date.now() + 3600_000, subscriptionType: 'max' },
  }));
  writeFile(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'mia@example.com', accountUuid: 'uuid-1' } }));
  const transcript = [
    { type: 'assistant', timestamp: '2026-12-16T10:00:00.000Z', sessionId: 'sess-a', cwd: '/work/repo', message: {
      id: 'msg_1', model: 'claude-sonnet-4-5', usage: { input_tokens: 1000, output_tokens: 50, cache_read_input_tokens: 200, cache_creation_input_tokens: 20 },
    } },
    { type: 'assistant', timestamp: '2026-12-16T10:00:01.000Z', sessionId: 'sess-a', cwd: '/work/repo', message: {
      id: 'msg_1', model: 'claude-sonnet-4-5', usage: { input_tokens: 1000, output_tokens: 120, cache_read_input_tokens: 200, cache_creation_input_tokens: 20 },
    } },
    { type: 'assistant', timestamp: '2026-12-16T10:05:00.000Z', sessionId: 'sess-a', cwd: '/work/repo', message: {
      id: 'msg_2', model: 'claude-sonnet-4-5', usage: { input_tokens: 500, output_tokens: 80, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    } },
    { type: 'user', timestamp: '2026-12-16T10:05:01.000Z', message: { role: 'user', content: 'secret prompt text' } },
  ].map((e) => JSON.stringify(e)).join('\n');
  writeFile(path.join(home, '.claude', 'projects', '-work-repo', 'sess-a.jsonl'), transcript);

  const result = collectClaude({ env, home, now: new Date('2026-12-17T00:00:00Z').getTime() });
  assert.equal(result.accounts.length, 1);
  const acct = result.accounts[0];
  assert.equal(acct.provider, 'claude_code');
  assert.equal(acct.authKind, 'subscription_cli');
  assert.equal(acct.label, 'Claude max');
  assert.equal(acct.snapshot.planType, 'max');
  assert.equal(result.events.length, 2);
  assert.equal(result.events[0].externalEventId, 'claude:msg:msg_1');
  assert.equal(result.events[0].tokens.output, 120);
  assert.equal(result.events[0].tokens.input, 1000);
  assert.equal(result.events[0].tokens.cachedRead, 200);
  assert.equal(result.events[0].projectKey, 'path:/work/repo');
  assert.equal(result.events[0].projectLabel, 'repo');
  assert.equal(result.events[0].cost.kind, 'estimated');
  assert.equal(result.events[0].context, null);
  assert.equal(result.events[0].reasoningEffort, null);
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes('sk-ant-secret-oauth'));
  assert.ok(!serialized.includes('refresh-secret'));
  assert.ok(!serialized.includes('uuid-1'));
  // The sign-in email travels only as meta.accountEmail, for display.
  assert.equal(acct.meta.accountEmail, 'mia@example.com');
  assert.equal(serialized.split('mia@example.com').length - 1, 1);
  assert.ok(!serialized.includes('secret prompt text'));
  // Expired OAuth surfaces as auth_expired, never as fabricated quota.
  writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify({
    claudeAiOauth: { accessToken: 'x', expiresAt: Date.now() - 120_000 },
  }));
  const expired = collectClaude({ env, home, now: Date.now() });
  assert.equal(expired.accounts[0].snapshot.health.status, 'auth_expired');
  assert.equal(expired.accounts[0].snapshot.windows.length, 0);
});

test('Claude live rate_limit_event and result feed snapshot windows and activity events', () => {
  const home = tempHome();
  const env = { HOME: home, USERPROFILE: home, OPENAGENTS_USAGE_LIVE_DIR: path.join(home, 'live') };
  writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify({
    claudeAiOauth: { accessToken: 'tok', expiresAt: Date.now() + 3600_000, subscriptionType: 'pro' },
  }));
  live.claudeRateLimitEvent({ type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'five_hour', usedPercent: 0.42, resetsAt: Math.floor(Date.now() / 1000) + 3600, status: 'allowed' } }, { env });
  live.claudeResultEvent({
    type: 'result', session_id: 'sess-1', total_cost_usd: 0.0123, duration_ms: 4200,
    usage: { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 800, cache_creation_input_tokens: 50 },
  }, { env, agentName: 'agent-alpha', model: 'claude-sonnet-4-5' });
  const result = collectClaude({ env, home, now: Date.now(), live });
  const snap = result.accounts[0].snapshot;
  // 0.42 could be a fraction OR a percent; when status is "allowed" we do not guess.
  // Explicit percent-style values are preserved.
  live.claudeRateLimitEvent({ type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'five_hour', usedPercent: 42, resetsAt: Math.floor(Date.now() / 1000) + 3600, status: 'allowed' } }, { env });
  const again = collectClaude({ env, home, now: Date.now(), live });
  const win = again.accounts[0].snapshot.windows.find((w) => w.key === 'five_hour');
  assert.equal(win.usedPercent, 42);
  assert.equal(win.windowMinutes, 300);
  assert.ok(win.resetsAt > 0);
  const spool = live.readEvents({ env });
  assert.equal(spool.length, 1);
  assert.equal(spool[0].provider, 'claude_code');
  assert.equal(spool[0].cost.kind, 'provider_reported');
  assert.equal(spool[0].tokens.input, 1200);
  assert.equal(snap.liveSession.sessionId, 'sess-1');
});

test('Codex collector reads sessions, cumulative token deltas, rate limits and credits', () => {
  const home = tempHome();
  const env = { HOME: home, USERPROFILE: home };
  const authJson = JSON.stringify({ tokens: { account_id: 'acct-secret-id', access_token: 'access-token-value-xyz' }, OPENAI_API_KEY: null });
  writeFile(path.join(home, '.codex', 'auth.json'), authJson);
  const lines = [
    { type: 'session_meta', timestamp: '2026-12-16T09:00:00.000Z', payload: { id: 'codex-sess-1', cwd: '/work/proj', cli_version: '1.2.3' } },
    { type: 'turn_context', timestamp: '2026-12-16T09:00:01.000Z', payload: { model: 'gpt-5-codex', effort: 'high', cwd: '/work/proj' } },
    { type: 'event_msg', timestamp: '2026-12-16T09:01:00.000Z', payload: {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: 2000, cached_input_tokens: 500, output_tokens: 300, reasoning_output_tokens: 100, total_tokens: 2300 },
        last_token_usage: { input_tokens: 2000, cached_input_tokens: 500, output_tokens: 300, reasoning_output_tokens: 100, total_tokens: 2300 },
        model_context_window: 200000,
      },
      rate_limits: {
        primary: { used_percent: 31.5, window_minutes: 300, resets_at: Math.floor(Date.now() / 1000) + 3600 },
        secondary: { used_percent: 12, window_minutes: 10080, resets_at: Math.floor(Date.now() / 1000) + 86400 },
        credits: { has_credits: true, unlimited: false, balance: '8.25' },
        plan_type: 'plus',
      },
    } },
    { type: 'event_msg', timestamp: '2026-12-16T09:02:00.000Z', payload: {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: 3500, cached_input_tokens: 900, output_tokens: 500, reasoning_output_tokens: 120, total_tokens: 4000 },
        last_token_usage: { input_tokens: 1500, cached_input_tokens: 400, output_tokens: 200, reasoning_output_tokens: 20, total_tokens: 1700 },
        model_context_window: 200000,
      },
      rate_limits: {
        primary: { used_percent: 33, window_minutes: 300, resets_at: Math.floor(Date.now() / 1000) + 3600 },
        secondary: { used_percent: 12, window_minutes: 10080, resets_at: Math.floor(Date.now() / 1000) + 86400 },
        credits: { has_credits: true, unlimited: false, balance: '8.25' },
        plan_type: 'plus',
      },
    } },
  ].map((e) => JSON.stringify(e)).join('\n');
  writeFile(path.join(home, '.codex', 'sessions', '2026', '12', '16', 'rollout-1.jsonl'), lines);

  const result = collectCodex({ env, home, now: new Date('2026-12-17T00:00:00Z').getTime() });
  const acct = result.accounts[0];
  assert.equal(acct.provider, 'codex');
  assert.equal(acct.authKind, 'subscription_cli');
  assert.equal(acct.snapshot.planType, 'plus');
  const wins = HttpMap(acct.snapshot.windows);
  assert.equal(wins.five_hour.usedPercent, 33);
  assert.equal(wins.seven_day.usedPercent, 12);
  assert.equal(acct.snapshot.credits.balance, 8.25);
  assert.equal(acct.snapshot.credits.hasCredits, true);
  assert.equal(acct.snapshot.liveSession.modelId, 'gpt-5-codex');
  assert.equal(acct.snapshot.liveSession.reasoningEffort.effective, 'high');
  assert.equal(acct.snapshot.liveSession.context.windowSize, 200000);
  assert.equal(acct.snapshot.liveSession.context.usedTokens, 1700);
  assert.equal(result.events.length, 2);
  assert.equal(result.events[0].tokens.input, 1500); // 2000 - 500 cached
  assert.equal(result.events[0].tokens.output, 300);
  assert.equal(result.events[1].tokens.input, 1100); // delta 1500 - delta cached 400
  assert.equal(result.events[1].tokens.cachedRead, 400);
  assert.equal(result.events[1].projectKey, 'path:/work/proj');
  assert.ok(result.events.every((e) => e.model === 'gpt-5-codex' && e.modelReported));
  assert.ok(!JSON.stringify(result).includes('acct-secret-id'));
  assert.ok(!JSON.stringify(result).includes('access-token-value-xyz'));
});

function HttpMap(list) {
  const out = {};
  for (const item of list) out[item.key] = item;
  return out;
}

test('Codex live turn.completed writes a provider_stream spool event', () => {
  const home = tempHome();
  const env = { OPENAGENTS_USAGE_LIVE_DIR: path.join(home, 'live') };
  live.codexTurnCompleted({ env, agentName: 'agent-beta', model: 'gpt-5-codex', threadId: 'thread-1', usage: { input_tokens: 1000, cached_input_tokens: 200, output_tokens: 150, reasoning_output_tokens: 50 }, reasoningEffort: 'high' });
  const events = live.readEvents({ env });
  assert.equal(events.length, 1);
  assert.equal(events[0].provider, 'codex');
  assert.equal(events[0].source, 'provider_stream');
  assert.equal(events[0].tokens.input, 800);
  assert.equal(events[0].tokens.cachedRead, 200);
  assert.equal(events[0].reasoningEffort.effective, 'high');
  live.pruneEvents(new Set([`codex:${events[0].externalEventId}`]), { env });
  assert.equal(live.readEvents({ env }).length, 0);
});

test('collectLocalUsage tolerates missing homes and never throws', () => {
  const home = tempHome();
  const out = collectLocalUsage({ env: { HOME: home, USERPROFILE: home }, home, now: Date.now(), live });
  assert.deepEqual(out, { accounts: [], events: [] });
  assert.equal(estimateCost('unknown-model', { input: 100, output: 10 }), null);
  assert.equal(estimateCost('claude-sonnet-4-5', { input: 1000000, output: 0 }).amountUsd, 3);
});

test('sync batches snapshots + spool events, prunes uploaded live events, sends node token', async () => {
  const home = tempHome();
  const env = { HOME: home, USERPROFILE: home, OPENAGENTS_USAGE_LIVE_DIR: path.join(home, 'live') };
  writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify({
    claudeAiOauth: { accessToken: 'tok', expiresAt: Date.now() + 3600_000, subscriptionType: 'pro' },
  }));
  live.claudeResultEvent({ type: 'result', session_id: 's1', usage: { input_tokens: 10, output_tokens: 5 } }, { env, agentName: 'alpha', model: 'claude-sonnet-4-5' });
  const { payload } = buildUsageBatches({ env, now: Date.now() });
  assert.equal(payload.accounts.length, 1);
  assert.equal(payload.events.length, 1);
  assert.equal(payload.events[0].source, 'provider_stream');
  assert.equal(payload.events[0].accountFingerprint, payload.accounts[0].accountFingerprint);

  let sent = null;
  const client = {
    async ingestUsage(nodeId, token, body) {
      sent = { nodeId, token, body };
      return { accounts: 1, eventsCreated: 1, eventsDuplicate: 0, alertsEvaluated: 0 };
    },
  };
  const res = await syncUsageForNode({ client, pairing: { node_id: 'node-1', token: 'node-token-1' }, env, now: Date.now() });
  assert.equal(res.ok, true);
  assert.equal(sent.nodeId, 'node-1');
  assert.equal(sent.token, 'node-token-1');
  assert.equal(sent.body.deviceId, 'node-1');
  assert.equal(sent.body.events.length, 1);
  assert.equal(live.readEvents({ env }).length, 0, 'uploaded live events are pruned from the spool');
});

test('WorkspaceClient.ingestUsage posts to /v1/usage/ingest with X-Workspace-Token', async () => {
  const client = new WorkspaceClient('https://example.invalid');
  let captured = null;
  client._post = async (url, body, headers) => {
    captured = { url, body, headers };
    return { data: { accounts: 1 } };
  };
  const out = await client.ingestUsage('node-9', 'tok-9', { accounts: [], events: [] });
  assert.equal(captured.url, '/v1/usage/ingest');
  assert.equal(captured.headers['X-Workspace-Token'], 'tok-9');
  assert.equal(captured.body.nodeId, 'node-9');
  assert.equal(out.accounts, 1);
});

test('account fingerprints are one-way, stable and scoped to the provider', () => {
  const { fingerprint, keyFingerprint } = require('../src/muzmesh/usage/fingerprint');
  const a = fingerprint('claude', 'user@example.test');
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.equal(a, fingerprint('claude', '  user@example.test '));
  assert.notEqual(a, fingerprint('codex', 'user@example.test'));
  assert.ok(!a.includes('example'));
  assert.equal(keyFingerprint('claude', ''), null);
  const k = keyFingerprint('claude', 'sk-test-not-a-real-key');
  assert.match(k, /^[0-9a-f]{32}$/);
  assert.notEqual(k, fingerprint('claude', 'sk-test-not-a-real-key'));
});

test('codex 5h and weekly readings: the newest reading of a window wins, whatever file order', () => {
  const home = tempHome();
  const auth = JSON.stringify({ OPENAI_API_KEY: null, tokens: { id_token: 'x.y.z', access_token: 'a' } });
  writeFile(path.join(home, '.codex', 'auth.json'), auth);
  const rec = (ts, five, week, resetsFive) => JSON.stringify({
    type: 'event_msg', timestamp: ts,
    payload: { type: 'token_count', rate_limits: {
      primary: { used_percent: five, window_minutes: 300, resets_at: resetsFive },
      secondary: { used_percent: week, window_minutes: 10080, resets_at: 1798140097 },
    } },
  });
  const session = (lines) => lines.join('\n') + '\n';
  // The newer session sorts first, the older one last: file order must not decide.
  writeFile(path.join(home, '.codex', 'sessions', '2026', '12', '17', 'rollout-b-new.jsonl'),
    session([rec('2026-12-17T20:55:21.000Z', 100, 16, 1797553297)]));
  writeFile(path.join(home, '.codex', 'sessions', '2026', '12', '17', 'rollout-z-old.jsonl'),
    session([rec('2026-12-17T20:30:00.000Z', 3, 1, 1797553298)]));
  const acct = collectCodex({ env: { HOME: home }, now: Date.parse('2026-12-17T21:00:00Z'), home }).accounts[0];
  const five = acct.snapshot.windows.find((w) => w.key === 'five_hour');
  const week = acct.snapshot.windows.find((w) => w.key === 'seven_day');
  assert.equal(five.usedPercent, 100);
  assert.equal(week.usedPercent, 16);
});

test('claude oauth usage: parses the provider answer, sends the token only to Anthropic, uploads no token', async () => {
  const cu = require('../src/muzmesh/usage/claude-oauth-usage');
  cu.resetCacheForTests();
  const home = tempHome();
  const env = { HOME: home };
  writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'tok-secret-123', accountUuid: 'u1', expiresAt: Date.now() + 3600_000 } }));
  writeFile(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'u1', emailAddress: 'a@example.test' } }));
  let seen = null;
  const fetchFn = async (url, init) => { seen = { url, auth: init.headers.Authorization }; return { ok: true, json: async () => ({
    five_hour: { utilization: 66, utilization_precise: 65.2, resets_at: '2026-12-17T21:20:00+00:00' },
    seven_day: { utilization: 35, utilization_precise: 34.2, resets_at: '2026-12-23T07:00:00+00:00' } }) }; };
  const w = await cu.fetchClaudeWindows({ env, now: Date.now(), platform: 'linux', fetchFn, force: true });
  assert.equal(seen.url, 'https://api.anthropic.com/api/oauth/usage');
  assert.equal(seen.auth, 'Bearer tok-secret-123');
  assert.deepEqual(w.map((x) => [x.key, x.usedPercent, x.windowMinutes]), [['five_hour', 65.2, 300], ['seven_day', 34.2, 10080]]);
  assert.ok(!JSON.stringify(w).includes('tok-secret'));
  // The collector uses these instead of any statusLine numbers.
  writeFile(path.join(home, '.claude', 'projects', 'p', 's.jsonl'), '');
  const acct = collectClaude({ env, now: Date.now(), home, claudeWindows: w }).accounts[0];
  assert.equal(acct.snapshot.windows.find((x) => x.key === 'five_hour').usedPercent, 65.2);
  assert.ok(!JSON.stringify(acct).includes('tok-secret'));
});

test('claude oauth usage: other account, expired token, opt-out and failure all yield nothing and back off', async () => {
  const cu = require('../src/muzmesh/usage/claude-oauth-usage');
  const home = tempHome();
  const base = { env: { HOME: home }, platform: 'linux', force: true, fetchFn: async () => { throw new Error('must not be called'); } };
  writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 't', accountUuid: 'u1', expiresAt: Date.now() + 3600_000 } }));
  writeFile(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'DIFFERENT' } }));
  cu.resetCacheForTests();
  assert.deepEqual(await cu.fetchClaudeWindows(base), []);
  writeFile(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'u1' } }));
  writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 't', accountUuid: 'u1', expiresAt: Date.now() - 1000 } }));
  assert.deepEqual(await cu.fetchClaudeWindows(base), []);
  writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 't', accountUuid: 'u1', expiresAt: Date.now() + 3600_000 } }));
  assert.deepEqual(await cu.fetchClaudeWindows({ ...base, env: { HOME: home, MUZMESH_CLAUDE_USAGE_API: '0' } }), []);
  let calls = 0;
  const failing = async () => { calls += 1; return { ok: false, status: 429 }; };
  cu.resetCacheForTests();
  const now = Date.now();
  assert.deepEqual(await cu.fetchClaudeWindows({ ...base, force: false, fetchFn: failing, now }), []);
  assert.deepEqual(await cu.fetchClaudeWindows({ ...base, force: false, fetchFn: failing, now: now + 1000 }), []);
  assert.equal(calls, 1, 'backs off after a failure');
  cu.resetCacheForTests();
});

test('claude oauth usage: extra logins listed in the config file become their own accounts, token never included', async () => {
  const cu = require('../src/muzmesh/usage/claude-oauth-usage');
  cu.resetCacheForTests();
  const home = tempHome();
  const extra = path.join(home, 'extra-login');
  writeFile(path.join(extra, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'tok-extra-999', accountUuid: 'u-extra', subscriptionType: 'pro', expiresAt: Date.now() + 3600_000 } }));
  writeFile(path.join(extra, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'u-extra', emailAddress: 'Extra@Example.test' } }));
  writeFile(path.join(home, '.openagents', 'usage-extra-claude.json'), JSON.stringify({ configDirs: [extra, 'relative/ignored'] }));
  const auths = [];
  const fetchFn = async (url, init) => { auths.push(init.headers.Authorization); return { ok: true, json: async () => ({
    five_hour: { utilization: 51, resets_at: '2026-12-18T00:30:00+00:00' },
    seven_day: { utilization: 16, resets_at: '2026-12-24T16:00:00+00:00' } }) }; };
  const accounts = await cu.fetchExtraClaudeAccounts({ env: { HOME: home }, now: Date.now(), platform: 'linux', fetchFn, force: true });
  assert.equal(accounts.length, 1);
  assert.deepEqual(auths, ['Bearer tok-extra-999']);
  assert.equal(accounts[0].provider, 'claude_code');
  assert.equal(accounts[0].meta.accountEmail, 'extra@example.test');
  assert.deepEqual(accounts[0].snapshot.windows.map((w) => [w.key, w.usedPercent]), [['five_hour', 51], ['seven_day', 16]]);
  assert.ok(!JSON.stringify(accounts).includes('tok-extra'));
  // Two logins never share a fingerprint, and the default login's is unaffected.
  const { fingerprint } = require('../src/muzmesh/usage/fingerprint');
  assert.equal(accounts[0].accountFingerprint, fingerprint('claude_code', 'u-extra'));
  cu.resetCacheForTests();
});
