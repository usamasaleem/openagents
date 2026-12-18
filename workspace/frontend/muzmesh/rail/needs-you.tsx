'use client';
import { Sun } from 'lucide-react';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { UnreadBadge } from '@/components/ui/unread-badge';
import { useLayout } from '@/components/layout/layout-context';
import { useT } from '@/lib/i18n';
import { useWorkspace } from '@/lib/workspace-context';
import { TODAY_MODE } from './groups';

/** Approvals agents are waiting on plus unread notifications. */
export function useNeedsYouCount() {
  const { pendingApprovalsByAgent, unreadNotificationCount } = useWorkspace();
  const approvals = Object.values(pendingApprovalsByAgent ?? {}).reduce((n, c) => n + c, 0);
  return approvals + (unreadNotificationCount ?? 0);
}

/**
 * Today: everything waiting on a yes, all departments (Moonstone's "Needs you", Grok's
 * "Needs a yes"). Opens the Today page (an experiment for now); the Inbox is under More.
 */
export function NeedsYouRow({ showLabels }: { showLabels: boolean }) {
  const { openView, railViewMode } = useLayout();
  const t = useT();
  const count = useNeedsYouCount();
  const label = t('rail.today');
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={railViewMode === TODAY_MODE} aria-label={label} tooltip={showLabels ? undefined : label}
        className={showLabels ? undefined : 'relative justify-center!'} onClick={() => openView(TODAY_MODE)}>
        <Sun />{showLabels && <span className="truncate">{label}</span>}
        {count > 0 && <UnreadBadge count={count} size={showLabels ? 'default' : 'corner'} className={showLabels ? 'ml-auto' : 'absolute right-0 top-0'}
          aria-label={t('nav.unreadCount', { count })} />}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
