'use strict';
/**
 * Muzmesh company brain tools (backend /v1/muzmesh/brain).
 *
 *   workspace_company    the company profile, active goals and open recommendations
 *   workspace_recommend  propose an opportunity, risk or next step for a person to decide
 *
 * Agents can only propose. Approving, rejecting and editing goals need a
 * signed-in person in the workspace.
 */

const DEPARTMENTS = ['sales', 'marketing', 'design', 'development', 'company'];
const LEVELS = ['low', 'medium', 'high'];

const defs = [
  {
    name: 'workspace_company',
    description:
      'Read the company brain: the profile people keep current (offer, pricing, capacity, ideal client, markets, ' +
      'strengths, weaknesses, competitors), the active goals with progress, and the open recommendations ' +
      '(so you do not propose one that is already waiting).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'workspace_recommend',
    description:
      'Propose a business recommendation for a person to approve, reject or snooze: a revenue or sales ' +
      'opportunity, a marketing idea, a risk, a neglected lead or task, a process improvement. Only propose what ' +
      'is specific to this business and backed by evidence (records, pages, numbers, decisions). Each department ' +
      'may have only a few open at once, so send your strongest. Do not act on it until a person approves.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'One line: what to do' },
        why: { type: 'string', description: 'Why it matters for the business (2-4 sentences)' },
        nextAction: { type: 'string', description: 'The concrete first step if approved, and who does it' },
        department: { type: 'string', enum: DEPARTMENTS },
        evidence: {
          type: 'array', description: 'What supports it: each item a short fact, with a link when there is one',
          items: { type: 'object', properties: { text: { type: 'string' }, url: { type: 'string' } } },
        },
        value: { type: 'string', description: 'Expected business value (revenue, time, risk avoided)' },
        urgency: { type: 'string', enum: LEVELS },
        confidence: { type: 'string', enum: LEVELS },
        uncertainties: { type: 'string', description: 'What you are unsure of or did not check' },
        routines: {
          type: 'array', maxItems: 5,
          description: 'Optional routine plan. A person must approve these exact schedules before they activate.',
          items: {
            type: 'object', required: ['name', 'agent', 'message', 'hour', 'minute', 'days'],
            properties: {
              name: { type: 'string' }, agent: { type: 'string', description: 'Workspace agent name' },
              message: { type: 'string', description: 'Exact work to do on each run, including approval boundaries' },
              hour: { type: 'integer', minimum: 0, maximum: 23, description: 'UTC hour' },
              minute: { type: 'integer', minimum: 0, maximum: 59 },
              days: { type: 'array', minItems: 1, maxItems: 7, items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'Monday=0, Sunday=6' },
            },
          },
        },
        goalId: { type: 'string', description: 'The id of the company goal it serves, if any' },
      },
      required: ['title', 'why', 'nextAction', 'department'],
    },
  },
];

const q = (server) => `?network=${encodeURIComponent(server.workspaceId)}`;

function renderCompany(d) {
  const p = d.profile || {};
  const rows = [['Summary', p.summary], ['Offer', p.offer], ['Pricing', p.pricing], ['Capacity', p.capacity],
    ['Ideal client', p.idealClient], ['Markets', p.markets], ['Strengths', p.strengths],
    ['Weaknesses', p.weaknesses], ['Competitors', p.competitors], ['Notes', p.notes]]
    .filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
  const goals = (d.goals || []).filter((g) => g.status === 'active').map((g) =>
    `- [${g.id}] ${g.title}${g.target ? ` — ${g.progress || 0}/${g.target} ${g.unit || ''}` : ''}` +
    `${g.deadline ? `, due ${g.deadline}` : ''} (${g.department}, autonomy: ${g.autonomy})${g.why ? `\n  Why: ${g.why}` : ''}`);
  const open = (d.recommendations || []).filter((r) => r.status === 'new' || r.status === 'snoozed').map((r) =>
    `- ${r.title} (${r.department}, ${r.status}, by ${r.by})`);
  return [
    rows.length ? `# Company profile\n${rows.join('\n')}` : '# Company profile\nNot filled in yet.',
    `# Active goals\n${goals.join('\n') || 'None yet.'}`,
    `# Open recommendations\n${open.join('\n') || 'None.'}`,
  ].join('\n\n');
}

async function handle(server, name, args, helpers) {
  const { text } = helpers;
  if (name === 'workspace_company') {
    const r = await server.ws._get(`/v1/muzmesh/brain${q(server)}`, server.ws._wsHeaders(server.token));
    return text(renderCompany(r.data || r));
  }
  if (name === 'workspace_recommend') {
    const a = args || {};
    const body = {
      title: String(a.title || ''), why: String(a.why || ''), nextAction: String(a.nextAction || ''),
      department: DEPARTMENTS.includes(a.department) ? a.department : 'company',
      evidence: Array.isArray(a.evidence) ? a.evidence : [],
      value: a.value ? String(a.value) : '', urgency: a.urgency, confidence: a.confidence,
      uncertainties: a.uncertainties ? String(a.uncertainties) : '', goalId: a.goalId || null,
      agent: server.agentName, routines: a.routines,
    };
    try {
      const r = await server.ws._post(`/v1/muzmesh/brain/recommendations${q(server)}`, body, server.ws._wsHeaders(server.token));
      const rec = (r.data || r).recommendation || {};
      return text(`Recommendation ${rec.id} is waiting for a person to decide` +
        `${rec.supported ? '' : ' (marked unsupported: it has no evidence, so it ranks last)'}. Do not act on it until approved.`);
    } catch (e) {
      return text(`Not recorded: ${e.message || e}`);
    }
  }
  return undefined;
}

module.exports = { defs, handle, renderCompany };
