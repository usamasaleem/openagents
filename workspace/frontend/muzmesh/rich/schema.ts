/**
 * The `openagents-ui` contract, version 1: a fenced JSON block in an ordinary
 * message. Everything here is untrusted agent output, so only the shapes below
 * are accepted, within fixed limits. Text is only ever rendered as text.
 */
export const LIMITS = { source: 40_000, blocks: 50, text: 2_000, long: 8_000 } as const;

export type Scalar = string;
export interface Metric { label: string; value: Scalar; delta?: string; trend?: 'up' | 'down' | 'flat'; tone?: 'good' | 'bad'; note?: string }
export interface Series { name: string; values: (number | null)[] }
export interface Option { name: string; summary?: string; pros: string[]; cons: string[]; recommended: boolean }
export interface Step { title: string; time?: string; detail?: string; status: 'done' | 'active' | 'pending' | 'blocked' }
export interface FormField { id: string; label: string; kind: 'text' | 'textarea' | 'number' | 'select' | 'checkbox'; options: string[]; required: boolean; placeholder?: string; initial?: string }
export interface Button { label: string; action: 'reply'; text: string; primary: boolean }

export type Block =
  | { type: 'markdown'; text: string }
  | { type: 'metric'; items: Metric[] }
  | { type: 'progress'; items: { label: string; value: number; max: number; note?: string }[] }
  | { type: 'chart'; kind: 'bar' | 'line'; title?: string; unit?: string; labels: string[]; series: Series[] }
  | { type: 'table'; title?: string; columns: string[]; rows: string[][] }
  | { type: 'comparison'; title?: string; options: Option[] }
  | { type: 'timeline'; title?: string; items: Step[] }
  | { type: 'checklist'; title?: string; items: { text: string; done: boolean }[] }
  | { type: 'diagram'; mermaid: string }
  | { type: 'tabs'; tabs: { label: string; blocks: Block[] }[] }
  | { type: 'callout'; tone: 'info' | 'success' | 'warning' | 'error'; title?: string; text: string }
  | { type: 'form'; title?: string; submit?: string; fields: FormField[] }
  | { type: 'actions'; buttons: Button[] }
  /** A block that failed validation: shown as a readable fallback. */
  | { type: 'invalid'; reason: string; raw: string };

type Raw = Record<string, unknown>;

class Invalid extends Error {}
const fail = (reason: string): never => { throw new Invalid(reason); };

const object = (v: unknown, what: string): Raw =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : fail(`${what} must be an object`);
const text = (v: unknown, what: string, max: number = LIMITS.text): string =>
  typeof v === 'string' && v.length <= max ? v : fail(`${what} must be text up to ${max} characters`);
const name = (v: unknown, what: string): string => text(v, what).trim() || fail(`${what} is empty`);
const optional = (v: unknown, what: string): string | undefined => v === undefined || v === null || v === '' ? undefined : text(v, what);
const scalar = (v: unknown, what: string): string =>
  v === null || v === undefined ? '' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : text(v, what);
const number = (v: unknown, what: string): number => typeof v === 'number' && Number.isFinite(v) ? v : fail(`${what} must be a number`);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], what: string): T =>
  allowed.includes(v as T) ? v as T : fail(`unknown ${what}: ${String(v).slice(0, 40)}`);
const list = <T>(v: unknown, what: string, max: number, each: (item: unknown, index: number) => T, min = 1): T[] =>
  Array.isArray(v) && v.length >= min && v.length <= max ? v.map(each) : fail(`${what} needs ${min} to ${max} entries`);
const texts = (v: unknown, what: string, max: number) => v === undefined ? [] : list(v, what, max, (s) => text(s, what), 0);

interface Budget { blocks: number }

