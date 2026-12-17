'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

// Fresh copies of http/https so patching never leaks into other tests.
function fresh() {
  return { http: { request: http.request, get: http.get }, https: { request: () => {}, get: () => {} } };
}
const { install } = require('../src/muzmesh/access/cf-headers-preload');

test('does nothing unless host, id and secret are all set', () => {
  assert.equal(install({ host: 'a.test', id: 'x' , targets: fresh(), fetchHolder: {} }), false);
  assert.equal(install({ id: 'x', secret: 'y', targets: fresh(), fetchHolder: {} }), false);
});

test('adds the Access headers for the configured host only', async () => {
  const seen = [];
  const server = http.createServer((req, res) => { seen.push(req.headers); res.end('ok'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const targets = { http: { request: http.request, get: http.get } };
  assert.equal(install({ host: '127.0.0.1', id: 'client-id', secret: 'client-secret', targets, fetchHolder: {} }), true);
  const get = (url, opts) => new Promise((resolve, reject) => {
    const r = targets.http.get(...(opts ? [url, opts] : [url]), (res) => { res.resume(); res.on('end', resolve); });
    r.on('error', reject);
  });
  await get(`http://127.0.0.1:${port}/a`);
  await get(`http://127.0.0.1:${port}/b`, { headers: { 'X-Workspace-Token': 't' } });
  await new Promise((resolve, reject) => targets.http.request({ hostname: '127.0.0.1', port, path: '/c' }, (res) => { res.resume(); res.on('end', resolve); }).on('error', reject).end());
  assert.equal(seen.length, 3);
  for (const h of seen) { assert.equal(h['cf-access-client-id'], 'client-id'); assert.equal(h['cf-access-client-secret'], 'client-secret'); }
  assert.equal(seen[1]['x-workspace-token'], 't', 'existing headers are kept');
  await new Promise((r) => server.close(r));
});

test('does not touch requests to other hosts, and wraps fetch', async () => {
  const seen = [];
  const server = http.createServer((req, res) => { seen.push(req.headers); res.end('ok'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const holder = { fetch: (input, init = {}) => { seen.push(Object.fromEntries(new Headers(init.headers).entries())); return Promise.resolve(); } };
  install({ host: 'ai.example.test', id: 'i', secret: 's', targets: { http: { request: http.request, get: http.get } }, fetchHolder: holder });
  await holder.fetch('https://ai.example.test/v1/x', { headers: { 'X-Workspace-Token': 't' } });
  await holder.fetch('https://other.example.test/v1/x');
  assert.equal(seen[0]['cf-access-client-id'], 'i');
  assert.equal(seen[0]['x-workspace-token'], 't');
  assert.equal(seen[1]['cf-access-client-id'], undefined);
  await new Promise((r) => server.close(r));
});
