'use strict';

/**
 * Muzmesh lessons: rules the team approved ("landbook means land-book.com"),
 * read from the backend's file store (same machine) and added to every prompt.
 * A once-a-day review of recent chats proposes new ones; a person approves
 * them in Settings. Nothing is learned without approval, and nothing here is
 * model training: a lesson is one plain sentence.
 *
 * Keeps within a free plan: one short Haiku call per workspace per day, on the
 * backup account when there is one, skipped on quiet days. MUZMESH_LEARN=0
 * turns the daily review off.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MAX_SHOWN = 20;
const DAY_MS = 20 * 60 * 60 * 1000;
const TRANSCRIPT_CHARS = 12000;

const dir = () => process.env.MUZMESH_LESSONS_DIR || path.join(os.homedir(), 'MuzMesh', 'lessons');
const safeId = (id) => /^[A-Za-z0-9-]{1,64}$/.test(String(id || ''));
const inTestsOnRealHome = () => !!process.env.NODE_TEST_CONTEXT && os.homedir() === os.userInfo().homedir;

function approved(workspaceId, agentName) {
  if (!safeId(workspaceId)) return [];
  try {
    const items = JSON.parse(fs.readFileSync(path.join(dir(), `${workspaceId}.json`), 'utf8')).lessons || [];
    return items
      .filter((i) => i && i.status === 'approved' && typeof i.text === 'string' && (!i.agent || i.agent === agentName))
      .slice(0, MAX_SHOWN);
  } catch { return []; }
}

/** The prompt text, or '' when nothing is approved. */
function lessonsNote(agentName, workspaceId) {
  const items = approved(workspaceId, agentName);
  if (!items.length) return '';
  return '\n## Lessons your team approved\nFollow these; they come from earlier mistakes.\n'
    + items.map((i) => `- ${i.text.replace(/\s+/g, ' ').slice(0, 400)}`).join('\n') + '\n';
}

// ---- daily review -------------------------------------------------------

const redact = (s) => String(s).replace(/[A-Za-z0-9_\-]{28,}/g, '[redacted]').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]');

/** Final answers and the person's messages from the last day, grouped by thread. */
function transcriptOf(events, sinceMs) {
  const threads = new Map();
  let people = 0;
  for (const e of events) {
    if (!e || e.timestamp < sinceMs) continue;
    const p = e.payload || {}; const md = e.metadata || {};
    const person = String(e.source || '').startsWith('human:') && p.sender_type === 'human';
    const final = md.status_kind === 'completed' || md.status_kind === 'error';
    if (!person && !final) continue;
    if (person) people += 1;
    const channel = p.channel || e.target || 'thread';
    const line = `${person ? 'PERSON' : 'AGENT ' + String(e.source).split(':').pop()}: ${redact(String(p.content || '').replace(/\s+/g, ' ').slice(0, 350))}`;
    if (!threads.has(channel)) threads.set(channel, []);
    threads.get(channel).push({ t: e.timestamp, line });
  }
  let text = '';
  for (const lines of threads.values()) {
    text += '--- thread\n' + lines.sort((a, b) => a.t - b.t).map((l) => l.line).join('\n') + '\n';
  }
  return { text: text.slice(-TRANSCRIPT_CHARS), people };
}

const PROMPT = (existing, transcript) => `You review chats between a team and its AI agents. Find up to 3 mistakes the agents made that a short rule would prevent next time (wrong project or site chosen, ignoring what the person meant, unwanted side effects, repeating a failed approach, claiming it could not do something it could).
Write each rule as ONE plain sentence, imperative, specific, at most 250 characters. No names of people, emails, keys or secrets. Skip anything already covered below. If there is no clear mistake, answer [].
Answer with ONLY a JSON array of strings.

Rules already known:
${existing.map((t) => `- ${t}`).join('\n') || '(none)'}

Chats:
${transcript}`;

function parseLessons(output) {
  const m = String(output || '').match(/\[[\s\S]*\]/);
  if (!m) return [];
  try {
    return JSON.parse(m[0]).filter((t) => typeof t === 'string' && t.trim().length >= 12).slice(0, 3);
  } catch { return []; }
}

function runClaude(adapter, prompt, configDir) {
  return new Promise((resolve) => {
    const bin = adapter._findClaudeBinary();
    const ClaudeAdapter = adapter.constructor;
    const env = ClaudeAdapter._buildChildEnv(adapter.agentEnv || process.env);
    for (const k of ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']) delete env[k];
    if (configDir) env.CLAUDE_CONFIG_DIR = configDir;
    let out = '';
    const child = spawn(bin, ['-p', '--model', 'haiku', '--max-turns', '1', '--output-format', 'text',
      '--disallowedTools', 'Bash', 'Edit', 'Write', 'Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch'],
      { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'ignore'] });
    const timer = setTimeout(() => { try { child.kill('SIGTERM'); } catch {} }, 120000);
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', () => { clearTimeout(timer); resolve(''); });
    child.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? out : ''); });
    child.stdin.end(prompt);
  });
}

const stampFile = (workspaceId) => path.join(os.homedir(), '.openagents', `lessons-last-${workspaceId}`);

/** Review the last day once per workspace; safe to call after every reply. */
async function maybeLearn(adapter) {
  try {
    if (process.env.MUZMESH_LEARN === '0' || inTestsOnRealHome()) return;
    const { workspaceId, token, client } = adapter;
    if (!safeId(workspaceId) || !token || !client || typeof client._get !== 'function') return;
    const stamp = stampFile(workspaceId);
    let last = 0; try { last = Number(fs.readFileSync(stamp, 'utf8')) || 0; } catch {}
    if (Date.now() - last < DAY_MS) return;
    fs.mkdirSync(path.dirname(stamp), { recursive: true });
    fs.writeFileSync(stamp, String(Date.now())); // claimed first: a failure waits a day, never loops

    const headers = client._wsHeaders(token);
    const res = await client._get(`/v1/events?network=${encodeURIComponent(workspaceId)}&type=workspace.message.posted&limit=400`, headers);
    const events = ((res.data || res).events) || [];
    const { text, people } = transcriptOf(events, Date.now() - 24 * 60 * 60 * 1000);
    if (people < 3) return; // a quiet day is not worth a model call

    const known = approved(workspaceId, null).map((i) => i.text);
    const { accountsFor } = require('../account-fallback');
    const accounts = accountsFor('claude', adapter.agentEnv || process.env);
    const account = accounts.length ? accounts[accounts.length - 1] : null; // a backup when there is one
    const output = await runClaude(adapter, PROMPT(known, text), account && account.dir);
    for (const lesson of parseLessons(output)) {
      try {
        await client._post(`/v1/muzmesh/lessons?network=${encodeURIComponent(workspaceId)}`,
          { text: lesson, agent: null, source: 'learned' }, headers, 30000);
      } catch { /* a refused or repeated lesson is fine */ }
    }
    adapter._log('Reviewed the last day of chats for lessons');
  } catch { /* learning is a bonus; never disturb a chat */ }
}

/** Hook: review (at most daily) a minute after each finished turn. */
function install(AdapterClass) {
  const original = AdapterClass.prototype._handleMessage;
  if (typeof original !== 'function' || original._lessons) return;
  const wrapped = async function (...args) {
    try { return await original.apply(this, args); }
    finally { const t = setTimeout(() => { maybeLearn(this); }, 60000); if (t.unref) t.unref(); }
  };
  wrapped._lessons = true;
  AdapterClass.prototype._handleMessage = wrapped;
}

module.exports = { runClaude, lessonsNote, approved, transcriptOf, parseLessons, maybeLearn, install, PROMPT };
