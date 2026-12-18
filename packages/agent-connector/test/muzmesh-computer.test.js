'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { computerNote } = require('../src/muzmesh/computer');
const { buildClaudeSystemPrompt } = require('../src/adapters/workspace-prompt');

test('only the owning agent in that workspace is told about its computer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-computers-'));
  const before = process.env.MUZMESH_COMPUTERS_DIR;
  process.env.MUZMESH_COMPUTERS_DIR = dir;
  try {
    const name = 'mm-computer-abc-claude-2';
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ workspace_id: 'ws-1', agent: 'claude-2', name }));
    fs.writeFileSync(path.join(dir, 'mm-computer-broken.json'), '{');
    assert.match(computerNote('claude-2', 'ws-1'), new RegExp(`mm-computer ${name} screenshot`));
    assert.strictEqual(computerNote('claude-2', 'ws-2'), '');
    assert.strictEqual(computerNote('codex-2', 'ws-1'), '');
    const prompt = buildClaudeSystemPrompt({ agentName: 'claude-2', workspaceId: 'ws-1', channelName: 'general' });
    assert.ok(prompt.includes('## Your computer'));
  } finally {
    if (before === undefined) delete process.env.MUZMESH_COMPUTERS_DIR;
    else process.env.MUZMESH_COMPUTERS_DIR = before;
  }
});

test('browser agents are told to work out site addresses themselves', () => {
  const prompt = buildClaudeSystemPrompt({ agentName: 'a', workspaceId: 'w', channelName: 'c', browserEnabled: true });
  assert.match(prompt, /Finding the site/);
  assert.match(prompt, /land-book\.com/);
  assert.doesNotMatch(buildClaudeSystemPrompt({ agentName: 'a', workspaceId: 'w', channelName: 'c' }), /Finding the site/);
});

test('browser tool results carry the server notes', () => {
  const src = require('fs').readFileSync(require.resolve('../src/mcp-server.js'), 'utf8');
  assert.strictEqual(src.split('warningsNote(result)').length - 1, 3);
});

test('muzmesh work rules are part of every agent prompt', () => {
  const { buildWorkspaceIdentity } = require('../src/adapters/workspace-prompt');
  assert.match(buildWorkspaceIdentity('claude-2', 'ws1', 'general'), /Working rules/);
});
