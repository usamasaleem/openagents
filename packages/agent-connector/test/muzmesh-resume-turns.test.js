'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const home = require('./helpers/temp-home').useTempHome();
const resume = require('../src/muzmesh/resume-turns');

function fakeAdapter(handled, { stopOnHandle = false } = {}) {
  class A {
    constructor() { this.workspaceId = 'w1'; this.agentName = 'claude-2'; this.channelName = 'c1'; this._stop = false; this.logs = []; this.statuses = []; }
    wasStopRequested() { return this._stop; }
    _log(m) { this.logs.push(m); }
    async sendStatus(ch, text) { this.statuses.push(text); }
    async _skipExistingEvents() { return 'skipped'; }
    async _handleMessage(msg) { handled.push(msg); if (stopOnHandle) this._stop = true; }
  }
  resume.install(A);
  return new A();
}

describe('resume turns after a restart', () => {
  it('forgets a finished turn', async () => {
    const handled = [];
    const a = fakeAdapter(handled);
    await a._handleMessage({ content: 'open landbook', sessionId: 'c1' });
    assert.deepEqual(JSON.parse(fs.readFileSync(resume._file(), 'utf8')), {});
  });

  it('runs a turn the connector cut off again, once, with a note', async () => {
    const first = [];
    const a = fakeAdapter(first, { stopOnHandle: true });
    await a._handleMessage({ content: 'open landbook', sessionId: 'c1' });
    assert.equal(Object.keys(JSON.parse(fs.readFileSync(resume._file(), 'utf8'))).length, 1);

    const second = [];
    const b = fakeAdapter(second);
    await b._skipExistingEvents();
    await new Promise((r) => setTimeout(r, 3300));
    assert.equal(second.length, 1);
    assert.match(second[0].content, /cut off by a restart[\s\S]*open landbook/);
    assert.equal(b.statuses.length, 1);
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(JSON.parse(fs.readFileSync(resume._file(), 'utf8')), {});
  });

  it('drops requests nobody is waiting on any more', async () => {
    fs.writeFileSync(resume._file(), JSON.stringify({ 'w1|claude-2|c1': { at: Date.now() - resume.MAX_AGE_MS - 1000, msg: { content: 'old' }, resumes: 0 } }));
    const handled = [];
    const a = fakeAdapter(handled);
    await a._skipExistingEvents();
    await new Promise((r) => setTimeout(r, 3300));
    assert.equal(handled.length, 0);
  });

  it('keeps the queue through a stop and runs it after the cut-off turn, one at a time', async () => {
    fs.rmSync(resume._file(), { force: true });
    const BaseAdapter = require('../src/adapters/base');
    const make = (handle) => {
      class A extends BaseAdapter {
        async _handleMessage(m) { this.seen.push(m.content); await handle(m); }
        async _skipExistingEvents() {}
      }
      resume.install(A);
      const a = new A({ workspaceId: 'w1', channelName: 'c1', token: 't', agentName: 'claude-2' });
      a.seen = [];
      a.sendStatus = async () => {};
      a._schedulePresenceHeartbeat = () => {};
      a._wakeControlPoller = () => {};
      return a;
    };
    const tick = () => new Promise((r) => setTimeout(r, 30));
    let release;
    const gate = new Promise((r) => { release = r; });
    const first = make(() => gate);
    await first._dispatchMessage({ id: '1', content: 'big task', sessionId: 'c1' });
    await first._dispatchMessage({ id: '2', content: 'next task', sessionId: 'c1' });
    await tick();
    first.stop();
    release();
    await tick();
    assert.deepEqual(first.seen, ['big task']);

    let finish;
    const running = new Promise((r) => { finish = r; });
    const second = make((m) => (m.content.includes('big task') ? running : undefined));
    await second._skipExistingEvents();
    await new Promise((r) => setTimeout(r, 3300));
    assert.equal(second.seen.length, 1, 'the queued message waits its turn');
    finish();
    await tick();
    assert.equal(second.seen[1], 'next task');
    assert.deepEqual(JSON.parse(fs.readFileSync(resume._file(), 'utf8')), {});
  });
});
