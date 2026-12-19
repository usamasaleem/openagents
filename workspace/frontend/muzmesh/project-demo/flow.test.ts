import { describe, expect, it } from 'vitest';
import { headline, output, pending, start, update, type Project, type Stage } from './flow';

function approve(project: Project, ...stages: Stage[]) {
  return stages.reduce((p, stage) => update(p, { type: 'approve', stage, actor: stage }), project);
}

describe('team project demo', () => {
  it('starts with an approved brief and can replay from a clean Sales decision', () => {
    const initial = start(false);
    expect(initial.done).toEqual([]);
    expect(initial.entries.some(entry => entry.kind === 'approval')).toBe(false);
    expect(approve(initial, 'design', 'marketing', 'development', 'launch')).toBe(initial);
    expect(approve(initial, 'sales')).toEqual(start());
    expect(initial.done).toEqual([]);
  });

  it.each(['design', 'marketing'] as const)('allows %s first but requires both approvals before building', first => {
    const other = first === 'design' ? 'marketing' : 'design';
    const partial = approve(start(), first);
    expect(pending(partial, 'development')).toEqual([other]);
    expect(approve(partial, 'development', 'launch')).toBe(partial);
    const ready = approve(partial, other);
    expect(pending(ready, 'development')).toEqual([]);
    expect(approve(ready, 'launch')).toBe(ready);
    expect(approve(ready, 'development', 'launch').done).toEqual(['sales', first, other, 'development', 'launch']);
  });

  it('rejects changes by other owners, edits to locked work and repeated approvals', () => {
    const project = start();
    expect(update(project, { type: 'approve', stage: 'design', actor: 'marketing' })).toBe(project);
    expect(update(project, { type: 'choose', stage: 'design', actor: 'launch', index: 1 })).toBe(project);
    expect(update(project, { type: 'choose', stage: 'sales', actor: 'sales', index: 1 })).toBe(project);
    expect(approve(project, 'sales')).toBe(project);
  });

  it('uses the selected audience in the actual copy and records the accepted choices', () => {
    const brief = approve(update(start(false), { type: 'choose', stage: 'sales', actor: 'sales', index: 1 }), 'sales');
    const copy = update(brief, { type: 'choose', stage: 'marketing', actor: 'marketing', index: 1 });
    expect(headline(copy)).toBe('One hour. One launch plan.');
    expect(approve(copy, 'marketing').entries.filter(e => e.kind === 'approval').map(e => e.text))
      .toEqual(['Startup founders', headline(copy)]);
  });

  it('keeps a teammate comment on the selected item without advancing it', () => {
    const project = start();
    const message = { type: 'comment', actor: 'sales', stage: 'design' } as const;
    expect(update(project, { ...message, text: '   ' })).toBe(project);
    const commented = update(project, { ...message, text: '  Can we try Ripple?  ' });
    expect(commented.entries.at(-1)).toEqual({
      kind: 'comment', author: 'sales', stage: 'design', text: 'Can we try Ripple?',
    });
    expect(commented.done).toEqual(project.done);
    expect(commented.choices).toEqual(project.choices);
  });

  it('limits revision requests to active reviewers and requires feedback', () => {
    const inputs = approve(start(), 'design', 'marketing');
    const change = { type: 'revise', actor: 'development', stage: 'marketing', text: 'Shorter please' } as const;
    expect(update(inputs, { ...change, actor: 'sales' })).toBe(inputs);
    expect(update(inputs, { ...change, actor: 'launch' })).toBe(inputs);
    expect(update(inputs, { ...change, stage: 'sales' })).toBe(inputs);
    expect(update(inputs, { ...change, text: '  ' })).toBe(inputs);
    expect(update(inputs, change).done).toEqual(['sales', 'design']);
  });

  it('prevents Development requesting changes after handing off to the project lead', () => {
    const built = approve(start(), 'marketing', 'design', 'development');
    expect(update(built, { type: 'revise', actor: 'development', stage: 'marketing', text: 'Try another headline' })).toBe(built);
  });

  it('requires an actual change after a revision request, even if the owner toggles back', () => {
    const inputs = approve(start(), 'marketing', 'design');
    const revised = update(inputs, { type: 'revise', actor: 'development', stage: 'design', text: 'Try Ripple' });
    expect(approve(revised, 'design')).toBe(revised);
    const change = { type: 'choose', actor: 'design', stage: 'design' } as const;
    const toggled = update(revised, { ...change, index: 1 });
    const original = update(toggled, { ...change, index: 0 });
    expect(approve(original, 'design')).toBe(original);
  });

  it('reopens only the affected branch, preserves history and requires another build approval', () => {
    const built = approve(start(), 'marketing', 'design', 'development');
    const change = { type: 'revise', actor: 'launch', stage: 'design', text: 'Switch to Ripple' } as const;
    const revised = update(built, change);
    expect(revised.done).toEqual(['sales', 'marketing']);
    expect(revised.entries.at(-1)).toEqual({
      kind: 'revision', author: 'launch', stage: 'design', text: change.text,
    });
    const newDesign = approve(update(revised, { type: 'choose', actor: 'design', stage: 'design', index: 1 }), 'design');
    expect(approve(newDesign, 'launch')).toBe(newDesign);
    const signed = approve(newDesign, 'development', 'launch');
    expect(signed.entries.filter(e => e.kind === 'approval' && e.stage === 'design').map(e => e.text))
      .toEqual(['Orbit', 'Ripple']);
    expect(signed.entries.at(-1)?.text).toEqual(output(signed, 'launch'));
    expect(update(signed, change)).toBe(signed);
    expect(approve(signed, 'launch')).toBe(signed);
  });
});

it('routes questions to a single person without blocking a parallel approval', () => {
  const asked = update(start(), { type: 'comment', actor: 'design', stage: 'design', to: 'sales', text: 'Seats?' });
  const index = asked.entries.length - 1;
  const advance = approve(asked, 'marketing');
  const answer = { type: 'answer', stage: 'design', index, text: '80' } as const;
  expect(update(advance, { ...answer, actor: 'launch' })).toBe(advance);
  const replied = update(advance, { ...answer, actor: 'sales' });
  expect(replied.entries[index].answer).toBe('80');
  expect(replied.done).toEqual(['sales', 'marketing']);
  expect(update(replied, { ...answer, actor: 'sales' })).toBe(replied);
});
