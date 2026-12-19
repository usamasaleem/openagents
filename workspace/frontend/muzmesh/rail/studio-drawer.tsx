'use client';
import * as React from 'react';
import { BookOpen, CalendarClock, CircleDot, FileText, Globe, Inbox, MessageSquare, Sparkles, Waypoints } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useOnboardingSurface } from '@/components/layout/onboarding-surface';
import { useT } from '@/lib/i18n';
import { useWorkspace } from '@/lib/workspace-context';
import { useExtensionNavItems } from '../hooks';
import { StudioRail } from './studio-rail';

/**
 * The phone drawer's navigation: the same StudioRail as on a computer, so every
 * Muzmesh view is reachable on a phone. Shows `fallback` (upstream's drawer) (no bots yet, or onboarding).
 */
export function StudioDrawer({ onNavigate, fallback }: { onNavigate: () => void; fallback: React.ReactNode }) {
  const t = useT();
  const { openView, openMobileList, openMobileDetail, railViewMode, setThreadFilter } = useLayout();
  const { agents, unreadThreadsTotal, unreadNotificationCount, workspace } = useWorkspace();
  const onboarding = useOnboardingSurface();
  const ext = useExtensionNavItems({ hasAgents: true });
  if (onboarding || !agents.some((a) => !a.builtin)) return <>{fallback}</>;
  const items = [
    { mode: 'threads', label: t('views.threads'), icon: <MessageSquare />, count: unreadThreadsTotal },
    { mode: 'issues', label: t('views.issues'), icon: <CircleDot /> },
    { mode: 'files', label: t('views.files'), icon: <FileText /> },
    { mode: 'browser', label: t('views.browser'), icon: <Globe /> },
    { mode: 'routines', label: t('views.routines'), icon: <CalendarClock /> },
    { mode: 'knowledge', label: t('views.knowledge'), icon: <BookOpen /> },
    { mode: 'inbox', label: t('views.inbox'), icon: <Inbox />, count: unreadNotificationCount },
    { mode: 'skills', label: t('views.skills'), icon: <Sparkles /> },
    { mode: 'workflows', label: t('views.workflows'), icon: <Waypoints /> },
    ...ext,
  ].filter((i) => i.mode !== 'agents' || workspace?.settings?.services_enabled === true);
  const open = (i: { mode: string }) => {
    if (i.mode === 'threads') setThreadFilter('all');
    openView(i.mode as Parameters<typeof openView>[0]);
    if (i.mode === 'threads') openMobileList(); else openMobileDetail();
  };
  return <StudioRail items={items} activeMode={railViewMode} onOpen={open} onNavigate={onNavigate} />;
}
