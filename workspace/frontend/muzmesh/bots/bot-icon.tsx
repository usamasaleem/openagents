'use client';
import * as React from 'react';
import {
  BarChart3, Bot, CalendarCheck, Code2, LifeBuoy, Megaphone, Palette, PenLine, Search, ShieldCheck, Target, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { BotState, JobIcon } from './jobs';

export const ICON_COMPONENTS: Record<JobIcon, LucideIcon> = {
  writer: PenLine, sales: Target, scout: Search, designer: Palette, builder: Code2, marketer: Megaphone,
  support: LifeBuoy, analyst: BarChart3, planner: CalendarCheck, reviewer: ShieldCheck, assistant: Bot,
};

export const ICON_LABELS: Record<JobIcon, string> = {
  writer: 'Writer', sales: 'Sales', scout: 'Scout', designer: 'Designer', builder: 'Builder', marketer: 'Marketer',
  support: 'Support', analyst: 'Analyst', planner: 'Planner', reviewer: 'Reviewer', assistant: 'Assistant',
};

/** Live dot: circle means live (Brand v2). Orange only while working. */
const DOT: Record<BotState, string> = {
  working: 'bg-[#F2580F] animate-pulse motion-reduce:animate-none',
  'needs-yes': 'bg-[#F4F4F1]',
  ready: 'bg-[#77777C]',
  checking: 'bg-[#77777C] opacity-60',
  offline: 'hidden',
};

/** A bot's square job tile (agents are square, people are round). */
export function BotIcon({ icon, state, size = 20, className }: { icon: JobIcon; state?: BotState; size?: number; className?: string }) {
  const Icon = ICON_COMPONENTS[icon];
  return (
    <span className={cn('relative inline-grid shrink-0 place-items-center rounded-md border border-[#2C2C35] bg-[#141418] text-[#F4F4F1]', state === 'offline' && 'opacity-50', className)}
      style={{ width: size, height: size }} aria-hidden>
      <Icon style={{ width: Math.round(size * 0.55), height: Math.round(size * 0.55) }} />
      {state && <span className={cn('absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-sidebar', DOT[state])} />}
    </span>
  );
}
