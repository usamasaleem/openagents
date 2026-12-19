import type { JobIcon } from '../bots/jobs';

export const stages = ['sales', 'marketing', 'design', 'development', 'launch'] as const;
export type Stage = typeof stages[number];

interface Step {
  dept: string;
  owner: string;
  bot: string;
  icon: JobIcon;
  title: string;
  action: string;
  needs: Stage[];
  note: string;
}

export const plan: Record<Stage, Step> = {
  sales: {
    dept: 'Sales', owner: 'Kai', bot: 'Scout', icon: 'sales', title: 'Audience brief',
    action: 'Share brief', needs: [],
    note: 'I grouped the signup requests by role. Pick the audience before the writer and designer get started.',
  },
  marketing: {
    dept: 'Marketing', owner: 'Mina', bot: 'Writer', icon: 'marketer', title: 'Page copy',
    action: 'Approve copy', needs: ['sales'],
    note: 'Both options use the approved audience. The first leads with the outcome. The second leads with the time commitment.',
  },
  design: {
    dept: 'Design', owner: 'Noor', bot: 'Designer', icon: 'designer', title: 'Key visual',
    action: 'Approve visual', needs: ['sales'],
    note: 'I made two directions for the same brief. Both leave the left side clear for the headline.',
  },
  development: {
    dept: 'Development', owner: 'Leo', bot: 'Builder', icon: 'builder', title: 'Registration page',
    action: 'Send for sign-off', needs: ['marketing', 'design'],
    note: 'I combined the approved copy and artwork. Check both page sizes before you hand it to Maya.',
  },
  launch: {
    dept: 'Project lead', owner: 'Maya', bot: 'Reviewer', icon: 'reviewer', title: 'Final sign-off',
    action: 'Sign off', needs: ['development'],
    note: 'The page uses the chosen headline and artwork. Sign-off ends this demo. Publishing is a separate decision.',
  },
};

export interface Entry {
  stage: Stage;
  author: Stage;
  kind: 'comment' | 'approval' | 'revision';
  text: string;
  to?: Stage;
  answer?: string;
}
export interface Project {
  done: Stage[];
  choices: Record<Stage, number>;
  entries: Entry[];
}

export function pending(project: Project, stage: Stage) {
  return plan[stage].needs.filter(id => !project.done.includes(id));
}

export function headline(project: Project) {
  const studio = project.choices.sales === 0;
  return project.choices.marketing === 0
    ? (studio ? 'Turn a brief into a campaign.' : 'Turn your idea into a launch.')
    : (studio ? 'One hour. One campaign.' : 'One hour. One launch plan.');
}

export function output(project: Project, stage: Stage) {
  switch (stage) {
    case 'sales': return project.choices.sales === 0 ? 'Creative teams' : 'Startup founders';
    case 'marketing': return headline(project);
    case 'design': return project.choices.design === 0 ? 'Orbit' : 'Ripple';
    case 'development': return 'Desktop and mobile preview';
    case 'launch': return 'Approved for release · Nothing published';
  }
}

export type Change =
  | { type: 'choose'; stage: Stage; actor: Stage; index: 0 | 1 }
  | { type: 'approve'; stage: Stage; actor: Stage }
  | { type: 'comment'; stage: Stage; actor: Stage; text: string; to?: Stage }
  | { type: 'answer'; actor: Stage; stage: Stage; index: number; text: string }
  | { type: 'revise'; stage: Stage; actor: Stage; text: string };

// Simulated roles illustrate the workflow only. No network or real permissions.
export function update(project: Project, change: Change): Project {
  const { stage, actor } = change;
  const log = (kind: Entry['kind'], text: string) =>
    [...project.entries, { kind, stage, author: actor, text }];
  if (change.type === 'answer') {
    const entry = project.entries[change.index];
    if (!entry || entry.to !== actor || entry.stage !== stage || entry.answer || !change.text.trim()) return project;
    const entries = project.entries.map((item, i) => i === change.index ? { ...item, answer: change.text.trim() } : item);
    return { ...project, entries };
  }
  if (change.type === 'comment') {
    if (change.to && change.to !== actor && change.text.trim()) {
      const question: Entry = { author: actor, stage, kind: 'comment', to: change.to, text: change.text.trim() };
      return { ...project, entries: [...project.entries, question] };
    }
    return change.text.trim() ? { ...project, entries: log('comment', change.text.trim()) } : project;
  }
  if (change.type === 'revise') {
    if (!change.text.trim() || project.done.includes(actor) || !project.done.includes(stage) || project.done.includes('launch')
      || !(['development', 'launch'] as Stage[]).includes(actor)
      || !(['marketing', 'design'] as Stage[]).includes(stage)
      || pending(project, actor).length) return project;
    // Retain the independent sibling approval. A changed input invalidates the build.
    return { ...project, done: project.done.filter(id => id !== stage && id !== 'development'),
      entries: log('revision', change.text.trim()) };
  }
  if (actor !== stage || project.done.includes(stage) || pending(project, stage).length) return project;
  if (change.type === 'choose') {
    return { ...project, choices: { ...project.choices, [stage]: change.index } };
  }
  if (requiresAlternative(project, stage)) return project;
  return { ...project, done: [...project.done, stage], entries: log('approval', output(project, stage)) };
}

export function requiresAlternative(project: Project, stage: Stage) {
  if (stage !== 'marketing' && stage !== 'design') return false;
  const last = project.entries.filter(e => e.stage === stage && e.kind === 'approval').at(-1);
  return !project.done.includes(stage) && last?.text === output(project, stage);
}

export function start(inProgress = true): Project {
  const project: Project = {
    done: [], choices: { sales: 0, marketing: 0, design: 0, development: 0, launch: 0 },
    entries: [
      { stage: 'sales', author: 'launch', kind: 'comment', text: 'We have 80 seats. Keep the invitation focused on one audience.' },
      { stage: 'design', author: 'marketing', to: 'design', kind: 'comment', text: 'Can we keep room on the left for two lines of copy?' },
    ],
  };
  return inProgress ? update(project, { type: 'approve', actor: 'sales', stage: 'sales' }) : project;
}
