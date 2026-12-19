'use strict';
/**
 * Muzmesh sales leads, kept as workspace tasks on the "Sales leads" board
 * (the team's decision: lead details live in Sales tasks, never in knowledge).
 *
 *   workspace_find_leads  search existing leads (always before adding one)
 *   workspace_add_lead    add one researched lead; refuses a duplicate website
 *
 * Only public business information. Nothing here contacts anyone: outreach
 * stays a draft until a person sends it.
 */

const BOARD = 'Sales leads';

const defs = [
  {
    name: 'workspace_find_leads',
    description:
      'Search the Sales leads board (task titles and notes) by business name, website domain, town or trade. ' +
      'Use it before adding a lead, and to review leads that need follow-up.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Name, domain, town or trade; empty lists the newest leads' },
        status: { type: 'string', enum: ['open', 'in_progress', 'paused', 'closed'] },
      },
    },
  },
  {
    name: 'workspace_add_lead',
    description:
      'Add one researched business to the Sales leads board. It refuses a business whose website (or name, when ' +
      'there is no website) is already there. Use only public business information; no personal phone numbers or ' +
      'private emails. Do not contact the business.',
    inputSchema: {
      type: 'object',
      properties: {
        business: { type: 'string', description: 'Business name' },
        website: { type: 'string', description: 'Website address, or empty if they have none' },
        location: { type: 'string', description: 'Town or city, and country' },
        trade: { type: 'string', description: 'What they do (trade or industry)' },
        score: { type: 'integer', minimum: 1, maximum: 5, description: 'Fit with our ideal client, 1 (poor) to 5 (strong)' },
        opportunity: { type: 'string', description: 'What the Launch Kit would fix for them, in one or two sentences' },
        evidence: { type: 'array', items: { type: 'string' }, description: 'Facts behind the score, each with its source' },
        sources: { type: 'array', items: { type: 'string' }, description: 'Public pages used (URLs)' },
        publicContact: { type: 'string', description: 'Public business contact route (contact page, listed business phone, registered office)' },
      },
      required: ['business', 'location', 'score', 'opportunity', 'evidence'],
    },
  },
];

const q = (server, extra = {}) => `?${new URLSearchParams({ network: server.workspaceId, ...extra })}`;

/** "https://www.Example.co.uk/about" → "example.co.uk"; '' when there is no usable host. */
function domainOf(website) {
  const raw = String(website || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname;
    return host.replace(/^www\./, '');
  } catch { return ''; }
}

async function boardId(server) {
  const r = await server.ws._get(`/v1/issues/boards${q(server)}`, server.ws._wsHeaders(server.token));
  const boards = (r.data || r).boards || [];
  const b = boards.find((x) => String(x.name || '').toLowerCase() === BOARD.toLowerCase());
  return b ? b.id : null;
}

async function search(server, board, query, status) {
  const extra = { limit: '50', ...(board ? { board } : {}), ...(query ? { q: query } : {}), ...(status ? { status } : {}) };
  const r = await server.ws._get(`/v1/issues${q(server, extra)}`, server.ws._wsHeaders(server.token));
  return (r.data || r).issues || [];
}

function describe(a, domain) {
  const list = (items) => (Array.isArray(items) ? items.filter(Boolean).map((i) => `- ${String(i).slice(0, 300)}`).join('\n') : '');
  return [
    `Business: ${a.business}`,
    `Website: ${a.website ? `${a.website}${domain ? ` (domain: ${domain})` : ''}` : 'none found'}`,
    `Location: ${a.location}`,
    a.trade ? `Trade: ${a.trade}` : '',
    `Fit score: ${a.score}/5`,
    '', `Opportunity: ${a.opportunity}`,
    '', `Evidence:\n${list(a.evidence) || '- none given'}`,
    a.sources && a.sources.length ? `\nSources:\n${list(a.sources)}` : '',
    a.publicContact ? `\nPublic contact route: ${a.publicContact}` : '',
    '', 'Status: researched. No outreach sent; a person sends any message.',
  ].filter((l) => l !== '').join('\n').replace(/\n{3,}/g, '\n\n');
}

async function handle(server, name, args, helpers) {
  const { text } = helpers;
  const a = args || {};
  if (name === 'workspace_find_leads') {
    const board = await boardId(server);
    if (!board) return text(`There is no "${BOARD}" board yet. Ask a person to create it.`);
    const found = await search(server, board, String(a.query || '').trim(), a.status);
    if (!found.length) return text('No matching leads.');
    return text(found.map((i) => `#${i.number} ${i.title} — ${i.status}, updated ${String(i.updated_at || '').slice(0, 10)}`).join('\n'));
  }
  if (name === 'workspace_add_lead') {
    const business = String(a.business || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const score = Math.max(1, Math.min(5, parseInt(a.score, 10) || 0));
    if (!business || !a.location || !score || !a.opportunity) return text('Not added: business, location, score and opportunity are required.');
    const board = await boardId(server);
    if (!board) return text(`Not added: there is no "${BOARD}" board yet. Ask a person to create it.`);
    const domain = domainOf(a.website);
    const dupes = await search(server, board, domain || business);
    if (dupes.length) return text(`Not added: already on the board as #${dupes[0].number} ${dupes[0].title}.`);
    const title = `${business}${domain ? ` (${domain})` : ''} — ${String(a.location).slice(0, 60)} · fit ${score}/5`;
    const r = await server.ws._post(`/v1/issues${q(server)}`, {
      title: title.slice(0, 240), description: describe({ ...a, business, score }, domain), board_id: board,
      source: `openagents:${server.agentName}`, source_name: server.agentName,
    }, server.ws._wsHeaders(server.token));
    const issue = r.data || r;
    return text(`Added lead #${issue.number}: ${issue.title}`);
  }
  return undefined;
}

module.exports = { defs, handle, domainOf, describe, BOARD };
