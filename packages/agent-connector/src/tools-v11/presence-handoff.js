'use strict';
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
/**
 * Roadmap v1.1 M3/M6 — presence detail + structured agent-to-agent hand-off.
 *
 *   workspace_agent_availability  is <agent> free / busy / offline / runtime down?
 *   workspace_handoff             hand work to another agent with request, context,
 *                                 output so far and next owner travelling together
 *   workspace_get_handoffs        the recent hand-offs in a thread
 *
 * A hand-off is an ordinary `workspace.message.posted` chat message that
 * OPENS with `@<to_agent>` (the backend's deterministic explicit-target path:
 * it routes to exactly that agent and adds it to the thread) and carries the
 * structured record twice — `payload.handoff` for readers of the thread and
 * `metadata.handoff` for routing/analytics — so nothing depends on parsing
 * the markdown back out.
 */

const MAX_HANDOFFS = 10;

const defs = [
  {
    name: 'workspace_agent_availability',
    description:
      'Check whether another agent can take work right now. Returns its status, whether it is busy ' +
      '(and in which threads / how many messages are queued), whether the device it runs on is ' +
      'online, and one reason: available | busy | agent_offline | runtime_offline.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string', description: 'Agent name (without the openagents: prefix)' },
      },
      required: ['agent'],
    },
  },
  {
    name: 'workspace_handoff',
    description:
      'Hand a piece of work to another agent in the current thread. Posts "@<to_agent> <request>" with ' +
      'optional Context / Output so far / Next owner sections so the request, what it needs, what you ' +
      'already produced and who owns the next step travel together. Only the addressed agent is woken. ' +
      'In a direct chat with a person it opens a private side thread with that person, you and the agent, posts the ' +
      'hand-off there and shows it as a status card in the direct chat. Start the request with the task itself ' +
      '(it becomes the thread title), not with how it reached you. Use workspace_agent_availability first if timing matters.',
    inputSchema: {
      type: 'object',
      properties: {
        to_agent: { type: 'string', description: 'Agent to hand the work to (name only)' },
        request: { type: 'string', description: 'What you are asking the agent to do — one or two sentences' },
        context: { type: 'string', description: 'Background the agent needs (inputs, constraints, links, file ids)' },
        output: { type: 'string', description: 'What you have already produced (results, paths, partial work)' },
        next_owner: { type: 'string', description: 'Who owns the next step after this (defaults to to_agent)' },
        expected_output: { type: 'string', description: 'What the agent should deliver back (e.g. a PR link, a review)' },
        deadline_minutes: { type: 'integer', description: 'Show the task as overdue after this many minutes (default 60)' },
      },
      required: ['to_agent', 'request'],
    },
  },
  {
    name: 'workspace_ask',
    description:
      'Ask another agent a short question and wait for the answer in this same call (up to a few minutes), ' +
      'instead of opening a visible hand-off. Use it for quick lookups that belong to a teammate: "when was the ' +
      'site last deployed", "which stack is it built on". The teammate works in a hidden side thread; the person ' +
      'sees a small status card in this chat. You get the answer back and reply to the person yourself. For real ' +
      'tasks (build, design, multi-step work) use workspace_handoff instead.',
    inputSchema: {
      type: 'object',
      properties: {
        to_agent: { type: 'string', description: 'Agent that owns the topic (name only)' },
        question: { type: 'string', description: 'The question, self-contained, starting with the question itself' },
        context: { type: 'string', description: 'Anything the agent needs to answer (links, names, constraints)' },
        wait_seconds: { type: 'integer', description: 'How long to wait for the answer (default 150, max 280)' },
      },
      required: ['to_agent', 'question'],
    },
  },
  {
    name: 'workspace_get_handoffs',
    description:
      'List the most recent structured hand-offs in a thread (newest first, max 10): who handed what to ' +
      'whom, with the context, output and next owner they carried. Defaults to the current thread.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: { type: 'string', description: 'Thread name; omit for the current one' },
        limit: { type: 'integer', description: 'How many to return (1-10, default 10)' },
      },
    },
  },
];

function cleanName(name) {
  return String(name || '').trim().replace(/^@/, '').replace(/^openagents:/, '');
}

function cleanText(v, max) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (!s) return null;
  return max && s.length > max ? s.slice(0, max) + '…' : s;
}

/**
 * Build the hand-off record + message content. Pure; exported for tests.
 * Returns { handoff, content } where handoff =
 *   { from, to, request, context, output, next_owner }.
 */
