import * as React from 'react';
import { JOB_COLORS } from './bot-icon';
import s from './person.module.css';

const PEOPLE = [JOB_COLORS.support, JOB_COLORS.writer, JOB_COLORS.designer, JOB_COLORS.marketer, JOB_COLORS.scout, JOB_COLORS.builder];
export const nameHash = (name: string) => [...name].reduce((a, c) => a + c.charCodeAt(0), 0);

/** A person as a glossy stone with their initial: people and bots share one look, people have a letter. */
export function PersonStone({ name, size = 40 }: { name: string; size?: number }) {
  const [hi, c, lo] = PEOPLE.at(nameHash(name) % PEOPLE.length) ?? PEOPLE[0];
  const style = { width: size, height: size, fontSize: size * 0.38, '--hi': hi, '--c': c, '--lo': lo } as React.CSSProperties;
  return (
    <span className={s.person} data-none={!name} style={style} title={name} aria-hidden>
      {name ? name.trim().slice(0, 1).toUpperCase() : '?'}
    </span>
  );
}
