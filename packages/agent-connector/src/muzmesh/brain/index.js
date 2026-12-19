'use strict';

/**
 * Muzmesh company brain: the active goals and key company facts people keep in
 * the workspace (backend app/muzmesh/brain), added to every agent's prompt so
 * agents can think about the business, not only the message in front of them.
 * The backend writes brain-<workspace>.json next to the lessons on this Mac.
 * Kept short on purpose: the full profile is one tool call away.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = () => process.env.MUZMESH_LESSONS_DIR || path.join(os.homedir(), 'MuzMesh', 'lessons');
const safeId = (id) => /^[A-Za-z0-9-]{1,64}$/.test(String(id || ''));
const one = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

function read(workspaceId) {
  if (!safeId(workspaceId)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(dir(), `brain-${workspaceId}.json`), 'utf8'));
  } catch { return null; }
}

function goalLine(g) {
  const target = g.target ? ` (${g.progress || 0}/${g.target}${g.unit ? ` ${g.unit}` : ''})` : '';
  const due = g.deadline ? `, due ${g.deadline}` : '';
  return `- ${one(g.title, 140)}${target}${due}, ${g.department || 'company'}, id ${g.id}`;
}

/** The prompt text, or '' when the workspace has no brain yet. */
function brainNote(_agentName, workspaceId) {
  const data = read(workspaceId);
  if (!data) return '';
  const goals = (Array.isArray(data.goals) ? data.goals : []).filter((g) => g && g.status === 'active').slice(0, 8);
  const p = data.profile || {};
  const facts = [['Markets', p.markets], ['Ideal client', p.idealClient], ['Capacity', p.capacity]]
    .filter(([, v]) => v).map(([k, v]) => `- ${k}: ${one(v, 220)}`);
  if (!goals.length && !facts.length) return '';
  return '\n## The business you help run\n'
    + (goals.length ? `Current company goals:\n${goals.map(goalLine).join('\n')}\n` : '')
    + (facts.length ? `${facts.join('\n')}\n` : '')
    + 'Read the full company profile with workspace_company when a decision depends on it. '
    + 'When you notice a real opportunity, risk or neglected task that serves these goals, propose it with '
    + 'workspace_recommend (evidence and a next action required, at most a few a week per department). '
    + 'People decide; never act on a recommendation yourself until a person approves it.\n';
}

module.exports = { brainNote, read };