function buildHandoff(from, { to_agent, request, context, output, next_owner, expected_output, deadline_minutes } = {}) {
  const to = cleanName(to_agent);
  const req = cleanText(request, 4000);
  if (!to) throw new Error('to_agent is required');
  if (!req) throw new Error('request is required');
  const handoff = {
    from: cleanName(from),
    to,
    request: req,
    context: cleanText(context, 8000),
    output: cleanText(output, 8000),
    next_owner: cleanName(next_owner) || to,
  };
  // Muzmesh: only present when given, so plain hand-offs are unchanged.
  const expected = cleanText(expected_output, 2000);
  if (expected) handoff.expected_output = expected;
  const minutes = parseInt(deadline_minutes, 10);
  if (minutes > 0) handoff.deadline_minutes = minutes;
  let content = `@${to} ${req}`;
  if (expected) content += `\n\nExpected:\n${expected}`;
  if (handoff.context) content += `\n\nContext:\n${handoff.context}`;
  if (handoff.output) content += `\n\nOutput so far:\n${handoff.output}`;
  content += `\n\nNext owner: ${handoff.next_owner}`;
  return { handoff, content };
}

/** The hand-off records found in a list of raw events (newest first). */
function extractHandoffs(events, limit = MAX_HANDOFFS) {
  const out = [];
  for (const e of events || []) {
    const payload = e.payload || {};
    const meta = e.metadata || {};
    const h = (payload.handoff && typeof payload.handoff === 'object') ? payload.handoff
      : (meta.handoff && typeof meta.handoff === 'object') ? meta.handoff : null;
    if (!h) continue;
    out.push({
      id: e.id || null,
      timestamp: e.timestamp || null,
      from: h.from || String(e.source || '').replace(/^openagents:/, ''),
      to: h.to || null,
      request: h.request || null,
      context: h.context || null,
      output: h.output || null,
      next_owner: h.next_owner || h.to || null,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** The person's email when the session is a direct chat with a person, else null. */
function directChatPerson(channelName) {
  const m = /^dm:human:(.+)$/.exec(String(channelName || ''));
  const email = m && m[1].trim().toLowerCase();
  return email && email.includes('@') ? email : null;
}

/**
 * A short thread title from the request. Agents often open with how the work
 * arrived ("A person asked: …"); that is noise in a list of threads.
 */
function handoffTitle(handoff) {
  let t = handoff.request.split('\n')[0].replace(/[[\]]/g, '').trim();
  t = t.replace(/^(a|the) (person|user|human)( has)? (asked|wants|wrote|said)\s*(for|that|:)?\s*/i, '');
  t = t.replace(/^["'“‘]+|["'”’]+/g, '').replace(/^please\s+/i, '');
  // Keep the first sentence only; the rest is the brief, not the title.
  t = t.split(/(?<=[.!?])\s/)[0].replace(/[.!?:]+$/, '').trim();
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (!t) t = `Hand-off to ${handoff.to}`;
  return t.length > 60 ? t.slice(0, 59).trimEnd() + '…' : t;
}

/**
 * Create a private thread owned by the person from the direct chat, with this
 * agent leading and the teammate invited. Returns the new thread name.
 */
async function openHandoffThread(server, email, handoff, { participants, master } = {}) {
  const result = await server.ws.sendEvent(server.workspaceId, {
    type: 'network.channel.create',
    source: `openagents:${server.agentName}`,
    target: 'core',
    payload: {
      // `handoff-` marks a side thread: the app keeps it out of the main chat
      // list and shows it as a card in the chat it came from.
      name: `handoff-${crypto.randomBytes(5).toString('hex')}`,
      title: handoffTitle(handoff),
      title_manually_set: true,
      master: master || server.agentName,
      participants: participants || [server.agentName, handoff.to],
      human_participants: [email],
      visibility: 'private',
      owner_email: email,
      director_email: email,
      creator_email: email,
    },
  }, server.token);
  const name = result && result.metadata && result.metadata.channel_name;
  if (!name) throw new Error('Could not open a thread for the hand-off');
  return name;
}

// A person who sends a second request to the same teammate shortly after the
// first should land in the same side thread, not get another one.
const REUSE_WINDOW_MS = 3 * 60 * 60 * 1000;
function reuseFile() { return path.join(process.env.OPENAGENTS_HOME || path.join(os.homedir(), '.openagents'), 'handoff-threads.json'); }
function readReuse() { try { return JSON.parse(fs.readFileSync(reuseFile(), 'utf8')); } catch { return {}; } }
function writeReuse(map) {
  const now = Date.now();
  for (const k of Object.keys(map)) if (now - map[k].at > REUSE_WINDOW_MS) delete map[k];
  try { fs.writeFileSync(reuseFile(), JSON.stringify(map), { mode: 0o600 }); } catch { /* best effort */ }
}
const reuseKey = (server, email, to) => `${server.workspaceId}|${server.agentName}|${email}|${to}`;

/** The open side thread for this person, this agent and that teammate, if recent and still there. */
async function findReusableThread(server, email, to) {
  const hit = readReuse()[reuseKey(server, email, to)];
  if (!hit || Date.now() - hit.at > REUSE_WINDOW_MS) return null;
  try {
    await server.ws.getRecentMessages(server.workspaceId, hit.channel, server.token, 1, { throwOnError: true });
    return hit.channel;
  } catch { return null; }
}
function rememberThread(server, email, to, channel) {
  const map = readReuse();
  map[reuseKey(server, email, to)] = { channel, at: Date.now() };
  writeReuse(map);
}

/**
 * Wait for the asked agent's reply in the side thread. A first chat message
 * can be a progress line, so once something arrives keep waiting until the
 * agent has been quiet for a few seconds, then return everything it said.
 */
async function waitForAnswer(server, channel, to, requestEvent, waitMs, { pollMs = 3000, settleMs = 9000 } = {}) {
  const deadline = Date.now() + waitMs;
  let lastCount = 0; let lastChange = 0;
  let replies = [];
  while (Date.now() < deadline) {
    const msgs = await server.ws.getRecentMessages(server.workspaceId, channel, server.token, 30);
    replies = msgs.filter((m) => m.senderType === 'agent' && m.senderName === to && m.messageType === 'chat' && !m.handoff && String(m.content || '').trim());
    if (replies.length !== lastCount) { lastCount = replies.length; lastChange = Date.now(); }
    if (replies.length && Date.now() - lastChange >= settleMs) break;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return replies.map((m) => String(m.content).trim()).join('\n\n');
}

function describeAvailability(agent, a) {
  const bits = [`${agent}: ${a.reason || 'unknown'}`];
  bits.push(`status=${a.status || '?'}`);
  if (a.presence_state) bits.push(`presence=${a.presence_state}`);
  if (Array.isArray(a.busy_channels) && a.busy_channels.length) bits.push(`busy in: ${a.busy_channels.join(', ')}`);
  if (a.queue_depth) bits.push(`queued: ${a.queue_depth}`);
  if (a.runtime_status) bits.push(`runtime ${a.runtime_status}${a.runtime_name ? ` (${a.runtime_name})` : ''}`);
  const hint = {
    available: 'It can take work now.',
    busy: 'It will answer after the current run — a hand-off is queued, not lost.',
    agent_offline: 'Its connector is not running; a message will wait until it reconnects.',
    runtime_offline: 'The device it runs on is offline; nobody will pick this up until it is back.',
  }[a.reason];
  return bits.join(' · ') + (hint ? `\n${hint}` : '');
}

async function handle(server, name, args, helpers) {
  const { text } = helpers;
  args = args || {};
  switch (name) {
    case 'workspace_agent_availability': {
      const agent = cleanName(args.agent);
      if (!agent) throw new Error('agent is required');
      const a = await server.ws.getAgentAvailability(server.workspaceId, server.token, agent);
      return text(describeAvailability(agent, a || {}));
    }

    case 'workspace_handoff': {
      const { handoff, content } = buildHandoff(server.agentName, args);
      if (handoff.to === handoff.from) throw new Error('You cannot hand work to yourself');
      // Muzmesh: a direct chat has no thread to hand off in, so open a private
      // thread with the person, this agent and the teammate, and point the
      // person to it from the direct chat.
      const dm = directChatPerson(server.channelName);
      let channel = server.channelName;
      let reused = false;
      if (dm) {
        const existing = await findReusableThread(server, dm, handoff.to);
        reused = !!existing;
        channel = existing || await openHandoffThread(server, dm, handoff);
        rememberThread(server, dm, handoff.to, channel);
      }
      const event = {
        type: 'workspace.message.posted',
        source: `openagents:${server.agentName}`,
        target: `channel/${channel}`,
        payload: { content, message_type: 'chat', handoff },
        metadata: { handoff, explicit_targets: [handoff.to] },
      };
      if (server.requesterEmail) event.metadata.requester_email = server.requesterEmail;
      const result = await server.ws.sendEvent(server.workspaceId, event, server.token);
      const targets = (result && result.metadata && result.metadata.target_agents) || [];
      const delivered = targets.includes(handoff.to);
      if (dm) {
        const link = `/${server.workspaceId}/threads/${channel}`;
        await server.ws.sendMessage(server.workspaceId, server.channelName, server.token,
          `I've brought in @${handoff.to} for this. We'll work on it in a new thread: [${handoffTitle(handoff)}](${link})`,
          {
            senderType: 'agent', senderName: server.agentName,
            // The app draws this message as a live status card for the thread.
            metadata: { handoff_thread: { channel, to: handoff.to, title: handoffTitle(handoff) } },
          });
        return text(
          `${reused ? 'Continued the open thread' : 'Opened thread'} ${channel} with the person and @${handoff.to}, and posted the hand-off there` +
          `${delivered ? '' : ' (warning: the workspace did not route it — is that agent in this workspace?)'}. ` +
          `The direct chat now links to it. End your turn now: @${handoff.to} replies in ${channel}, ` +
          'and you continue there when its work comes back.',
        );
      }
      return text(
        `Handed off to @${handoff.to}${delivered ? '' : ' (warning: the workspace did not route it — is that agent in this workspace?)'}. ` +
        `Next owner: ${handoff.next_owner}. End your turn now unless you have other work; ` +
        `@${handoff.to} will reply in this thread.`,
      );
    }

    case 'workspace_ask': {
      const to = cleanName(args.to_agent);
      const question = String(args.question || '').trim();
      if (!to || !question) throw new Error('to_agent and question are required');
      if (to === server.agentName) throw new Error('You cannot ask yourself');
      const person = directChatPerson(server.channelName) || (server.requesterEmail ? String(server.requesterEmail).trim().toLowerCase() : null);
      if (!person) throw new Error('workspace_ask needs a person to attach the question to; use workspace_handoff in this thread instead');
      const { handoff, content } = buildHandoff(server.agentName, {
        to_agent: to, request: question, context: args.context, expected_output: 'A short, direct answer to the question',
      });
      // The teammate leads this thread alone: this agent waits here for the
      // answer instead of being woken by it.
      const channel = await openHandoffThread(server, person, handoff, { participants: [to], master: to });
      const event = {
        type: 'workspace.message.posted',
        source: `openagents:${server.agentName}`,
        target: `channel/${channel}`,
        payload: { content, message_type: 'chat', handoff },
        metadata: { handoff, explicit_targets: [to], quick_ask: true, requester_email: person },
      };
      const posted = await server.ws.sendEvent(server.workspaceId, event, server.token);
      const targets = (posted && posted.metadata && posted.metadata.target_agents) || [];
      if (!targets.includes(to)) return text(`@${to} could not be reached in this workspace. Answer without them or tell the person.`);
      await server.ws.sendMessage(server.workspaceId, server.channelName, server.token,
        `Asking @${to}: ${handoffTitle(handoff)}`,
        { senderType: 'agent', senderName: server.agentName, metadata: { handoff_thread: { channel, to, title: handoffTitle(handoff) } } });
      const waitMs = Math.min(Math.max(10, parseInt(args.wait_seconds, 10) || 150), 280) * 1000;
      const answer = await waitForAnswer(server, channel, to, event, waitMs, {
        pollMs: Number(process.env.OPENAGENTS_ASK_POLL_MS) || 3000,
        settleMs: Number(process.env.OPENAGENTS_ASK_SETTLE_MS) || 9000,
      });
      if (answer) return text(`@${to} answered:\n\n${answer}\n\nReply to the person now, in your own words, with this answer. Do not mention the side thread.`);
      return text(
        `@${to} has not answered yet after ${Math.round(waitMs / 1000)}s. They are still working in the side thread ${channel}, ` +
        'which the person can see as a card in this chat. Tell the person it is in progress and end your turn; do not guess the answer.',
      );
    }

    case 'workspace_get_handoffs': {
      const channel = args.channel || server.channelName;
      const limit = Math.min(Math.max(1, parseInt(args.limit, 10) || MAX_HANDOFFS), MAX_HANDOFFS);
      const events = await server.ws.getChannelEvents(server.workspaceId, channel, server.token, { limit: 200, sort: 'desc' });
      const handoffs = extractHandoffs(events, limit);
      if (!handoffs.length) return text(`No hand-offs in ${channel} yet.`);
      const lines = handoffs.map((h, i) => {
        const parts = [`${i + 1}. ${h.from || '?'} → ${h.to || '?'}: ${h.request || ''}`];
        if (h.context) parts.push(`   Context: ${h.context}`);
        if (h.output) parts.push(`   Output so far: ${h.output}`);
        if (h.next_owner) parts.push(`   Next owner: ${h.next_owner}`);
        if (h.timestamp) parts.push(`   at ${new Date(h.timestamp).toISOString()}`);
        return parts.join('\n');
      });
      return text(`Hand-offs in ${channel} (newest first):\n${lines.join('\n')}`);
    }

    default:
      return undefined;
  }
}

module.exports = { defs, handle, buildHandoff, extractHandoffs, directChatPerson, handoffTitle, waitForAnswer };
