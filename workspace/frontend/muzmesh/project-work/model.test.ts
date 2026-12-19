import { describe, expect, it } from 'vitest';
import {
  botBrief,
  guest,
  localChange,
  localProject,
  missing,
  myTurn,
  next,
  questions,
  ready,
  type Active,
  type Stage,
} from './model';

const preview = 'https://preview.example.test/relay';
const create = () => localProject('Relay Live', 'Fill 80 workshop seats.');
const save = (p: Active, stage: Stage, text: string) => localChange(p, { op: 'save', stage, text });
const approve = (p: Active, stage: Stage) => localChange(p, { op: 'approve', stage });
const deliver = (p: Active, stage: Stage, text: string) => approve(save(p, stage, text), stage);
const parallel = () => deliver(create(), 'sales', 'Creative teams');
const readyToBuild = () => deliver(deliver(parallel(), 'marketing', 'Join us'), 'design', 'Orbit');

describe('guest launch workflow', () => {
  it('requires a saved brief and locks approved work against edits and duplicate approvals', () => {
    const p = create();
    expect(next(p, guest)).toBe('sales');
    expect(() => approve(p, 'sales')).toThrow();
    expect(() => save(p, 'sales', '   ')).toThrow();
    expect(() => save(p, 'marketing', 'Too early')).toThrow();
    const approved = deliver(p, 'sales', 'Founders');
    expect(() => approve(approved, 'sales')).toThrow();
    expect(() => save(approved, 'sales', 'Changed')).toThrow();
    expect(approved.revision).toBe(3);
    expect(p.work.entries).toEqual([]);
  });

  it.each(['marketing', 'design'] as const)('accepts %s first and waits for the other branch', (first) => {
    const other = first === 'design' ? 'marketing' : 'design';
    const one = deliver(parallel(), first, 'First output');
    expect(missing(one.work, 'development')).toEqual([other]);
    expect(() => save(one, 'development', preview)).toThrow();
    expect(() => approve(one, 'launch')).toThrow();
    const both = deliver(one, other, 'Second output');
    expect(ready(both.work, 'development')).toBe(true);
    expect(next(both, guest)).toBe('development');
  });

  it('reopens only the rejected input, preserves history and requires a fresh build version', () => {
    const built = deliver(readyToBuild(), 'development', preview);
    const returned = localChange(built, {
      op: 'return',
      stage: 'launch',
      target: 'design',
      text: 'Use Ripple',
    });
    expect(returned.work.steps.marketing.approved).toBe(true);
    expect(returned.work.steps.development.approved).toBe(false);
    expect(myTurn(returned, guest)).toBe('design');
    expect(() => approve(returned, 'design')).toThrow();
    expect(() => approve(save(returned, 'design', 'Orbit'), 'design')).toThrow();
    const revised = deliver(returned, 'design', 'Ripple');
    expect(() => approve(revised, 'launch')).toThrow();
    expect(() => approve(revised, 'development')).toThrow();
    const signed = approve(deliver(revised, 'development', preview), 'launch');
    expect(signed.work.steps.development.version).toBe(2);
    expect(signed.work.entries.slice(0, built.work.entries.length)).toEqual(built.work.entries);
    expect(
      signed.work.entries.filter((e) => e.stage === 'design' && e.op === 'approve').map((e) => e.text),
    ).toEqual(['Orbit', 'Ripple']);
    expect(myTurn(signed, guest)).toBeUndefined();
    expect(() => approve(signed, 'launch')).toThrow();
    expect(() =>
      localChange(signed, { op: 'return', stage: 'launch', target: 'design', text: 'Undo' }),
    ).toThrow();
  });

  it('keeps guest discussion local without advancing work or addressing teammates', () => {
    const p = parallel();
    const comment = { op: 'comment', stage: 'design', text: 'Consider a green variant' } as const;
    const updated = localChange(p, comment);
    expect(updated.work.steps).toEqual(p.work.steps);
    expect(updated.work.entries.at(-1)).toMatchObject({ actor: guest, ...comment });
    expect(() => localChange(p, { ...comment, email: 'mia@example.test' })).toThrow();
  });

  it('invalidates an unapproved page draft when Development returns the copy', () => {
    const draft = save(readyToBuild(), 'development', preview);
    const returned = localChange(draft, {
      op: 'return',
      stage: 'development',
      target: 'marketing',
      text: 'Shorten',
    });
    const revised = deliver(returned, 'marketing', 'Join');
    expect(() => approve(revised, 'development')).toThrow();
    expect(deliver(revised, 'development', preview).work.steps.development.approved).toBe(true);
  });
});

describe('project context and routing', () => {
  it('limits the bot brief to relevant inputs and excludes private notes and sibling work', () => {
    const p = deliver(parallel(), 'marketing', 'Join us');
    const draft = save(
      localChange(p, { op: 'comment', stage: 'design', text: 'Private note' }),
      'design',
      'Orbit',
    );
    const prompt = botBrief(draft, 'design');
    expect(prompt).toContain('Fill 80 workshop seats.');
    expect(prompt).toContain('Creative teams');
    expect(prompt).toContain('Orbit');
    expect(prompt).not.toContain('Private note');
    expect(prompt).not.toContain('Join us');
    const built = approve(draft, 'design');
    expect(botBrief(built, 'development')).toContain('Join us');
    expect(botBrief(built, 'development')).toContain('Orbit');
    const sentBack = localChange(built, {
      op: 'return',
      stage: 'development',
      target: 'design',
      text: 'Make it teal',
    });
    expect(botBrief(sentBack, 'design')).toContain('Make it teal');
    expect(botBrief(sentBack, 'development')).not.toContain('Orbit');
  });

  it('prioritizes the signed-in reviewer and routes only unanswered questions to the recipient', () => {
    const p = parallel();
    const email = 'mia@example.test';
    p.work.steps.design.owner = email;
    expect(next(p, email)).toBe('design');
    expect(myTurn({ ...p, role: 'viewer' }, email)).toBeUndefined();
    expect(myTurn(p, 'other@example.test')).toBeUndefined();
    const q = {
      id: '1',
      actor: guest,
      op: 'comment',
      stage: 'design',
      text: 'What size?',
      to: email,
      at: '2026-12-18',
    } as const;
    p.work.entries.push(q, { ...q, id: '2', answer: 'Large' }, { ...q, id: '3', to: guest });
    expect(questions(p.work, email)).toEqual([q]);
  });
});
