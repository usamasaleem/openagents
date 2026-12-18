import type { Project } from '../team/api';
import type { JobIcon } from '../bots/jobs';

export const stages = ['sales', 'marketing', 'design', 'development', 'launch'] as const;
export type Stage = (typeof stages)[number];
type Spec = { name: string; title: string; icon: JobIcon; needs: Stage[]; prompt: string };
export const spec: Record<Stage, Spec> = {
  sales: {
    name: 'Sales',
    title: 'Audience brief',
    icon: 'sales',
    needs: [],
    prompt: 'Define the target audience, the offer, and the action we want them to take.',
  },
  marketing: {
    name: 'Marketing',
    title: 'Page copy',
    icon: 'marketer',
    needs: ['sales'],
    prompt: 'Write the headline, supporting copy and call to action for this audience.',
  },
  design: {
    name: 'Design',
    title: 'Key visual',
    icon: 'designer',
    needs: ['sales'],
    prompt: 'Create a key visual for the audience and provide a preview link and usage notes.',
  },
  development: {
    name: 'Development',
    title: 'Registration page',
    icon: 'builder',
    needs: ['marketing', 'design'],
    prompt:
      'Assemble the approved copy and visual into a page. Provide a private preview and check desktop and mobile.',
  },
  launch: {
    name: 'Project lead',
    title: 'Final sign-off',
    icon: 'reviewer',
    needs: ['development'],
    prompt: 'Check the page against the brief and approved work. List any issues for a human to review.',
  },
};
export type Change = {
  stage: Stage;
  op: 'start' | 'assign' | 'save' | 'approve' | 'return' | 'comment' | 'answer';
  email?: string;
  bot?: string;
  text?: string;
  target?: Stage;
  question?: string;
};
export type Entry = {
  op: Change['op'];
  id: string;
  stage: Stage;
  actor: string;
  at: string;
  text: string;
  version?: number;
  to?: string;
  answer?: string;
  answeredAt?: string;
  bot?: string;
};
export type Work = {
  brief: string;
  steps: Record<
    Stage,
    {
      owner: string;
      bot: string;
      text: string;
      feedback: string;
      approved: boolean;
      reviewVersion?: number;
      version: number;
    }
  >;
  entries: Entry[];
};
export type Active = Project & { work: Work };
export const active = (project: Project): project is Active => !!project.work;
export const missing = (work: Work, stage: Stage) => spec[stage].needs.filter((k) => !work.steps[k].approved);
export const ready = (work: Work, stage: Stage) =>
  !work.steps[stage].approved && !missing(work, stage).length;
export const questions = (work: Work, email: string) =>
  work.entries.filter((e) => e.to === email && !e.answer);
export const myTurn = (p: Active, email: string) =>
  p.role === 'viewer'
    ? undefined
    : stages.find((id) => p.work.steps[id].owner === email && ready(p.work, id));
export const next = (p: Active, email: string) =>
  myTurn(p, email) || stages.find((k) => ready(p.work, k)) || 'launch';
export const sameVersion = (w: Work, id: Stage) =>
  id === 'development'
    ? w.steps.development.reviewVersion === w.steps.development.version
    : (id === 'marketing' || id === 'design') &&
      !!w.steps[id].feedback &&
      w.entries.filter((e) => e.stage === id && e.op === 'approve').at(-1)?.text === w.steps[id].text;
export function botBrief(project: Active, id: Stage) {
  const { steps, brief } = project.work;
  return [
    project.name + ' — ' + spec[id].title,
    brief,
    ...stages
      .filter((k) => steps[k].approved && (spec[id].needs.includes(k) || id === 'launch' || k === 'sales'))
      .map((k) => 'Approved ' + spec[k].title + '\n' + steps[k].text),
    steps[id].feedback && 'Requested changes\n' + steps[id].feedback,
    steps[id].text && 'Current draft\n' + steps[id].text,
    spec[id].prompt,
    'Return a draft for review. Do not publish, contact anyone or make external changes.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

// Guest projects are device-only. Never promote these to shared data implicitly.
export const guest = 'You';
export function localProject(name: string, brief: string): Active {
  return {
    id: crypto.randomUUID(),
    name,
    revision: 1,
    role: 'owner',
    roles: { [guest]: 'owner' },
    notes: '',
    tasks: [],
    threads: [],
    activity: [],
    work: {
      brief,
      entries: [],
      steps: Object.fromEntries(
        stages.map((k) => [
          k,
          { owner: guest, bot: '', text: '', approved: false, feedback: '', version: 0 },
        ]),
      ) as Work['steps'],
    },
  };
}

export function localChange(original: Active, change: Change): Active {
  const p = structuredClone(original);
  const { stage, op, target } = change;
  const { steps, entries } = p.work;
  const step = steps[stage];
  const text = change.text?.trim() || '';
  const event: Entry = {
    op,
    stage,
    text,
    actor: guest,
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
  };
  if (op === 'comment' && text && !change.email) {
    // Local notes never address a teammate.
  } else if (op === 'assign' && !step.approved) {
    step.bot = change.bot || '';
    event.bot = step.bot;
    event.text = guest;
  } else if (!ready(p.work, stage)) {
    throw new Error('Locked');
  } else if (
    op === 'return' &&
    target &&
    steps[target].approved &&
    text &&
    (stage === 'launch' || stage === 'development') &&
    ['marketing', 'design', 'development'].includes(target)
  ) {
    steps.development.reviewVersion = steps.development.version;
    steps[target].approved = false;
    steps[target].feedback = text;
    if (target !== 'development') {
      steps.development.approved = false;
      steps.development.feedback = 'Review the updated ' + target + ' input.';
    }
    event.stage = target;
  } else if (op === 'approve' && (step.text || stage === 'launch') && !sameVersion(p.work, stage)) {
    step.approved = true;
    step.feedback = '';
    event.text = step.text || 'Signed off';
    event.version = step.version;
  } else if (op === 'save' && stage !== 'launch' && text) {
    step.text = text;
    event.version = ++step.version;
  } else throw new Error('Invalid change');
  entries.push(event);
  p.revision++;
  return p;
}
