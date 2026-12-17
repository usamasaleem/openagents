'use strict';

/**
 * CommandResult: what a runtime command answers, before it is posted.
 *
 *   status  ok | unsupported | busy | error
 *   kind    what `data` holds, so the workspace can draw it:
 *           text | models | effort | context | usage | cost | status | mcp |
 *           skills | config | help | dispatched
 *   data    structured payload (never secrets, never account e-mail)
 *   message one line for people (and for clients that draw no card)
 *
 * `toMarkdown` renders the same result as plain markdown — the message body
 * every client can show, whatever it knows about the card.
 */

const ok = (kind, data, message = '') => ({ status: 'ok', kind, data: data || {}, message });
const unsupported = (message, data) => ({ status: 'unsupported', kind: 'text', data: data || {}, message });
const busy = (message = 'The agent is working in this thread. Try again when the current task finishes, or /stop it.') =>
  ({ status: 'busy', kind: 'text', data: {}, message });
const error = (message) => ({ status: 'error', kind: 'text', data: {}, message });

const pct = (n) => (Number.isFinite(Number(n)) ? `${Math.round(Number(n))}%` : '?');
const num = (n) => (n !== null && n !== undefined && Number.isFinite(Number(n)) ? Number(n).toLocaleString('en-US') : '?');

function bar(percent, width = 20) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  const filled = Math.round((p / 100) * width);
  return `\`${'█'.repeat(filled)}${'░'.repeat(width - filled)}\``;
}

function resetText(at) {
  if (!at) return '';
  const t = typeof at === 'number' ? new Date(at * (at < 1e12 ? 1000 : 1)) : new Date(at);
  return Number.isNaN(t.getTime()) ? '' : ` · resets ${t.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}

/** Plain markdown for a result. */
function toMarkdown(command, runtime, result) {
  const head = `**/${command}** · ${runtime}`;
  if (result.status !== 'ok') {
    const label = { unsupported: 'Not supported', busy: 'Busy', error: 'Failed' }[result.status] || result.status;
    return `${head}\n\n${label}: ${result.message}`;
  }
  const d = result.data || {};
  const lines = [head, ''];
  switch (result.kind) {
    case 'context': {
      if (!d.maxTokens) {
        if (Number.isFinite(Number(d.usedTokens)) && d.usedTokens !== null) {
          lines.push(`~${num(d.usedTokens)} tokens${d.model ? ` · ${d.model}` : ''}`);
        }
        lines.push(d.note || result.message || 'No context data.');
        break;
      }
      lines.push(`${bar(d.percent)} ${pct(d.percent)} of the context window`);
      lines.push(`${num(d.usedTokens)} / ${num(d.maxTokens)} tokens${d.model ? ` · ${d.model}` : ''}`);
      if (d.autoCompactAt) lines.push(`Auto-compacts at ${num(d.autoCompactAt)} tokens`);
      for (const c of d.categories || []) lines.push(`- ${c.name}: ${num(c.tokens)}`);
      if (d.note) lines.push('', d.note);
      break;
    }
    case 'usage': {
      if (d.plan) lines.push(`Plan: ${d.plan}`);
      for (const w of d.windows || []) {
        lines.push(`- ${w.label}: ${bar(w.percent, 12)} ${pct(w.percent)}${resetText(w.resetsAt)}`);
      }
      if (d.note) lines.push('', d.note);
      break;
    }
    case 'models': {
      for (const m of d.models || []) {
        const mark = m.id === d.current ? ' ← current' : '';
        const efforts = m.efforts && m.efforts.length ? ` (effort: ${m.efforts.join(', ')})` : '';
        lines.push(`- \`${m.id}\`${m.label && m.label !== m.id ? ` ${m.label}` : ''}${efforts}${mark}`);
      }
      if (d.note) lines.push('', d.note);
      break;
    }
    case 'effort': {
      lines.push(`Current: ${d.current || 'default'}${d.model ? ` (model ${d.model})` : ''}`);
      if (d.levels && d.levels.length) lines.push(`Levels: ${d.levels.join(', ')}`);
      if (d.note) lines.push('', d.note);
      break;
    }
    case 'help': {
      for (const c of d.commands || []) {
        if (c.supported === false) continue;
        lines.push(`- \`/${c.name}${c.argumentHint ? ` ${c.argumentHint}` : ''}\` ${c.description || ''}`.trimEnd());
      }
      break;
    }
    default: {
      if (result.message) lines.push(result.message);
      for (const [k, v] of Object.entries(d)) {
        if (v === null || v === undefined || typeof v === 'object') continue;
        lines.push(`- ${k}: ${v}`);
      }
      for (const item of Array.isArray(d.items) ? d.items : []) {
        lines.push(`- ${item.name}${item.status ? `: ${item.status}` : ''}${item.description ? ` ${item.description}` : ''}`);
      }
    }
  }
  if (result.message && !['text', 'status', 'mcp', 'skills', 'config', 'cost', 'dispatched'].includes(result.kind)) {
    lines.push('', result.message);
  }
  return lines.join('\n').trim();
}

module.exports = { ok, unsupported, busy, error, toMarkdown };
