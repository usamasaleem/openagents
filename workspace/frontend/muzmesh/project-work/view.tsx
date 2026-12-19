'use client';
import { useEffect, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  History,
  ListChecks,
  LockKeyhole,
  MessageCircle,
  Plus,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { useDirectory } from '../bots/directory';
import { BotIcon, JOB_COLORS } from '../bots/bot-icon';
import {
  active,
  missing,
  next,
  questions,
  ready,
  sameVersion,
  spec,
  stages,
  type Active,
  type Change,
  type Stage,
} from './model';
import { consumeRoute, useProjects, type Route } from './data';
import { Assistant } from './assistant';
import { ProjectChats } from './chats';
import { ProjectActivity, ProjectTasks, ShareOlderThreads } from './team-details';
import { useT } from '@/lib/i18n';
import { useOpenAgentsAuth } from '@/lib/openagents-auth-context';
import type { Project } from '../team/api';
import s from '../project-demo/room.module.css';
import c from './projects.module.css';

type Store = ReturnType<typeof useProjects>;
type Panel = 'work' | 'people' | 'history' | 'discussion' | 'tasks';
const tint = (id: Stage) => ({ '--glowColor': JOB_COLORS[spec[id].icon][1] }) as CSSProperties;
const when = (at: string) => new Date(at).toLocaleString();
const short = (email: string) => email.split('@')[0];

export function ProjectView() {
  const { workspace, currentUser } = useWorkspace();
  return (
    <Browser key={JSON.stringify([workspace?.workspaceId, currentUser.id, currentUser.isAuthenticated])} />
  );
}

function Browser() {
  const store = useProjects();
  const { data, signIn, busy, write, error, refresh, clearError } = store;
  const { viewMode } = useLayout();
  const t = useT();
  const auth = useOpenAgentsAuth();
  const [route, go] = useState<Route>({});
  useEffect(() => {
    if (viewMode !== 'ext:projects') return;
    const request = consumeRoute();
    if (request) go(request);
  }, [viewMode]);
  const current = data?.projects.find((p) => p.id === route.id);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [newBrief, setNewBrief] = useState('');
  const [existingDraft, setExistingDraft] = useState<{ id: string; text: string }>();
  useEffect(() => {
    if (route.brief !== undefined) setNewBrief(route.brief);
  }, [route]);
  const existing = current && !current.work;
  const brief = existing
    ? existingDraft?.id === current.id
      ? existingDraft.text
      : current.notes.slice(0, 4000)
    : newBrief;
  const setBrief = (text: string) =>
    existing ? setExistingDraft({ id: current.id, text }) : setNewBrief(text);
  return (
    <div id="mm-project" className={s.room}>
      <div className={s.wrap}>
        <div className={s.toolbar}>
          {route.id || route.brief !== undefined ? (
            <button onClick={() => go({})} className={c.back}>
              <ArrowLeft size={15} />
              Projects
            </button>
          ) : creating ? (
            <button onClick={() => setCreating(false)} className={c.back}>
              <ArrowLeft size={15} />
              Projects
            </button>
          ) : <span />}
          <button
            className={s.quiet}
            disabled={busy}
            onClick={() => {
              clearError();
              void refresh();
            }}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
        {error && (
          <p className={c.error} role="alert">
            {error}
          </p>
        )}
        {signIn && (
          <div className={s.intro}>
            <div>
              <h1>Projects</h1>
              <p>{t('projectTeam.signIn')}</p>
            </div>
            <button className={s.quiet} onClick={() => void auth.signIn()}>{t('projectTeam.signInBtn')}</button>
          </div>
        )}
        {!data && !error && !signIn && <p>Loading projects…</p>}
        {current && active(current) ? (
          <Room key={current.id} route={route} project={current} store={store} />
        ) : (
          data && (
            <>
              <div className={s.intro}>
                <div>
                  <h1>{existing ? current.name : 'Projects'}</h1>
                  <p>
                    One shared brief. Each department reviews its part.
                  </p>
                </div>
                {data.editable && !existing && !creating && data.projects.length > 0 && (
                  <button className={s.primary} onClick={() => setCreating(true)}>
                    <Plus size={16} />
                    New project
                  </button>
                )}
              </div>
              {!existing && !data.editable && !data.projects.length && (
                <p>No projects have been shared with you yet.</p>
              )}
              {data.editable && (existing ? current.role === 'owner' : creating || !data.projects.length) && (
                <form
                  className={s.sheet}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const id = existing
                      ? await write(current, { work: { stage: 'sales', op: 'start', text: brief.trim() } })
                      : await write(undefined, { name: name.trim(), brief: brief.trim() });
                    if (id) {
                      if (existing) setExistingDraft(undefined);
                      else {
                        setName('');
                        setNewBrief('');
                        setCreating(false);
                      }
                      go({ id });
                    }
                  }}
                >
                  <div className={c.formTop}>
                    <h2>{existing ? 'Add a launch workflow' : data.projects.length ? 'New project' : 'Start your first project'}</h2>
                    <span className={c.stack}>
                      {stages.map((id) => (
                        <BotIcon icon={spec[id].icon} key={id} size={30} />
                      ))}
                    </span>
                  </div>
                  <div className={c.fields}>
                    {!existing && (
                      <input
                        required
                        maxLength={100}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Project name"
                        aria-label="Project name"
                      />
                    )}
                    <textarea
                      required
                      maxLength={4000}
                      rows={3}
                      aria-label="Project brief"
                      value={brief}
                      onChange={(e) => setBrief(e.target.value)}
                      placeholder="What should the team deliver, for whom, and by when?"
                    />
                    <div className={c.formTop}>
                      <p>
                        {existing
                          ? 'All existing project members can see this brief.'
                          : 'Only you have access until you add people.'}{' '}
                        Bots run only when asked.
                      </p>
                      <button
                        className={s.primary}
                        disabled={busy || !brief.trim() || (!existing && !name.trim())}
                      >
                        <Plus size={16} />
                        {existing ? 'Start workflow' : 'Create project'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
              {!existing && !creating && data.projects.length > 0 && (
                <div className={c.list}>
                  {data.projects.map((p) => (
                    <button
                      key={p.id}
                      className={s.step}
                      style={tint(active(p) ? next(p, data.email) : 'launch')}
                      onClick={() => go({ id: p.id })}
                    >
                      <BotIcon icon={active(p) ? spec[next(p, data.email)].icon : 'planner'} size={34} />
                      <span>
                        <strong>{p.name}</strong>
                        <small>
                          {active(p)
                            ? p.work.steps.launch.approved
                              ? 'Signed off'
                              : stages.filter((id) => p.work.steps[id].approved).length +
                                ' of 5 approved · ' +
                                spec[next(p, data.email)].name
                            : p.role === 'owner'
                              ? 'Add a workflow'
                              : 'Open team details'}
                        </small>
                      </span>
                      <ChevronRight size={17} />
                    </button>
                  ))}
                </div>
              )}
              {existing && current.role !== 'owner' && <p>The project owner can start a workflow.</p>}
              {existing && (
                <div className={c.fields}>
                  <ProjectChats project={current} data={data} write={write} refresh={refresh} />
                  <ProjectTasks project={current} data={data} write={write} busy={busy} />
                  <Members project={current} store={store} />
                  <ProjectActivity project={current} />
                </div>
              )}
              {!existing && !creating && data.editable && <ShareOlderThreads reload={refresh} />}
            </>
          )
        )}
      </div>
    </div>
  );
}

function Room({ project: p, store, route }: { project: Active; store: Store; route: Route }) {
  const { data, busy, write, refresh } = store;
  const t = useT();
  const me = data!.email;
  const { steps, entries, brief } = p.work;
  const [stage, select] = useState<Stage>(route.stage || next(p, me));
  const [panel, setPanel] = useState<Panel>(route.discuss ? 'discussion' : 'work');
  const [drafts, setDrafts] = useState<Partial<Record<Stage, { text: string; version: number }>>>({});
  const [returnTo, setReturnTo] = useState<Stage>();
  const [feedback, setFeedback] = useState('');
  const step = steps[stage],
    item = spec[stage];
  const draft = drafts[stage];
  const text = draft?.text ?? step.text;
  const changed = text.trim() !== step.text;
  const reconfirm = stage === 'development' && sameVersion(p.work, stage) && !!step.text;
  const conflict = !!draft && draft.version !== step.version && changed;
  const allowed = p.role !== 'viewer' && me === step.owner && ready(p.work, stage);
  const waiting = missing(p.work, stage);
  const finished = steps.launch.approved;
  const editable = Object.keys(p.roles).filter((k) => p.roles[k] !== 'viewer');
  const inbox = questions(p.work, me);
  const discussion = entries.filter((e) => e.stage === stage && (e.op === 'comment' || e.op === 'return'));
  const go = (id: Stage, view: Panel = 'work') => {
    select(id);
    setPanel(view);
    setReturnTo(undefined);
    setFeedback('');
  };
  // Reopening the same assignment from Today must refocus it even when
  // the workspace kept Projects mounted and the user switched steps.
  useEffect(() => {
    if (route.stage) {
      select(route.stage);
      setPanel(route.discuss ? 'discussion' : 'work');
      setReturnTo(undefined);
      setFeedback('');
    }
  }, [route]);
  const save = (action: Omit<Change, 'stage'>) => write(p, { work: { ...action, stage } });
  const edit = (value: string) =>
    setDrafts({ ...drafts, [stage]: { text: value, version: draft?.version ?? step.version } });
  const clearDraft = () =>
    setDrafts((prev) => (prev[stage] === draft ? { ...prev, [stage]: undefined } : prev));
  const follow = next(p, me);
  const lastApproval = entries.filter((e) => e.stage === stage && e.op === 'approve').at(-1);

  return (
    <>
      <div className={s.intro}>
        <div className={c.title}>
          <h1>{p.name}</h1>
          <p className={c.output}>{brief}</p>
        </div>
        <button className={s.person} onClick={() => setPanel(panel === 'people' ? 'work' : 'people')}>
          <Users size={16} />
          {Object.keys(p.roles).length} · Project access
        </button>
      </div>
      <div className={s.layout}>
        <aside className={s.map}>
          <div className={s.mapTitle}>
            Team handoffs <span>{stages.filter((id) => steps[id].approved).length} of 5</span>
          </div>
          <div className={s.track}>
            {stages.map((id) => (
              <i key={id} style={tint(id)} data-done={steps[id].approved} />
            ))}
          </div>
          <div className={s.steps}>
            {stages.map((id) => {
              const a = steps[id];
              return (
                <div key={id}>
                  {id === 'marketing' && <div className={s.divider}>In parallel</div>}
                  {id === 'development' && <div className={s.divider}>Combine & review</div>}
                  <button
                    className={s.step}
                    onClick={() => go(id)}
                    style={tint(id)}
                    aria-pressed={id === stage}
                  >
                    <BotIcon icon={spec[id].icon} size={34} badge />
                    <span className={c.who}>
                      <strong>{spec[id].name}</strong>
                      <small>
                        {short(a.owner)}
                        {a.bot ? ' + ' + a.bot : ''}
                      </small>
                    </span>
                    {a.approved ? (
                      <CircleCheck size={17} className={s.green} />
                    ) : ready(p.work, id) ? (
                      <i className={s.dot} />
                    ) : (
                      <LockKeyhole size={15} />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
          <button className={s.historyBtn} onClick={() => setPanel('history')}>
            <History size={15} />
            Decision history
          </button>
          <button className={s.historyBtn} onClick={() => setPanel('tasks')}>
            <ListChecks size={15} />
            {t('projectTeam.tasksTab')} {p.tasks.length}
          </button>
          <ProjectChats project={p} data={data!} write={write} refresh={refresh} />
          {!!inbox.length && (
            <button className={s.inbox} onClick={() => go(inbox[0].stage, 'discussion')}>
              {inbox.length} to answer <ArrowRight size={14} />
            </button>
          )}
        </aside>
        <section className={s.sheet} style={tint(stage)}>
          <div className={s.sheetHeader}>
            <div className={s.byline}>
              <BotIcon size={24} icon={item.icon} />
              {step.bot || item.name} · {step.owner === me ? 'Your review' : short(step.owner) + ' reviews'}
            </div>
            <button className={s.quiet} onClick={() => setPanel(panel === 'work' ? 'discussion' : 'work')}>
              {panel === 'work' ? (
                <>
                  <MessageCircle size={15} />
                  Discussion {discussion.length}
                </>
              ) : (
                <>
                  <X size={15} />
                  Back to work
                </>
              )}
            </button>
          </div>
          {panel === 'people' ? (
            <Members project={p} store={store} />
          ) : panel === 'tasks' ? (
            <>
              <ProjectTasks project={p} data={data!} write={write} busy={busy} />
              <ProjectActivity project={p} />
            </>
          ) : panel === 'discussion' || panel === 'history' ? (
            <Discussion
              key={stage + panel}
              project={p}
              store={store}
              stage={stage}
              history={panel === 'history'}
            />
          ) : (
            <>
              <div className={s.heading}>
                <h2>{item.title}</h2>
                <span className={s.status} data-approved={step.approved}>
                  {step.approved
                    ? 'Approved'
                    : waiting.length
                      ? 'Waiting'
                      : step.feedback
                        ? 'Changes requested'
                        : step.version
                          ? 'Ready for review'
                          : stage === 'launch'
                            ? 'Ready for sign-off'
                            : 'Ready to start'}
                </span>
              </div>
              {p.role === 'owner' && !step.approved && (
                <Assignment
                  key={JSON.stringify([stage, step.owner, step.bot, editable])}
                  project={p}
                  stage={stage}
                  store={store}
                />
              )}
              {waiting.length > 0 ? (
                <div className={s.waiting}>
                  <LockKeyhole size={24} />
                  <h3>Waiting for {waiting.map((id) => spec[id].name).join(' and ')}</h3>
                  <p>Approved work will appear here for the next step.</p>
                  {item.needs.map((id) => (
                    <button key={id} onClick={() => go(id)}>
                      <BotIcon icon={spec[id].icon} size={26} />
                      {spec[id].title}
                      {steps[id].approved ? (
                        <Check size={16} className={s.green} />
                      ) : (
                        <ArrowRight size={16} />
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  {item.needs.map((id) => (
                    <details key={id} className={c.box} open={stage === 'launch'}>
                      <summary>
                        <Check size={15} className={s.green} />
                        {spec[id].title} · v{steps[id].version}
                      </summary>
                      <Output value={steps[id].text} />
                    </details>
                  ))}
                  {step.feedback && (
                    <div className={s.request}>
                      <strong>Changes requested</strong>
                      <p>{step.feedback}</p>
                    </div>
                  )}
                  {allowed && (
                    <Assistant
                      key={[stage, step.bot, ...item.needs.map((id) => steps[id].version)].join('-')}
                      project={p}
                      stage={stage}
                      insert={(reply) => edit([text, reply].filter(Boolean).join('\n\n'))}
                    />
                  )}
                  {allowed && stage !== 'launch' ? (
                    <div className={c.fields}>
                      <label htmlFor="deliverable">
                        {step.version ? 'Saved version ' + step.version : 'Your deliverable'}
                      </label>
                      <textarea
                        disabled={busy}
                        id="deliverable"
                        rows={6}
                        maxLength={12000}
                        value={text}
                        onChange={(e) => edit(e.target.value)}
                        placeholder={item.prompt + ' Paste text or a preview link.'}
                      />
                      {conflict && (
                        <div role="alert">
                          <p>A newer draft was saved. Copy your changes before loading it.</p>
                          <button className={s.quiet} onClick={clearDraft}>
                            Load latest
                          </button>
                        </div>
                      )}
                      {text.length > 12000 && <p>Shorten the draft to 12,000 characters.</p>}
                      {(changed || reconfirm) && (
                        <div className={s.actions}>
                          <button
                            className={s.primary}
                            disabled={busy || conflict || !text.trim() || text.length > 12000}
                            onClick={async () => {
                              if (await save({ op: 'save', text })) clearDraft();
                            }}
                          >
                            {changed ? 'Save draft' : 'Save reviewed version'}
                          </button>
                          {changed && (
                            <button className={s.quiet} onClick={clearDraft}>
                              Discard edits
                            </button>
                          )}
                        </div>
                      )}
                      {!changed && step.text && <Output value={step.text} linksOnly />}
                    </div>
                  ) : step.text ? (
                    <Output value={step.text} />
                  ) : null}
                  {step.approved && lastApproval && (
                    <p className={c.note}>
                      Approved by {lastApproval.actor} · {when(lastApproval.at)}
                    </p>
                  )}
                  <div className={s.footer}>
                    {finished ? (
                      <p>
                        <strong>Signed off.</strong> Nothing has been published.
                      </p>
                    ) : allowed ? (
                      returnTo ? (
                        <form
                          className={s.sendBack}
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (await save({ op: 'return', target: returnTo, text: feedback })) go(returnTo);
                          }}
                        >
                          <select
                            className={c.control}
                            aria-label="Send back to"
                            value={returnTo}
                            onChange={(e) => setReturnTo(e.target.value as Stage)}
                          >
                            {stages
                              .filter(
                                (k) =>
                                  ['design', 'marketing', 'development'].includes(k) && steps[k].approved,
                              )
                              .map((k) => (
                                <option key={k} value={k}>
                                  {spec[k].name}
                                </option>
                              ))}
                          </select>
                          <textarea
                            maxLength={2000}
                            required
                            placeholder="What needs to change?"
                            value={feedback}
                            onChange={(e) => setFeedback(e.target.value)}
                          />
                          <p>The page will need another review. Other approved inputs stay intact.</p>
                          <div className={s.actions}>
                            <button type="button" className={s.quiet} onClick={() => setReturnTo(undefined)}>
                              Cancel
                            </button>
                            <button className={s.primary} disabled={busy || !feedback.trim()}>
                              Send back
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <p>
                            {changed
                              ? 'Save this version before approval.'
                              : sameVersion(p.work, stage)
                                ? 'Save a revised version before approval.'
                                : stage === 'launch'
                                  ? 'Sign-off records approval only. Nothing goes live.'
                                  : 'Approving locks this version for the next reviewer.'}
                          </p>
                          <div className={s.actions}>
                            {(stage === 'development' || stage === 'launch') && (
                              <button
                                className={s.quiet}
                                disabled={busy || changed}
                                onClick={() => setReturnTo('marketing')}
                              >
                                Request changes
                              </button>
                            )}
                            <button
                              className={s.primary}
                              disabled={
                                busy ||
                                changed ||
                                sameVersion(p.work, stage) ||
                                (!step.text && stage !== 'launch')
                              }
                              onClick={() => save({ op: 'approve' })}
                            >
                              {stage === 'launch'
                                ? 'Sign off'
                                : stage === 'development'
                                  ? 'Send for sign-off'
                                  : 'Approve ' +
                                    (stage === 'design'
                                      ? 'visual'
                                      : stage === 'marketing'
                                        ? 'copy'
                                        : 'brief')}
                              <ArrowRight size={15} />
                            </button>
                          </div>
                        </>
                      )
                    ) : step.approved ? (
                      <button className={s.primary} onClick={() => go(follow)}>
                        Next · {spec[follow].name}
                        <ArrowRight size={15} />
                      </button>
                    ) : (
                      <p>{step.owner} owns this review.</p>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}

function Output({ value, linksOnly = false }: { value: string; linksOnly?: boolean }) {
  const links = [...new Set(value.match(/https?:\/\/[^\s<>"']+/gi) || [])];
  return (
    <>
      {!linksOnly && <p className={c.output}>{value}</p>}
      {links.map((url) => (
        <a key={url} href={url} className={c.link} target="_blank" rel="noopener noreferrer">
          Open preview · {url}
        </a>
      ))}
    </>
  );
}

type Props = { project: Active; store: Store };
function Members({ project: p, store: { busy, write } }: { project: Project; store: Store }) {
  const [member, setMember] = useState('');
  const [role, setRole] = useState('member');
  return (
    <div className={s.thread}>
      <h2>Project access</h2>
      <p>
        Everyone here can see the brief, drafts, decisions and discussion. Members can be assigned reviews.
        Bot permissions stay separate.
      </p>
      {Object.entries(p.roles).map(([email, r]) => (
        <div className={c.formTop} key={email}>
          <div className={c.who}>
            <strong>{email}</strong>
            <p>{r}</p>
          </div>
          {p.role === 'owner' && r !== 'owner' && (
            <button
              className={s.quiet}
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    'Remove ' + email + '? Their assignments and open questions will return to you.',
                  )
                )
                  void write(p, { member: email, role: 'remove' });
              }}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      {p.role === 'owner' && (
        <form
          className={c.fields}
          onSubmit={async (e) => {
            e.preventDefault();
            if (await write(p, { member, role })) setMember('');
          }}
        >
          <input
            type="email"
            required
            aria-label="Workspace member email"
            placeholder="Workspace member email"
            value={member}
            onChange={(e) => setMember(e.target.value)}
          />
          <select aria-label="Project role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="member">Member</option>
            <option value="viewer">Viewer</option>
          </select>
          <button disabled={busy} className={s.primary}>
            Save access
          </button>
        </form>
      )}
    </div>
  );
}

function Assignment({ project, stage, store: { busy, write } }: Props & { stage: Stage }) {
  const { roster, stateOf } = useDirectory();
  const step = project.work.steps[stage];
  const [email, assign] = useState(step.owner);
  const [bot, setBot] = useState(step.bot);
  return (
    <details className={c.box}>
      <summary>
        <Users size={15} />
        Assign reviewer and bot
      </summary>
      <div className={c.fields}>
                <select
          aria-label="Reviewer"
          disabled={stage === 'launch'}
          value={email}
          onChange={(e) => assign(e.target.value)}
        >
          {Object.entries(project.roles)
            .filter(([, r]) => r !== 'viewer')
            .map(([k]) => (
              <option key={k}>{k}</option>
            ))}
        </select>
        <select aria-label="Suggested bot" value={bot} onChange={(e) => setBot(e.target.value)}>
          <option value="">No preferred bot</option>
          {step.bot && !roster.some((a) => a.agentName === step.bot) && (
            <option value={step.bot}>{step.bot} · unavailable</option>
          )}
          {roster.map((a) => (
            <option key={a.agentName} value={a.agentName}>
              {a.agentName} · {stateOf(a)}
            </option>
          ))}
        </select>
        <p>Assigning a bot doesn’t send it the brief. The reviewer chooses what to share.</p>
        <button
          className={s.primary}
          disabled={busy || (bot === step.bot && email === step.owner)}
          onClick={() => write(project, { work: { op: 'assign', stage, email, bot } })}
        >
          Save assignment
        </button>
      </div>
    </details>
  );
}

function Discussion({
  project: p,
  store: { busy, write, data },
  stage,
  history,
}: Props & { stage: Stage; history: boolean }) {
  const items = p.work.entries.filter((e) =>
    history ? e.op !== 'comment' : e.stage === stage && (e.op === 'comment' || e.op === 'return'),
  );
  const labels = {
    assign: 'assigned',
    save: 'saved',
    approve: 'approved',
    return: 'requested changes to',
    start: 'started',
    comment: 'commented on',
    answer: 'answered',
  };
  const [message, setMessage] = useState('');
  const [to, ask] = useState('');
  return (
    <div className={s.thread}>
      <h2>{history ? 'Decision history' : spec[stage].title + ' discussion'}</h2>
      {!history && <p>Comments stay with this deliverable. They never start a bot.</p>}
      {!items.length && <p>{history ? 'No decisions yet.' : 'No comments yet.'}</p>}
      {items
        .slice()
        .reverse()
        .map((e) => (
          <div key={e.id} className={s.entry}>
            <span className={s.avatar}>{e.actor[0].toUpperCase()}</span>
            <div>
              <strong>{e.actor}</strong> {labels[e.op]} {spec[e.stage].title}
              {e.version ? ' · v' + e.version : ''}
              <small> · {when(e.at)}</small>
              {e.to && <p>For {e.to}</p>}
              <Output value={e.text} />
              {e.bot && <p>Bot · {e.bot}</p>}
              {e.answer ? (
                <div className={s.response}>
                  <strong>{e.to}</strong>
                  <p>{e.answer}</p>
                </div>
              ) : (
                e.to === data?.email &&
                p.role !== 'viewer' && (
                  <form
                    className={s.compose}
                    onSubmit={async (ev) => {
                      ev.preventDefault();
                      const text = String(new FormData(ev.currentTarget).get('answer') || '');
                      if (text.trim())
                        await write(p, { work: { stage, op: 'answer', question: e.id, text } });
                    }}
                  >
                    <input required maxLength={2000} name="answer" placeholder="Your reply" />
                    <button disabled={busy} className={s.primary}>
                      Reply
                    </button>
                  </form>
                )
              )}
            </div>
          </div>
        ))}
      {!history && p.role !== 'viewer' && (
        <form
          className={c.fields}
          onSubmit={async (e) => {
            e.preventDefault();
            if (await write(p, { work: { stage, op: 'comment', text: message, email: to } })) {
              setMessage('');
              ask('');
            }
          }}
        >
                    <select aria-label="Ask someone" value={to} onChange={(e) => ask(e.target.value)}>
            <option value="">Comment</option>
            {Object.entries(p.roles)
              .filter(([k, r]) => k !== data?.email && r !== 'viewer')
              .map(([k]) => (
                <option value={k} key={k}>
                  Ask {k}
                </option>
              ))}
          </select>
          <textarea
            value={message}
            maxLength={2000}
            rows={2}
            placeholder={to ? 'Ask a question' : 'Add a comment'}
            onChange={(e) => setMessage(e.target.value)}
          />
          <button className={s.primary} disabled={busy || !message.trim()}>
            {to ? 'Ask question' : 'Post comment'}
          </button>
        </form>
      )}
    </div>
  );
}
