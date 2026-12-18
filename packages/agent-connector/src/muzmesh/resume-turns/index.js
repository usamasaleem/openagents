'use strict';

/**
 * Muzmesh: a request that a restart cut off picks up again by itself.
 *
 * Each turn is written to a small journal when it starts and removed when it
 * ends. If the connector is stopped mid-turn (a restart, an update, a reboot)
 * the entry stays, and the next start runs that message again with a note that
 * some steps may already be done. Requests older than MAX_AGE_MS are dropped:
 * nobody is waiting on them any more. Losing the internet needs none of this:
 * polling just retries until it is back.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_AGE_MS = 30 * 60 * 1000;
const MAX_RESUMES = 2;
const NOTE = '[Your previous attempt at the request below was cut off by a restart. '
  + 'Some of its steps may already be done: check before repeating them.]';

const file = () => path.join(os.homedir(), '.openagents', 'interrupted-turns.json');

function read() {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; }
}

// Test runs must never write into the real journal: a fake turn left there
// would be "resumed" by the live connector on its next restart.
const touchesRealHomeInTests = () => !!process.env.NODE_TEST_CONTEXT && os.homedir() === os.userInfo().homedir;

function write(data) {
  if (touchesRealHomeInTests()) return;
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    const temp = `${file()}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(temp, file());
  } catch { /* the journal is a convenience; never break a turn over it */ }
}

const keyOf = (adapter, channel) => `${adapter.workspaceId}|${adapter.agentName}|${channel}`;

function begin(adapter, channel, msg, resumes) {
  const data = read();
  data[keyOf(adapter, channel)] = { at: Date.now(), msg, resumes };
  write(data);
}

function end(adapter, channel) {
  const data = read();
  if (delete data[keyOf(adapter, channel)]) write(data);
}

function install(Adapter) {
  const proto = Adapter.prototype;
  const { _handleMessage, _skipExistingEvents } = proto;

  proto._handleMessage = async function handleAndJournal(msg) {
    const channel = (msg && msg.sessionId) || this.channelName;
    // Commands and our own replays are not journalled as new requests.
    const journal = msg && !msg.runtimeCommand && typeof msg.content === 'string' && msg.content.trim();
    if (journal) begin(this, channel, msg, msg._resumes || 0);
    try {
      return await _handleMessage.call(this, msg);
    } finally {
      // Stopped by the connector: leave the entry for the next start.
      if (journal && !this.wasStopRequested()) end(this, channel);
    }
  };

  proto._skipExistingEvents = async function skipThenResume(...args) {
    const result = await _skipExistingEvents.apply(this, args);
    setTimeout(() => resume(this).catch(() => {}), 3000);
    return result;
  };
}

async function resume(adapter) {
  const data = read();
  const mine = Object.entries(data).filter(([key, entry]) => key.startsWith(`${adapter.workspaceId}|${adapter.agentName}|`)
    && Date.now() - entry.at < MAX_AGE_MS);
  // Older or exhausted entries are forgotten.
  for (const [key, entry] of Object.entries(data)) {
    if (Date.now() - entry.at >= MAX_AGE_MS || entry.resumes >= MAX_RESUMES) delete data[key];
  }
  for (const [key] of mine) delete data[key];
  write(data);
  for (const [key, entry] of mine) {
    if (entry.resumes >= MAX_RESUMES || adapter.wasStopRequested()) continue;
    const channel = key.split('|').slice(2).join('|');
    adapter._log(`Resuming the request cut off in ${channel}`);
    try { await adapter.sendStatus(channel, 'Picking your request back up after a restart.'); } catch {}
    const msg = entry.msg;
    adapter._handleMessage({
      ...msg,
      _resumes: (entry.resumes || 0) + 1,
      originalContent: msg.originalContent ?? msg.content,
      content: `${NOTE}\n\n${msg.content}`,
    }).catch((e) => adapter._log(`Resume failed: ${e.message}`, 'warn'));
  }
}

module.exports = { install, _file: file, MAX_AGE_MS };
