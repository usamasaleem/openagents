'use client';
import * as React from 'react';
import { ListChecks, MessageSquare, Sun, Users } from 'lucide-react';
import { useOnboardingSurface } from '@/components/layout/onboarding-surface';
import { useLayout } from '@/components/layout/layout-context';
import { useT } from '@/lib/i18n';
import { useWorkspace } from '@/lib/workspace-context';
import { useExtensionNavItems } from '../hooks';
import { companyOfMode } from './groups';
import s from './work.module.css';

/**
 * "Work" (alignment decision D1, Option A): Tasks, Projects and What we owe are
 * one place with three tabs. The rail and the phone tab bar open the last tab
 * used; the tabs sit in the header (desktop app-header, phone mobile-header).
 */
export const WORK_MODES = ['issues', 'ext:projects', 'ext:promises'] as const;
const KEY = 'mm-work-last';

export const isWorkMode = (mode: string) => (WORK_MODES as readonly string[]).includes(mode);

export function lastWorkMode(): string {
  try {
    const v = localStorage.getItem(KEY);
    if (v && isWorkMode(v)) return v;
  } catch { /* storage unavailable */ }
  return 'issues';
}

/**
 * Playbook (alignment step 7) is one area the same way: Playbooks, Skills,
 * Knowledge and Schedules as header tabs. Its views are upstream's, unchanged.
 */
export const PLAYBOOK_MODES = ['workflows', 'skills', 'knowledge', 'routines'] as const;
const isPlaybookMode = (mode: string) => (PLAYBOOK_MODES as readonly string[]).includes(mode);

/** The tabs of the area a view belongs to (Work or Playbook), or null. Work remembers the tab in use. */
export function WorkTabs({ phone = false }: { phone?: boolean }) {
  const t = useT();
  const { viewMode, openView, openMobileList } = useLayout();
  const ext = new Set<string>(useExtensionNavItems({ hasAgents: true }).map((i) => i.mode));
  const work = isWorkMode(viewMode);
  React.useEffect(() => {
    if (!work) return;
    try { localStorage.setItem(KEY, viewMode); } catch { /* storage unavailable */ }
  }, [work, viewMode]);
  if (!work && !isPlaybookMode(viewMode)) return null;
  const tabs: readonly string[] = work ? WORK_MODES.filter((m) => m === 'issues' || ext.has(m)) : PLAYBOOK_MODES;
  const label = (m: string) => work
    ? t(m === 'issues' ? 'work.tasks' : m === 'ext:projects' ? 'work.projects' : 'work.promises')
    : t(`views.${m}` as 'views.workflows');
  return (
    <nav id="mm-work" className={s.tabs} data-phone={phone || undefined} aria-label={t(work ? 'work.title' : 'rail.playbook')}>
      {tabs.map((m) => (
        <button key={m} type="button" className={s.tab} aria-current={viewMode === m ? 'page' : undefined}
          onClick={() => { openView(m as Parameters<typeof openView>[0]); if (phone) openMobileList(); }}>
          {label(m)}
        </button>
      ))}
    </nav>
  );
}

/** Header hook: an area's tabs in place of the title on a Work or Playbook view. */
export function useWorkTabs(viewMode: string, phone = false): React.ReactNode | null {
  return isWorkMode(viewMode) || isPlaybookMode(viewMode) ? <WorkTabs phone={phone} /> : null;
}

/**
 * The phone tab bar in studio mode (Option A): Today, Chats, Work, Team.
 * Null before the team has bots or during onboarding, so upstream's tabs show.
 */
export function useStudioTabs() {
  const t = useT();
  const { viewMode, openView, openMobileList, setThreadFilter } = useLayout();
  const { agents } = useWorkspace();
  const onboarding = useOnboardingSurface();
  const ext = new Set<string>(useExtensionNavItems({ hasAgents: true }).map((i) => i.mode));
  if (onboarding || !agents.some((a) => !a.builtin)) return null;
  type Mode = Parameters<typeof openView>[0];
  const go = (mode: string) => () => { openView(mode as Mode); openMobileList(); };
  const tabs = [
    { mode: 'ext:home', icon: Sun, label: t('rail.today'), current: viewMode === 'ext:home', open: go('ext:home') },
    { mode: 'threads', icon: MessageSquare, label: t('studio.chats'), current: viewMode === 'threads',
      open: () => { setThreadFilter('all'); go('threads')(); } },
    { mode: 'issues', icon: ListChecks, label: t('work.title'), current: isWorkMode(viewMode), open: () => go(lastWorkMode())() },
    { mode: 'ext:departments', icon: Users, label: t('rail.team'), current: companyOfMode(viewMode) === 'team', open: go('ext:departments') },
  ];
  return tabs.filter((tab) => !tab.mode.startsWith('ext:') || ext.has(tab.mode)) as { mode: Mode; icon: typeof Sun; label: string; current: boolean; open: () => void }[];
}
