'use client';
import * as React from 'react';
import {
  BarChart3, Bot, CalendarCheck, Code2, LifeBuoy, Megaphone, Palette, PenLine, Search, ShieldCheck, Target, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { BotState, JobIcon } from './jobs';
import s from './stone.module.css';

export const ICON_COMPONENTS: Record<JobIcon, LucideIcon> = {
  writer: PenLine, sales: Target, scout: Search, designer: Palette, builder: Code2, marketer: Megaphone,
  support: LifeBuoy, analyst: BarChart3, planner: CalendarCheck, reviewer: ShieldCheck, assistant: Bot,
};

export const ICON_LABELS: Record<JobIcon, string> = {
  writer: 'Writer', sales: 'Sales', scout: 'Scout', designer: 'Designer', builder: 'Builder', marketer: 'Marketer',
  support: 'Support', analyst: 'Analyst', planner: 'Planner', reviewer: 'Reviewer', assistant: 'Assistant',
};

/** Each job has its own stone colour: [highlight, base, shadow]. */
export const JOB_COLORS: Record<JobIcon, [string, string, string]> = {
  writer: ['#B9F5C6', '#4FD073', '#1E8C46'],
  sales: ['#FFC7A8', '#FF7442', '#C2380F'],
  scout: ['#D6CCFF', '#8C6BFF', '#4B2FC9'],
  designer: ['#FFC9E6', '#FF6EB4', '#C22A78'],
  builder: ['#B5F2EE', '#3CC6BF', '#16847F'],
  marketer: ['#FFE9A8', '#FFC23A', '#C98A06'],
  support: ['#C6E6FF', '#58B4FF', '#1D6FC2'],
  analyst: ['#E4F7B5', '#A6DE4E', '#5E9415'],
  planner: ['#FFFFFF', '#E4E7F2', '#9AA1BD'],
  reviewer: ['#DCE1EB', '#8C96AB', '#4D566B'],
  assistant: ['#E6DEFF', '#B3A2FF', '#6E58D6'],
};

const STATE_CLASS: Partial<Record<BotState, string>> = { working: s.working, 'needs-yes': s.needs, offline: s.offline, checking: s.checking };

/**
 * A bot as a glossy stone with a face (experiment, after Moonstone): it
 * breathes while working, hops when it needs a yes and closes its eyes when
 * offline. `badge` adds the job glyph in the corner.
 */
export function BotIcon({ icon, state, size = 20, badge = false, className }: { icon: JobIcon; state?: BotState; size?: number; badge?: boolean; className?: string }) {
  const [hi, c, lo] = JOB_COLORS[icon];
  const Icon = ICON_COMPONENTS[icon];
  const style = { width: size, height: size, fontSize: size / 4, '--hi': hi, '--c': c, '--lo': lo, '--glow': `${c}99` } as React.CSSProperties;
  return (
    <span className={cn(s.stone, state && STATE_CLASS[state], className)} style={style} aria-hidden>
      <span className={s.body} />
      <span className={s.eyes}><span className={s.eye} /><span className={s.eye} /></span>
      {badge && <span className={s.badge}><Icon /></span>}
    </span>
  );
}