function parseBlock(value: unknown, budget: Budget, insideTabs: boolean): Block {
  const b = object(value, 'block');
  switch (b.type) {
    case 'markdown':
      return { type: 'markdown', text: text(b.text, 'text', LIMITS.long) };
    case 'metric':
      return { type: 'metric', items: list(b.items, 'items', 8, (v) => {
        const m = object(v, 'metric');
        return {
          label: name(m.label, 'label'), value: scalar(m.value, 'value'), delta: optional(m.delta, 'delta'), note: optional(m.note, 'note'),
          trend: m.trend === undefined ? undefined : oneOf(m.trend, ['up', 'down', 'flat'] as const, 'trend'),
          tone: m.tone === undefined || m.tone === 'neutral' ? undefined : oneOf(m.tone, ['good', 'bad'] as const, 'tone'),
        };
      }) };
    case 'progress':
      return { type: 'progress', items: list(b.items, 'items', 20, (v) => {
        const p = object(v, 'progress item');
        const max = p.max === undefined ? 100 : number(p.max, 'max');
        if (max <= 0) fail('max must be above 0');
        return { label: name(p.label, 'label'), value: number(p.value, 'value'), max, note: optional(p.note, 'note') };
      }) };
    case 'chart': {
      const labels = list(b.labels, 'labels', 50, (s) => scalar(s, 'label'));
      const series = list(b.series, 'series', 6, (v) => {
        const s = object(v, 'series');
        const values = list(s.values, 'values', 50, (n) => n === null ? null : number(n, 'value'));
        if (values.length !== labels.length) fail('each series needs one value per label');
        return { name: name(s.name, 'series name'), values };
      });
      return { type: 'chart', kind: oneOf(b.kind, ['bar', 'line'] as const, 'chart kind'), title: optional(b.title, 'title'), unit: optional(b.unit, 'unit'), labels, series };
    }
    case 'table': {
      const columns = list(b.columns, 'columns', 20, (s) => scalar(s, 'column'));
      const rows = list(b.rows, 'rows', 200, (row) => {
        const cells = list(row, 'row', columns.length, (c) => scalar(c, 'cell'), 0);
        return columns.map((_, i) => cells[i] ?? '');
      }, 0);
      return { type: 'table', title: optional(b.title, 'title'), columns, rows };
    }
    case 'comparison':
      return { type: 'comparison', title: optional(b.title, 'title'), options: list(b.options, 'options', 6, (v) => {
        const o = object(v, 'option');
        return { name: name(o.name, 'name'), summary: optional(o.summary, 'summary'), pros: texts(o.pros, 'pros', 10), cons: texts(o.cons, 'cons', 10), recommended: o.recommended === true };
      }, 2) };
    case 'timeline':
      return { type: 'timeline', title: optional(b.title, 'title'), items: list(b.items, 'items', 50, (v) => {
        const s = object(v, 'step');
        return {
          title: name(s.title, 'title'), time: optional(s.time, 'time'), detail: optional(s.detail, 'detail'),
          status: s.status === undefined ? 'pending' as const : oneOf(s.status, ['done', 'active', 'pending', 'blocked'] as const, 'status'),
        };
      }) };
    case 'checklist':
      return { type: 'checklist', title: optional(b.title, 'title'), items: list(b.items, 'items', 100, (v) => {
        const c = object(v, 'item');
        return { text: name(c.text, 'text'), done: c.done === true };
      }) };
    case 'diagram':
      return { type: 'diagram', mermaid: text(b.mermaid, 'mermaid', LIMITS.long) };
    case 'tabs': {
      if (insideTabs) fail('tabs cannot be nested');
      return { type: 'tabs', tabs: list(b.tabs, 'tabs', 8, (v) => {
        const tab = object(v, 'tab');
        return { label: name(tab.label, 'label'), blocks: list(tab.blocks, 'blocks', LIMITS.blocks, (inner) => parseSafe(inner, budget, true)) };
      }) };
    }
    case 'callout':
      return { type: 'callout', tone: oneOf(b.tone ?? 'info', ['info', 'success', 'warning', 'error'] as const, 'tone'), title: optional(b.title, 'title'), text: text(b.text, 'text', LIMITS.long) };
    case 'form': {
      const seen = new Set<string>();
      return { type: 'form', title: optional(b.title, 'title'), submit: optional(b.submit, 'submit'), fields: list(b.fields, 'fields', 12, (v) => {
        const f = object(v, 'field');
        const id = name(f.id, 'id');
        if (seen.has(id)) fail(`duplicate field id: ${id.slice(0, 40)}`);
        seen.add(id);
        const kind = oneOf(f.kind ?? 'text', ['text', 'textarea', 'number', 'select', 'checkbox'] as const, 'field kind');
        return {
          id, label: name(f.label, 'label'), kind, required: f.required === true,
          options: kind === 'select' ? list(f.options, 'options', 20, (s) => name(s, 'option')) : [],
          placeholder: optional(f.placeholder, 'placeholder'), initial: f.default === undefined ? undefined : scalar(f.default, 'default'),
        };
      }) };
    }
    case 'actions':
      return { type: 'actions', buttons: list(b.buttons, 'buttons', 8, (v) => {
        const a = object(v, 'button');
        // The only registered action. Anything else is refused, not guessed at.
        return { label: name(a.label, 'label'), action: oneOf(a.action, ['reply'] as const, 'action'), text: name(a.text, 'text'), primary: a.style === 'primary' };
      }) };
    default:
      return fail(`unknown block type: ${String(b.type).slice(0, 40)}`);
  }
}

function parseSafe(value: unknown, budget: Budget, insideTabs: boolean): Block {
  if (--budget.blocks < 0) throw new RangeError('too many blocks');
  try {
    return parseBlock(value, budget, insideTabs);
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    return { type: 'invalid', reason: error.message, raw: JSON.stringify(value, null, 2)?.slice(0, LIMITS.long) ?? '' };
  }
}

/** The blocks to draw, or null when the whole fence should stay a code block. */
export function parseRich(source: string): Block[] | null {
  if (!source || source.length > LIMITS.source) return null;
  try {
    const doc = JSON.parse(source) as Raw;
    if (!doc || doc.version !== 1 || !Array.isArray(doc.blocks) || doc.blocks.length === 0) return null;
    const budget = { blocks: LIMITS.blocks };
    return doc.blocks.map((block) => parseSafe(block, budget, false));
  } catch {
    return null;
  }
}
