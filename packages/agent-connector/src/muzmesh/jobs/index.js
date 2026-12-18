'use strict';

/**
 * Muzmesh jobs: the standing job a person picked for an agent (from the
 * backend's fixed list), added to that agent's prompt. The backend writes the
 * text next to the lessons file on the same machine.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = () => process.env.MUZMESH_LESSONS_DIR || path.join(os.homedir(), 'MuzMesh', 'lessons');
const safeId = (id) => /^[A-Za-z0-9-]{1,64}$/.test(String(id || ''));

/** The prompt text, or '' when the agent has no job. */
function jobNote(agentName, workspaceId) {
  if (!safeId(workspaceId)) return '';
  let job;
  try {
    job = JSON.parse(fs.readFileSync(path.join(dir(), `jobs-${workspaceId}.json`), 'utf8')).agents[agentName];
  } catch { return ''; }
  if (!job || !job.name) return '';
  const list = (title, items) => (Array.isArray(items) && items.length ? `${title}\n${items.map((i) => `- ${i}`).join('\n')}\n` : '');
  return `\n## Your standing job: ${job.name}\n${job.duty || job.summary || ''}\n`
    + list('How you work:', job.how)
    + (job.deliverable ? `What you hand back: ${job.deliverable}\n` : '')
    + list('Never do these unless the person asks for that exact action in this chat:', job.never)
    + list('Ask first:', job.askFirst)
    + 'Requests outside this job are still fine to do.\n';
}

/** A chat already running was started with the old job: tell it once when the job changes. */
function install(AdapterClass) {
  const original = AdapterClass.prototype._handleMessage;
  if (typeof original !== 'function' || original._jobs) return;
  const wrapped = async function (msg, ...rest) {
    try {
      const channel = (msg && msg.sessionId) || this.channelName;
      const note = jobNote(this.agentName, this.workspaceId);
      this._muzJobSeen = this._muzJobSeen || new Map();
      const before = this._muzJobSeen.get(channel);
      this._muzJobSeen.set(channel, note);
      const text = msg && typeof msg.content === 'string' ? msg.content : '';
      if (before !== undefined && before !== note && text && !text.startsWith('/')) {
        if (msg.originalContent === undefined) msg.originalContent = msg.content;
        msg.content = `${note ? `Your standing job changed. It replaces any earlier one.${note}` : 'You no longer have a standing job.'}\n---\n\n${text}`;
      }
    } catch { /* a job is a bonus; never block a message */ }
    return original.apply(this, [msg, ...rest]);
  };
  wrapped._jobs = true;
  AdapterClass.prototype._handleMessage = wrapped;
}

module.exports = { jobNote, install };
