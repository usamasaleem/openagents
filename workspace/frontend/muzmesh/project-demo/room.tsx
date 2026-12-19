'use client';

import { useReducer, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight, ArrowUp, Check, ChevronDown, CircleCheck, History, LockKeyhole,
  MessageCircle, Monitor, RotateCcw, Smartphone, X } from 'lucide-react';
import { BotIcon, JOB_COLORS } from '../bots/bot-icon';
import { headline, output, pending, plan, requiresAlternative, stages, start, update, type Project, type Stage } from './flow';
import { Poster } from './artwork';
import s from './room.module.css';

const tint = (id: Stage) => ({ '--glowColor': JOB_COLORS[plan[id].icon][1] }) as CSSProperties;
const initials = (id: Stage) => <span className={s.avatar} style={tint(id)}>{plan[id].owner[0]}</span>;
const handoff: Record<Stage, string> = {
  sales: 'Writer and Designer get the same audience brief and can start together.',
  design: 'Builder needs both your visual and Mina’s copy to assemble the page.',
  marketing: 'Builder needs both your copy and Noor’s visual to assemble the page.',
  development: 'Maya receives one preview with both department approvals.',
  launch: 'This records a decision in the demo only. Nothing goes live.',
};

function status(project: Project, id: Stage) {
  if (project.done.includes(id)) return 'Approved';
  const missing = pending(project, id);
  if (missing.length) return 'Waiting on ' + missing.map(k => plan[k].dept).join(' + ');
  return project.entries.some(e => e.stage === id && e.kind === 'revision') ? 'Changes requested' : 'Ready for review';
}

