'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('brainNote lists active goals and key facts, empty without a brain', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-'));
  process.env.MUZMESH_LESSONS_DIR = dir;
  delete require.cache[require.resolve('../src/muzmesh/brain')];
  const { brainNote } = require('../src/muzmesh/brain');
  assert.strictEqual(brainNote('a', 'ws-1'), '');
  fs.writeFileSync(path.join(dir, 'brain-ws-1.json'), JSON.stringify({
    profile: { markets: 'UAE, UK' },
    goals: [{ id: 'g1', title: '100 qualified leads', target: 100, progress: 31, unit: 'leads', status: 'active', department: 'sales' },
      { id: 'g2', title: 'Old goal', status: 'done' }],
  }));
  const note = brainNote('a', 'ws-1');
  assert.match(note, /100 qualified leads \(31\/100 leads\), sales, id g1/);
  assert.match(note, /Markets: UAE, UK/);
  assert.doesNotMatch(note, /Old goal/);
  assert.match(note, /workspace_recommend/);
  assert.strictEqual(brainNote('a', '../etc'), '');
});

test('workspace_recommend posts as the agent and only reports back', async () => {
  const company = require('../src/tools-v11/company');
  let sent;
  const server = { workspaceId: 'ws-1', token: 't', agentName: 'claude-4',
    ws: { _wsHeaders: () => ({}), _post: async (url, body) => { sent = { url, body }; return { data: { recommendation: { id: 'r1', supported: false } } }; } } };
  const routines = [{ name: 'Lead review', agent: 'worker', message: 'Read the lead board', hour: 9, minute: 0, days: [0] }];
  const out = await company.handle(server, 'workspace_recommend', { title: 'x', why: 'y', nextAction: 'z', department: 'nope', goalId: 'g1', routines }, { text: (t) => t });
  assert.match(sent.url, /\/v1\/muzmesh\/brain\/recommendations\?network=ws-1/);
  assert.strictEqual(sent.body.agent, 'claude-4');
  assert.strictEqual(sent.body.department, 'company');
  assert.deepStrictEqual(sent.body.routines, routines);
  assert.strictEqual(sent.body.goalId, 'g1');
  assert.match(out, /r1 is waiting/);
  assert.match(out, /unsupported/);
  assert.strictEqual(await company.handle(server, 'other', {}, { text: (t) => t }), undefined);
});
