#!/usr/bin/env node
'use strict';

/**
 * A stand-in for `claude -p --input-format stream-json --output-format
 * stream-json`, speaking the parts of its control protocol the runtime
 * command provider uses — with the shapes Claude Code 2.1.346 answered in
 * the audit. Arguments: `--resume <id>` sets the session id it reports.
 */

const readline = require('readline');

const argv = process.argv.slice(2);
const resumeAt = argv.indexOf('--resume');
let sessionId = resumeAt >= 0 ? argv[resumeAt + 1] : 'sess-new';
let model = (argv.indexOf('--model') >= 0 && argv[argv.indexOf('--model') + 1]) || 'claude-opus-5-5';
let effort = null;
let initSent = false;

const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
const ok = (id, response) => out({ type: 'control_response', response: { subtype: 'success', request_id: id, response } });
const fail = (id, error) => out({ type: 'control_response', response: { subtype: 'error', request_id: id, error } });

const MODELS = [
  { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default', supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: 'Haiku 5.5', supportsEffort: false },
];

function init() {
  if (initSent) return;
  initSent = true;
  out({ type: 'system', subtype: 'init', session_id: sessionId, model, terminal_slash_commands: ['vim', 'theme'] });
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.type === 'control_request') {
    const { request_id: id, request } = msg;
    switch (request.subtype) {
      case 'initialize':
        return ok(id, {
          commands: [
            { name: 'review', description: 'Review a pull request', argumentHint: '[pr]' },
            { name: 'compact', description: 'Compact', argumentHint: '' },
            { name: 'my-skill', description: 'A custom skill', argumentHint: '' },
          ],
          models: MODELS,
          account: { email: 'person@example.com', organization: 'Org', subscriptionType: 'max', apiProvider: 'firstParty' },
          claude_code_version: '9.9.9',
          current_permission_mode: 'bypassPermissions',
        });
      case 'get_context_usage':
        return ok(id, { totalTokens: 50000, maxTokens: 200000, percentage: 25, model, autoCompactThreshold: 180000, isAutoCompactEnabled: true, categories: [{ name: 'Messages', tokens: 40000 }] });
      case 'get_usage':
        return ok(id, {
          session: { total_cost_usd: 0.1234, total_api_duration_ms: 900, total_lines_added: 3, total_lines_removed: 1, model_usage: {} },
          subscription_type: 'max',
          rate_limits_available: true,
          rate_limits: { five_hour: { utilization: 45, utilization_precise: 44.3, resets_at: '2026-12-17T16:20:00+00:00' }, seven_day: { utilization: 22, resets_at: '2026-12-23T07:00:00+00:00' }, seven_day_opus: null },
        });
      case 'get_settings':
        return ok(id, { applied: { model, effort }, effective: { env: { SECRET: 'x' } } });
      case 'set_model':
        model = request.model;
        return ok(id, { model });
      case 'apply_flag_settings':
        effort = request.settings ? request.settings.effortLevel : effort;
        return ok(id, {});
      case 'mcp_status':
        return ok(id, { mcpServers: [{ name: 'openagents-workspace', status: 'connected' }] });
      default:
        return fail(id, `Unsupported control request subtype: ${request.subtype}`);
    }
  }
  if (msg.type === 'user') {
    const text = msg.message.content[0].text;
    init();
    if (text === '/clear') {
      out({ type: 'conversation_reset', new_conversation_id: 'conv-x', trigger: 'clear' });
      sessionId = 'sess-cleared';
      out({ type: 'system', subtype: 'init', session_id: sessionId });
      out({ type: 'result', subtype: 'success', is_error: false, session_id: sessionId });
      return;
    }
    if (text.startsWith('/compact')) {
      out({ type: 'system', subtype: 'status', status: 'compacting', session_id: sessionId });
      out({ type: 'system', subtype: 'status', status: null, compact_result: 'success', session_id: sessionId });
      out({ type: 'result', subtype: 'success', is_error: false, session_id: sessionId });
      return;
    }
    out({ type: 'assistant', session_id: sessionId, message: { content: [{ type: 'text', text: `echo ${text}` }] } });
    out({ type: 'result', subtype: 'success', is_error: false, result: `echo ${text}`, session_id: sessionId });
  }
});