export function ProjectDemo() {
  const [project, dispatch] = useReducer((p: Project, a: Parameters<typeof update>[1] | { type: 'restart' }) =>
    a.type === 'restart' ? start(false) : update(p, a), true, start);
  const [actor, setActor] = useState<Stage>('design');
  const [focus, setFocus] = useState<Stage>('design');
  const [phone, setPhone] = useState(false);
  const [panel, setPanel] = useState<'work' | 'discussion' | 'history'>('work');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = actor + "/" + focus;
  const [ask, setAsk] = useState<Stage | ''>('');
  const questions = (id: Stage) => project.entries.filter(e => e.to === id && !e.answer);
  const inbox = questions(actor);
  const [revision, setRevision] = useState<'marketing' | 'design' | null>(null);
  const [feedback, setFeedback] = useState('');
  const reset = useRef<HTMLDialogElement>(null);
  const step = plan[focus];
  const done = project.done.includes(focus);
  const missing = pending(project, focus);
  const complete = project.done.includes('launch');
  const next = stages.find(id => !project.done.includes(id) && !pending(project, id).length);
  const ownTurn = actor === focus && !done && !missing.length;
  const page = focus === 'development' || focus === 'launch';
  const messages = project.entries.filter(e => e.stage === focus && e.kind !== 'approval');
  const lastRevision = messages.filter(e => e.kind === 'revision').at(-1);
  const mustChange = requiresAlternative(project, focus);
  const target = !done && !missing.length ? focus : next;
  const pick = (index: 0 | 1) => dispatch({ type: 'choose', actor, stage: focus, index });

  function show(id: Stage, switchRole = false) {
    if (switchRole) setActor(id);
    setAsk('');
    setFocus(id);
    setPanel('work');
    setRevision(null);
    setFeedback('');
    setPhone(false);
  }

  return <div className={s.room} id="mm-project">
    <div className={s.wrap}>
      <div className={s.toolbar}>
        <span className={s.demo}>Interactive demo</span>
        <span className={s.info}>Sample team · No live actions</span>
        <button className={s.quiet} onClick={() => reset.current?.showModal()}><RotateCcw size={14}/>Start over</button>
      </div>
      <div className={s.intro}>
        <div>
          <h1>Relay Live</h1>
          <p>Build a registration page for an 80-seat online workshop.</p>
        </div>
        <label className={s.person}>
          {initials(actor)}
          <span><small>Viewing as</small>{plan[actor].owner} · {plan[actor].dept}</span><ChevronDown size={16}/>
          <select aria-label="View as teammate" value={actor} onChange={e => show(e.target.value as Stage, true)}>
            {stages.map(id => <option key={id} value={id}>{plan[id].owner} · {plan[id].dept}{questions(id).length ? ' · ' + questions(id).length + ' to answer' : ''}</option>)}
          </select>
        </label>
      </div>
      <div className={s.layout}>
        <aside className={s.map}>
          <div className={s.mapTitle}>Team handoffs <span>{project.done.length} of 5</span></div>
          <div className={s.track}>{stages.map(id => <i key={id} style={tint(id)} data-done={project.done.includes(id)} />)}</div>
          <div className={s.steps}>
            {stages.map(id => {
              const item = plan[id];
              const blocked = !!pending(project, id).length;
              const approved = project.done.includes(id);
              return <div key={id}>
                {id === 'marketing' && <div className={s.divider}>In parallel</div>}
                {id === 'development' && <div className={s.divider}>Combine & review</div>}
                <button className={s.step} style={tint(id)} aria-pressed={focus === id} onClick={() => show(id)}>
                  <BotIcon icon={item.icon} size={34} badge state={!approved && !blocked ? 'needs-yes' : undefined} />
                  <span><strong>{item.dept}</strong><small>{item.owner} + {item.bot}</small></span>
                  {approved ? <CircleCheck size={17} className={s.green}/> : blocked ? <LockKeyhole size={15}/> : <i className={s.dot}/>}
                  <span className={s.sr}>{status(project, id)}</span>
                </button>
              </div>;
            })}
          </div>
          <button className={s.historyBtn} aria-pressed={panel === 'history'} onClick={() => setPanel(panel === 'history' ? 'work' : 'history')}>
            <History size={16}/>Decision history
          </button>
          {!!inbox.length && <button className={s.inbox} onClick={() => {
            show(inbox[0].stage);
            setPanel('discussion');
          }}><MessageCircle size={15}/>{inbox.length === 1 ? plan[inbox[0].author].owner + ' asked you' : inbox.length + ' questions for you'}<ArrowRight size={14}/></button>}
        </aside>

        <section className={s.sheet} style={tint(focus)} aria-label="Selected work">
          <div className={s.sheetHeader}>
            <div className={s.byline}><BotIcon icon={step.icon} size={24}/>{step.bot} <span>·</span> {step.owner} reviews</div>
            <button className={s.quiet} aria-pressed={panel === 'discussion'} onClick={() => setPanel(panel === 'work' ? 'discussion' : 'work')}>
              {panel === 'work' ? <><MessageCircle size={16}/>Discussion {messages.length}</> : <><X size={16}/>Back to work</>}
            </button>
          </div>
          {panel !== 'work' ? <div className={s.thread} key={focus + actor}>
            <h2>{panel === 'history' ? 'Decision history' : step.title + ' discussion'}</h2>
            <p>{panel === 'history' ? 'Approvals and change requests across the project.' : 'Comments stay in this demo tab. They don’t start a bot or approve work.'}</p>
            {panel === 'discussion' && !missing.length && <div className={s.entry}>
              <BotIcon icon={step.icon} size={30}/><div><strong>{step.bot}</strong><p>{step.note}</p></div>
            </div>}
            {project.entries.filter(e => panel === 'history' ? e.kind !== 'comment' : e.stage === focus && e.kind !== 'approval')
              .map((entry, i) => <div className={s.entry} key={i}>
                {initials(entry.author)}
                <div><strong>{plan[entry.author].owner}</strong>
                  <small>{entry.kind === 'approval' ? ' approved ' + plan[entry.stage].title : entry.kind === 'revision' ? ' requested changes to ' + plan[entry.stage].title : ' · ' + plan[entry.author].dept}</small>
                  <p>{entry.text}</p>
                  {entry.to && (entry.answer ? <div className={s.response}>
                    <strong>{plan[entry.to].owner}</strong><p>{entry.answer}</p>
                  </div> : entry.to === actor ? <form className={s.compose} onSubmit={e => {
                    e.preventDefault();
                    dispatch({ type: 'answer', stage: focus, actor, index: project.entries.indexOf(entry),
                      text: String(new FormData(e.currentTarget).get('answer') || '') });
                  }}>
                    <input name="answer" maxLength={500} required pattern=".*\S.*" aria-label="Answer question" placeholder={'Reply as ' + plan[actor].owner}/>
                    <button className={s.primary} aria-label="Post answer"><ArrowUp size={16}/></button>
                  </form> : <button className={s.source} onClick={() => { setActor(entry.to!); setAsk(''); }}>
                    Answer as {plan[entry.to].owner}<ArrowRight size={14}/>
                  </button>)}

                </div>
              </div>)}
            {panel === 'history' && !project.entries.some(e => e.kind !== 'comment') && <p>No decisions yet.</p>}
            {panel === 'discussion' && <form className={s.compose} onSubmit={e => {
              e.preventDefault();
              dispatch({ type: 'comment', actor, stage: focus, text: drafts[draftKey] || '', to: ask || undefined });
              setAsk('');
              setDrafts({ ...drafts, [draftKey]: '' });
            }}>
              <select aria-label="Ask a teammate" value={ask} onChange={e => setAsk(e.target.value as Stage | '')}>
                <option value="">Comment</option>
                {stages.filter(k => k !== actor).map(k => <option key={k} value={k}>Ask {plan[k].owner}</option>)}
              </select>
              <input placeholder={ask ? 'Your question…' : 'Comment as ' + plan[actor].owner} aria-label="Project comment" value={drafts[draftKey] ?? ''}
                onChange={e => setDrafts({ ...drafts, [draftKey]: e.target.value })} maxLength={500}/>
              <button className={s.primary} disabled={!drafts[draftKey]?.trim()} aria-label="Add comment"><ArrowUp size={16}/></button>
            </form>}
          </div> : <>
            <div className={s.heading}><h2>{step.title}</h2><span className={s.status} data-approved={done}>{status(project, focus)}</span></div>
            {missing.length ? <div className={s.waiting}>
              <LockKeyhole size={28}/>
              <h3>{focus === 'development' ? 'Builder needs both approvals' : 'Waiting for the handoff'}</h3>
              <p>Review the inputs below. Approved work carries over automatically.</p>
              {step.needs.map(id => <button key={id} onClick={() => show(id)}>
                <BotIcon icon={plan[id].icon} size={26}/>{plan[id].title}
                {project.done.includes(id) ? <Check size={18} className={s.green}/> : <ArrowRight size={16}/>}
              </button>)}
            </div> : <>
              {focus === 'design' && <button className={s.source} onClick={() => show('sales')}>
                <Check size={14}/>Audience approved by Kai · {output(project, 'sales')}<ArrowRight size={13}/>
              </button>}
              {lastRevision && !done && <div className={s.request}><strong>{plan[lastRevision.author].owner} asked for changes</strong><p>{lastRevision.text}</p></div>}
              {focus === 'sales' && <p>Scout found two audiences. Pick one for Marketing and Design to work from.</p>}
              {focus === 'marketing' && <p>Writer drafted two headlines for {output(project, 'sales').toLowerCase()}.</p>}
              {(focus === 'marketing' || focus === 'sales') && <div className={s.options}>
                {([0, 1] as const).map(index => {
                  const selected = project.choices[focus] === index;
                  if (!ownTurn && !selected) return null;
                  return <button key={index} disabled={!ownTurn} aria-pressed={selected} onClick={() => pick(index)}>
                    <strong>{focus === 'sales' ? ['Creative teams', 'Startup founders'][index]
                      : headline({ ...project, choices: { ...project.choices, marketing: index } })}</strong>
                    <small>{focus === 'sales' ? ['Bring a client brief and leave with a campaign.', 'Bring a product idea and leave with a launch plan.'][index]
                      : ['Outcome first', 'Time first'][index]}</small>
                  </button>;
                })}
              </div>}
              {focus === 'design' && <>
                <Poster project={project} layout="visual"/>
                <div className={s.variants}>{(['Orbit', 'Ripple'] as const).map((label, i) =>
                  <button key={label} aria-pressed={project.choices.design === i} disabled={!ownTurn} onClick={() => pick(i === 0 ? 0 : 1)}>
                    <i className={s.swatch}/>{label}
                  </button>)}</div>
              </>}
              {page && <>
                <Poster project={project} layout={phone ? 'phone' : 'web'}/>
                <div className={s.variants}>
                  <button aria-pressed={!phone} onClick={() => setPhone(false)}><Monitor size={15}/>Desktop</button>
                  <button aria-pressed={phone} onClick={() => setPhone(true)}><Smartphone size={15}/>Mobile</button>
                </div>
              </>}
            </>}
            {page && !missing.length && <div className={s.sources}>
              {(['marketing', 'design'] as const).map(id => <button className={s.source} key={id} onClick={() => show(id)}>
                <Check size={14}/>{plan[id].owner} approved “{output(project, id)}”<ArrowRight size={13}/>
              </button>)}
            </div>}
            <div className={s.footer} aria-live="polite">
              {complete ? <>
                <p><strong>Signed off by Maya.</strong> The demo ends here. Nothing was published.</p>
                <button className={s.primary} onClick={() => setPanel('history')}>See decisions <ArrowRight size={16}/></button>
              </> : ownTurn ? revision ? (
                <form className={s.sendBack} onSubmit={e => {
                  e.preventDefault();
                  if (!feedback.trim()) return;
                  dispatch({ type: 'revise', stage: revision, actor, text: feedback });
                  show(revision);
                }}>
                  <strong>Which part needs another pass?</strong>
                  <div className={s.variants}>
                    <button type="button" aria-pressed={revision === 'marketing'} onClick={() => setRevision('marketing')}>Copy · Mina</button>
                    <button type="button" aria-pressed={revision === 'design'} onClick={() => setRevision('design')}>Visual · Noor</button>
                  </div>
                  <textarea autoFocus maxLength={500} required value={feedback} onChange={e => setFeedback(e.target.value)}
                    aria-label="Reason for change" placeholder="What should change?"/>
                  <p>Only {plan[revision].dept} reopens. The other approval stays. The page needs a fresh review.</p>
                  <div className={s.actions}>
                    <button type="button" className={s.quiet} onClick={() => setRevision(null)}>Cancel</button>
                    <button className={s.primary} disabled={!feedback.trim()}>Send back to {plan[revision].owner}</button>
                  </div>
                </form>
              ) : <>
                <p>{mustChange ? 'Select the other option to address the change request.' : handoff[focus]}</p>
                <div className={s.actions}>
                  {page && <button className={s.quiet} onClick={() => setRevision('marketing')}>Request changes</button>}
                  <button className={s.primary} disabled={mustChange} onClick={() => dispatch({ type: 'approve', actor, stage: focus })}>
                    {step.action}<ArrowRight size={16}/>
                  </button>
                </div>
              </> : target && <>
                <p>{done ? <><strong>{step.owner} approved</strong> · {output(project, focus)}<br/></> : null}
                  {target === focus ? `${step.owner} owns this decision. You can discuss it or try their view.`
                    : `Next up · ${plan[target].title} with ${plan[target].owner}.`}</p>
                <button className={s.primary} onClick={() => show(target, true)}>
                  {actor === target ? 'Open my review' : 'Continue as ' + plan[target].owner}<ArrowRight size={16}/>
                </button>
              </>}
            </div>
          </>}
        </section>
      </div>
      <dialog className={s.reset} ref={reset} aria-label="Restart project demo">
        <h2>Start with the brief?</h2>
        <p>This clears the decisions and comments in this demo. You’ll start as Kai in Sales.</p>
        <div className={s.actions}>
          <button className={s.quiet} onClick={() => reset.current?.close()}>Cancel</button>
          <button className={s.primary} onClick={() => {
            dispatch({ type: 'restart' });
            setDrafts({});
            show('sales', true);
            reset.current?.close();
          }}>Start with Sales</button>
        </div>
      </dialog>
    </div>
  </div>;
}
