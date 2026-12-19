'use strict';
const test = require('node:test');
const assert = require('node:assert');
const leads = require('../src/tools-v11/leads');

const text = (t) => t;
function fakeServer(existing = []) {
  const posted = [];
  return { posted, server: { workspaceId: 'ws', token: 't', agentName: 'sales-research', ws: {
    _wsHeaders: () => ({}),
    _get: async (url) => url.startsWith('/v1/issues/boards')
      ? { data: { boards: [{ id: 'team', name: 'Team issues' }, { id: 'b1', name: 'Sales leads' }] } }
      : { data: { issues: existing.filter((i) => decodeURIComponent(url).includes(i.match)) } },
    _post: async (url, body) => { posted.push(body); return { data: { number: 7, title: body.title } }; },
  } } };
}
const LEAD = { business: 'Smith Plumbing', website: 'https://www.smithplumbing.co.uk/contact', location: 'Leeds, UK',
  score: 4, opportunity: 'No mobile site', evidence: ['Site not mobile friendly (checked 19 Dec)'] };

test('domainOf normalises websites', () => {
  assert.strictEqual(leads.domainOf('https://www.Example.co.uk/about'), 'example.co.uk');
  assert.strictEqual(leads.domainOf('example.com'), 'example.com');
  assert.strictEqual(leads.domainOf(''), '');
});

test('adds a lead on the Sales leads board as the agent', async () => {
  const { server, posted } = fakeServer();
  const out = await leads.handle(server, 'workspace_add_lead', LEAD, { text });
  assert.match(out, /Added lead #7/);
  assert.strictEqual(posted[0].board_id, 'b1');
  assert.strictEqual(posted[0].source, 'openagents:sales-research');
  assert.match(posted[0].title, /Smith Plumbing \(smithplumbing\.co\.uk\) — Leeds, UK · fit 4\/5/);
  assert.match(posted[0].description, /No outreach sent/);
});

test('refuses a duplicate website', async () => {
  const { server, posted } = fakeServer([{ match: 'smithplumbing.co.uk', number: 3, title: 'Smith Plumbing (smithplumbing.co.uk)' }]);
  const out = await leads.handle(server, 'workspace_add_lead', LEAD, { text });
  assert.match(out, /already on the board as #3/);
  assert.strictEqual(posted.length, 0);
});
