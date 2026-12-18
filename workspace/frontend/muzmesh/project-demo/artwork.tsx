import { useId } from 'react';
import { ArrowUpRight, AudioLines } from 'lucide-react';
import { headline, output, type Project } from './flow';
import s from './room.module.css';

/** The exact artwork selected in Design is reused in both page previews. */
function Artwork({ ripple }: { ripple: boolean }) {
  const uid = useId();
  const color = ripple ? ['#56efc2', '#2b9fee', '#beff9c'] : ['#ff8e74', '#ad69ff', '#ffbad5'];
  return <svg viewBox="-185 -185 370 370" className={s.art} aria-hidden>
    <defs>
      <linearGradient id={uid} x1="0" y1="0" x2="1" y2="1">
        <stop stopColor={color[0]} />
        <stop offset=".37" stopColor={color[2]} />
        <stop offset=".62" stopColor={color[1]} />
        <stop offset="1" stopColor={color[0]} />
      </linearGradient>
    </defs>
    <g fill="none" stroke={`url(#${uid})`} strokeWidth={ripple ? 2 : 1.6}>
      {Array.from({length: 64}, (_, i) => {
        const t = i * Math.PI / 32;
        return ripple
          ? <ellipse key={i} cx={Math.sin(t)*64} cy={Math.cos(t)*66} rx={92} ry={39} transform={`rotate(${i * 2.8})`} />
          : <ellipse key={i} cx={47*Math.cos(t)} cy={36*Math.sin(t)} rx={133} ry={61 + 16*Math.sin(2*t)}
              transform={`rotate(${i * 2.8 - 48})`} />;
      })}
    </g>
  </svg>;
}

export function Poster({ project, layout }: { project: Project; layout: 'visual' | 'web' | 'phone' }) {
  const visual = layout === 'visual';
  return <div className={s.frame} data-layout={layout} data-ripple={project.choices.design === 1}>
    <Artwork ripple={project.choices.design === 1} />
    <div className={s.identity}><AudioLines size={19} /> Relay Live</div>
    <div className={s.hero}>
      <span>{visual ? 'LIVE WORKSHOP' : 'FOR ' + output(project, 'sales').toUpperCase()}</span>
      <strong>{visual ? <>Relay<br/>Live</> : headline(project)}</strong>
      {visual ? <small>Online &nbsp; / &nbsp; 60 min</small> : <span className={s.rsvp}>Save my seat <ArrowUpRight size={13} /></span>}
    </div>
  </div>;
}
