'use strict';

/**
 * Muzmesh: a request that a restart cut off picks up again by itself.
 *
 * Each turn is written to a small journal when it starts and removed when it
 * ends, and the messages queued behind it are kept beside it. If the connector
 * is stopped mid-turn (a restart, an update, a reboot) they stay, and the next
 * start runs them again, the cut-off one with a note that some steps may
 * already be done. A running turn refreshes its entry, so MAX_AGE_MS counts
 * from when it was interrupted, however long it had been running. Losing the internet needs none of this:
 * polling just retries until it is back.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_AGE_MS = 6 * 60 * 60 * 1000;
const MAX_RESUMES = 5;
const HEARTBEAT_MS = 60 * 1000;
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

/** A message as it arrived: no queue bookkeeping, no functions, no added history. */
function snapshot(msg) {
  const copy = JSON.parse(JSON.stringify(msg, (k, v) => (k.startsWith('_') && k !== '_resumes' ? undefined : v)));
  copy.content = copy.originalContent ?? copy.content;
  return copy;
}

const replayable = (msg) => !!msg && !msg.runtimeCommand && !msg.runtimeOperation
  && typeof msg.content === 'string' && !!msg.content.trim();

function begin(adapter, channel, msg) {
  const data = read();
  const key = keyOf(adapter, channel);
  data[key] = { ...data[key], at: Date.now(), msg: snapshot(msg), resumes: msg._resumes || 0 };
  write(data);
}

function end(adapter, channel) {
  const data = read();
  const entry = data[keyOf(adapter, channel)];
  if (!entry) return;
  delete entry.msg;
  delete entry.resumes;
  if (!entry.queued) delete data[keyOf(adapter, channel)];
  write(data);
}

/** Mirror a channel's queue. A stopping adapter leaves what is saved alone. */
function saveQueue(adapter, channel) {
  if (adapter.wasStopRequested()) return;
  const queued = ((adapter._channelQueues || {})[channel] || []).filter(replayable).map(snapshot);
  const data = read();
  const key = keyOf(adapter, channel);
  if (!queued.length && !data[key]?.queued) return;
  const entry = { ...data[key], at: Date.now(), queued };
  if (!queued.length) delete entry.queued;
  if (entry.msg || entry.queued) data[key] = entry;
  else delete data[key];
  write(data);
}

function touch(adapter, channel) {
  const data = read();
  const entry = data[keyOf(adapter, channel)];
  if (!entry || adapter.wasStopRequested()) return;
  entry.at = Date.now();
  write(data);
}

function install(Adapter) {
  const proto = Adapter.prototype;
  const { _handleMessage, _skipExistingEvents } = proto;

  proto._handleMessage = async function handleAndJournal(msg) {
    const channel = (msg && msg.sessionId) || this.channelName;
    // Commands are not journalled; nothing that starts during a stop may
    // overwrite the turn that stop interrupted.
    const journal = replayable(msg) && !this.wasStopRequested();
    let heartbeat;
    if (journal) {
      begin(this, channel, msg);
      saveQueue(this, channel);
      heartbeat = setInterval(() => touch(this, channel), HEARTBEAT_MS);
      heartbeat.unref?.();
    }
    try {
      return await _handleMessage.call(this, msg);
    } finally {
      clearInterval(heartbeat);
      // Stopped by the connector: leave the entry for the next start.
      if (journal && !this.wasStopRequested()) end(this, channel);
    }
  };

  // Everywhere else the queue changes.
  for (const name of ['_dispatchMessage', '_cancelQueuedMessage', '_dropChannelQueue', '_channelWorker']) {
    const original = proto[name];
    if (!original) continue;
    const channelOf = (args) => (name === '_dispatchMessage' ? args[0]?.sessionId : args[0]);
    proto[name] = function journalQueue(...args) {
      const save = () => saveQueue(this, channelOf(args) || this.channelName);
      const result = original.apply(this, args);
      if (result && typeof result.then === 'function') return result.finally(save);
      save();
      return result;
    };
  }

  proto._skipExistingEvents = async function skipThenResume(...args) {
    const result = await _skipExistingEvents.apply(this, args);
    setTimeout(() => resume(this).catch(() => {}), 3000);
    return result;
  };
}

async function resume(adapter) {
  if (adapter.wasStopRequested()) return;
  const data = read();
  const prefix = `${adapter.workspaceId}|${adapter.agentName}|`;
  const mine = [];
  for (const [key, entry] of Object.entries(data)) {
    const fresh = Date.now() - entry.at < MAX_AGE_MS;
    if (fresh && !key.startsWith(prefix)) continue;
    if (fresh) mine.push([key, entry]);
    delete data[key];
  }
  write(data);
  // Through the dispatcher, so one thread never runs two turns at once.
  const run = (msg) => (adapter._dispatchMessage
    ? adapter._dispatchMessage(msg)
    : adapter._handleMessage(msg));
  for (const [key, entry] of mine) {
    const channel = key.slice(prefix.length);
    const messages = [];
    if (entry.msg && (entry.resumes || 0) < MAX_RESUMES) {
      adapter._log(`Resuming the request cut off in ${channel}`);
      try { await adapter.sendStatus(channel, 'Picking your request back up after a restart.'); } catch {}
      const content = entry.msg.content.startsWith(NOTE) ? entry.msg.content : `${NOTE}\n\n${entry.msg.content}`;
      messages.push({
        ...entry.msg,
        _resumes: (entry.resumes || 0) + 1,
        originalContent: content,
        content,
      });
    }
    messages.push(...(entry.queued || []));
    for (const msg of messages) {
      const id = msg.id || msg.messageId;
      if (id) adapter._processedIds?.add(id);
      Promise.resolve(run(msg)).catch((e) => adapter._log(`Resume failed: ${e.message}`, 'warn'));
      await new Promise((r) => setImmediate(r));
    }
  }
}

module.exports = { install, _file: file, MAX_AGE_MS };
