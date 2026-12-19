'use client';
import { Sun } from 'lucide-react';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { UnreadBadge } from '@/components/ui/unread-badge';
import { useLayout } from '@/components/layout/layout-context';
import { useT } from '@/lib/i18n';
import { useNeedsYouBasics, useUrgentPromises } from '../home/needs-you';

/** Today's count, the same items as Today's "Needs you" list: approvals this person can decide,
 * tasks waiting on an answer, late or due-today promises, unread inbox items. */
export function useNeedsYouCount() {
  const { approvals, asking, unread } = useNeedsYouBasics();
  const { promises } = useUrgentPromises();
  return approvals.length + asking.length + promises.length + unread;
}

/**
 * Today: everything waiting on a yes, all departments (Moonstone's "Needs you", Grok's
 * "Needs a yes").
 */
export function NeedsYouRow({ showLabels }: { showLabels: boolean }) {
  const { openView, railViewMode } = useLayout();
  const t = useT();
  const count = useNeedsYouCount();
  const label = t('rail.today');
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={railViewMode === 'ext:home'} aria-label={label} tooltip={showLabels ? undefined : label}
        className={showLabels ? undefined : 'relative justify-center!'} onClick={() => openView('ext:home')}>
        <Sun />{showLabels && <span className="truncate">{label}</span>}
        {count > 0 && <UnreadBadge count={count} size={showLabels ? 'default' : 'corner'} className={showLabels ? 'ml-auto' : 'absolute right-0 top-0'}
          aria-label={t('nav.unreadCount', { count })} />}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
