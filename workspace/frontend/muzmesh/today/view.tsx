'use client';
import * as React from 'react';
import { Inter_Tight, JetBrains_Mono } from 'next/font/google';
import { Check, PenLine, Scissors, X } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { BODY, OPENINGS, canMove, opening, versionLabel, voiceCheck, wordDiff, type Handoff, type Pick } from './flow';
import s from './today.module.css';

const sans = Inter_Tight({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--mm-font-sans' });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--mm-font-mono' });

/** Example teammates, labelled on screen. Square = agent, round = person. */
const WRITER = { name: 'Writer', job: 'Marketing agent' };
const DESIGNER = { name: 'Sana', initials: 'S', job: 'Design' };
const REVISE_MS = 1200;
const DESIGN_REPLY_MS = 2500;

/**
 * Today, as an experiment: the Friday post journey from the master plan.
 * Pick an opening, shorten it, see why the wording fits, approve the copy
 * (nothing is posted), pass it to Design and watch Design accept or return it.
 * Example data only; nothing is saved or sent.
 */
export function TodayView() {
  const { openView } = useLayout();
  const { currentUser } = useWorkspace();
  const first = (currentUser?.name || '').trim().split(/\s+/)[0];
  const known = first && first.toLowerCase() !== 'guest';

  const [pick, setPick] = React.useState<Pick | null>(null);
  const [short, setShort] = React.useState<Record<Pick, boolean>>({ a: false, b: false });
  const [revising, setRevising] = React.useState(false);
  const [fresh, setFresh] = React.useState(false);
  const [showDiff, setShowDiff] = React.useState(false);
  const [why, setWhy] = React.useState(false);
  const [approved, setApproved] = React.useState<string | null>(null);
  const [handoff, setHandoff] = React.useState<Handoff>('none');
  const [due, setDue] = React.useState('Thursday');
  const [ask, setAsk] = React.useState('Artwork for the post, 1080 × 1350');
  const timers = React.useRef<number[]>([]);
  React.useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  const shown: Pick = pick ?? 'a';
  const text = opening(shown, short[shown]);
  const version = versionLabel(shown, short[shown]);
  const check = voiceCheck(`${text} ${BODY}`);
  const diff = wordDiff(OPENINGS[shown].full, OPENINGS[shown].short);
  const locked = approved !== null;

  const move = (to: Handoff) => { setHandoff((from) => (canMove(from, to) ? to : from)); };
  const choose = (p: Pick) => { if (locked) return; setPick(p); setShowDiff(false); setFresh(false); };
  const shorten = () => {
    if (!pick || locked || short[pick]) return;
    setRevising(true);
    later(() => { setShort((v) => ({ ...v, [pick]: true })); setRevising(false); setFresh(true); }, REVISE_MS);
  };
  const undoShort = () => { if (!pick || locked) return; setShort((v) => ({ ...v, [pick]: false })); setShowDiff(false); setFresh(false); };
  const approve = () => { if (!pick) return; setApproved(version); setFresh(false); };
  const send = () => {
    move('waiting');
    later(() => move('accepted'), DESIGN_REPLY_MS);
  };
  const returned = () => { timers.current.forEach(clearTimeout); timers.current = []; move('returned'); };
  const reset = () => {
    timers.current.forEach(clearTimeout); timers.current = [];
    setPick(null); setShort({ a: false, b: false }); setRevising(false); setFresh(false); setShowDiff(false);
    setApproved(null); setHandoff('none');
  };

  return (
    <div id="mm-today" className={`${s.mm} ${sans.variable} ${mono.variable}`}>
      <div className={s.wrap}>
        <div className={s.experiment} role="note">
          <span className={s.label}>Experiment</span>
          <span className={s.micro}>Example data · nothing is saved, sent or posted</span>
          <button type="button" className={s.link} onClick={reset}>Start over</button>
        </div>

        <span className={s.label}>Today</span>
        <h1 className={s.h}>
          <span className={s.dim}>{known ? `Morning, ${first}. ` : 'One decision waiting. '}</span>Pick Friday’s opening.
        </h1>
        <p className={s.lead}>Writer drafted Friday’s post. Choose the opening that sounds most like us, then pass it to Design.</p>

        <div className={s.grid}>
          <section className={s.card} aria-label="Friday post">
            <div className={s.ask}>
              <div className={s.agent} aria-hidden><PenLine /></div>
              <div>
                <div className={s.who}><b>{WRITER.name}</b> <span>· {WRITER.job} · example</span></div>
                <div className={s.say}>I tried two openings. Which sounds more like us?</div>
              </div>
            </div>

            <div className={s.choices} role="group" aria-label="Opening">
              {(['a', 'b'] as Pick[]).map((p) => (
                <button key={p} type="button" className={s.chip} aria-pressed={pick === p} disabled={locked && pick !== p} onClick={() => choose(p)}>
                  Opening {p.toUpperCase()}
                </button>
              ))}
            </div>

            <article className={s.post}>
              <div className={s.postHead}>
                <span className={s.micro}>LinkedIn · Friday 09:00</span>
                <span className={s.micro} style={{ marginLeft: 'auto' }}>Version {version}</span>
              </div>
              <div className={s.art} aria-hidden>
                <span className={s.label}>Launch Kit</span>
                <div className={s.artLine} style={{ marginTop: 12 }}><span className={s.dim}>Your business online </span>in five days.</div>
              </div>
              <div className={s.caption}>
                <p><span className={`${s.opening} ${fresh ? s.fresh : ''}`}>{text}</span></p>
                <p>{BODY}</p>
              </div>
            </article>

            {!locked && (
              <div className={s.tools}>
                {revising ? (
                  <span className={s.working} role="status"><span className={s.dot} />Writer is shortening the opening…</span>
                ) : pick && short[pick] ? (
                  <>
                    <button type="button" className={s.ghost} onClick={() => setShowDiff((v) => !v)} aria-expanded={showDiff}>See what changed</button>
                    <button type="button" className={s.ghost} onClick={undoShort}>Use the longer one</button>
                  </>
                ) : (
                  <button type="button" className={s.ghost} disabled={!pick} onClick={shorten}><Scissors />Make it shorter</button>
                )}
                <button type="button" className={s.ghost} onClick={() => setWhy((v) => !v)} aria-expanded={why}>Why this wording?</button>
              </div>
            )}
            {showDiff && !locked && (
              <div className={s.diff}>
                <div><s>{OPENINGS[shown].full}</s></div>
                <div style={{ color: 'var(--mm-text)' }}>{OPENINGS[shown].short}</div>
                <div style={{ marginTop: 4 }}>Removed: {diff.removed.join(', ') || 'nothing'}. Same promise, {OPENINGS[shown].full.length - OPENINGS[shown].short.length} characters shorter.</div>
              </div>
            )}

            <div className={s.foot}>
              {!locked ? (
                <>
                  <span className={s.receipt}>{pick ? `Approving version ${version}, the copy only.` : 'Pick an opening to approve it.'}</span>
                  <button type="button" className={s.btn} disabled={!pick} onClick={approve}>Approve copy</button>
                </>
              ) : (
                <span className={s.receipt} role="status"><Check className={s.ok} size={16} />Copy approved (version {approved}). Nothing posted.</span>
              )}
            </div>

            {locked && handoff === 'none' && (
              <div className={s.tools}>
                <button type="button" className={s.btnLight} onClick={() => move('drafting')}>Pass to Design</button>
              </div>
            )}

            {locked && (handoff === 'drafting') && (
              <form className={s.form} onSubmit={(e) => { e.preventDefault(); send(); }}>
                <span className={s.label}>Pass to Design</span>
                <label className={s.field}>To<input className={s.input} value={`${DESIGNER.name} · ${DESIGNER.job} (example)`} readOnly /></label>
                <label className={s.field}>What you need<input className={s.input} value={ask} onChange={(e) => setAsk(e.target.value)} /></label>
                <label className={s.field}>Due<input className={s.input} value={due} onChange={(e) => setDue(e.target.value)} /></label>
                <div className={s.tools}>
                  <button type="submit" className={s.btnLight}>Send to Design</button>
                  <button type="button" className={s.ghost} onClick={() => move('none')}>Cancel</button>
                </div>
              </form>
            )}

            {locked && handoff === 'waiting' && (
              <div className={s.status} role="status">
                <span className={s.dot} />
                <span className={s.grow}>Waiting for Design to accept · due {due}</span>
                <button type="button" className={s.link} onClick={returned}>Simulate: Design sends it back</button>
              </div>
            )}
            {locked && handoff === 'accepted' && (
              <div className={s.status} role="status">
                <div className={`${s.person} ${s.small}`} aria-hidden>{DESIGNER.initials}</div>
                <span className={s.grow}><b>{DESIGNER.name}</b> accepted: “I’ll take the artwork.” Due {due}.</span>
              </div>
            )}
            {locked && handoff === 'returned' && (
              <div className={s.status} role="status">
                <X className={s.bad} size={16} />
                <span className={s.grow}>{DESIGNER.name} sent it back: the image needs a line under 40 characters.</span>
                <button type="button" className={s.ghost} onClick={() => { setApproved(null); setHandoff('none'); }}>Fix and resend</button>
              </div>
            )}
          </section>

          <aside className={s.side} aria-label="Right now you need">
            <div className={s.panel}>
              <span className={s.label}>Right now you need</span>
              <h3>Brand voice</h3>
              {why ? (
                <>
                  <div className={s.rule}>Headlines: setup, then payoff. Short sentences, real numbers, no hype.</div>
                  <p>Applies to: “{text}”</p>
                  <p className={s.mono} style={{ fontSize: 12 }}>Playbook · Brand voice · BRAND.md §9</p>
                </>
              ) : (
                <p>Choose “Why this wording?” to see the rule this opening follows.</p>
              )}
              <div className={s.row}>
                {check.passed ? <Check className={s.ok} size={16} /> : <X className={s.bad} size={16} />}
                <div className={s.grow}>
                  {check.passed ? 'Voice check passed' : `Voice check: ${check.problems.join(', ')}`}
                  <div>Banned words, retired lines and emoji · version {version}</div>
                </div>
              </div>
              <div className={s.row}>
                <span className={s.micro}>Score</span>
                <div className={s.grow}>Not run<div>No rubric review on this draft yet</div></div>
              </div>
            </div>

            <div className={s.panel}>
              <span className={s.label}>Who is on it</span>
              <div className={s.row} style={{ marginTop: 12 }}>
                <div className={`${s.agent} ${s.small}`} aria-hidden><PenLine /></div>
                <div className={s.grow}>{WRITER.name}<div>Drafted the copy · square: agent</div></div>
              </div>
              <div className={s.row}>
                <div className={`${s.person} ${s.small}`} aria-hidden>{DESIGNER.initials}</div>
                <div className={s.grow}>{DESIGNER.name}<div>{handoff === 'accepted' ? 'Has the artwork' : 'Next: artwork'} · round: person</div></div>
              </div>
            </div>

            <div className={s.panel}>
              <span className={s.label}>Also waiting</span>
              <p style={{ marginTop: 12 }}>Your real approvals and notifications are still in the Inbox.</p>
              <button type="button" className={s.link} onClick={() => openView('inbox')}>Open Inbox</button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
