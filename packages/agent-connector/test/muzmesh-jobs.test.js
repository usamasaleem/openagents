'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const jobs = require('../src/muzmesh/jobs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jobs-'));
const write = (agents) => {
  process.env.MUZMESH_LESSONS_DIR = dir;
  fs.writeFileSync(path.join(dir, 'jobs-ws-1.json'), JSON.stringify({ agents }));
};
const reviewer = { name: 'PR Reviewer', duty: 'Own pull-request review.', how: ['Lead with what can break'], never: ['merge'], askFirst: [] };

describe('muzmesh jobs', () => {
  it('puts the job in that agent\'s prompt only', () => {
    write({ 'claude-2': reviewer });
    assert.match(jobs.jobNote('claude-2', 'ws-1'), /standing job: PR Reviewer[\s\S]*Never do these[^\n]*\n- merge/);
    assert.equal(jobs.jobNote('codex-2', 'ws-1'), '');
    assert.equal(jobs.jobNote('claude-2', '../etc'), '');
    const { buildWorkspaceIdentity } = require('../src/adapters/workspace-prompt');
    assert.match(buildWorkspaceIdentity('claude-2', 'ws-1', 'general'), /standing job: PR Reviewer/);
  });

  it('tells a running chat when the job changes', async () => {
    const seen = [];
    class Adapter { async _handleMessage(msg) { seen.push(msg.content); } }
    jobs.install(Adapter);
    const adapter = Object.assign(new Adapter(), { agentName: 'claude-2', workspaceId: 'ws-1', channelName: 'c' });
    write({});
    await adapter._handleMessage({ content: 'hi' });
    write({ 'claude-2': reviewer });
    await adapter._handleMessage({ content: 'review my PR' });
    await adapter._handleMessage({ content: 'again' });
    write({});
    await adapter._handleMessage({ content: '/model' });
    assert.equal(seen[0], 'hi');
    assert.match(seen[1], /job changed[\s\S]*PR Reviewer[\s\S]*review my PR$/);
    assert.deepEqual(seen.slice(2), ['again', '/model']);
  });
});
