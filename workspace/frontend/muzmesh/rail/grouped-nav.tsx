'use client';
import * as React from 'react';
import { ChevronRight, Layers, Library, MonitorPlay, Sun } from 'lucide-react';
import { SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UnreadBadge } from '@/components/ui/unread-badge';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { groupRailItems, type RailGroupId } from './groups';
import { NeedsYouRow } from './needs-you';

const ICONS: Record<RailGroupId, React.ReactNode> = {
  today: <Sun />, floor: <MonitorPlay />, spaces: <Layers />, library: <Library />,
};

interface Item { mode: string; label: string; icon: React.ReactNode; count?: number }

/**
 * The rail's views as four destinations (Studio Floor step 1). Expanded, each
 * group is a captioned section of the usual rows. Collapsed, each group is one
 * icon that opens a menu of its views, so every view is two clicks away.
 */
export function GroupedRailNav<T extends Item>({ items, showLabels, activeMode, onOpen }: {
  items: T[];
  showLabels: boolean;
  activeMode: string;
  onOpen: (item: T) => void;
}) {
  const t = useT();
  // Inbox is reached through Needs you.
  const groups = groupRailItems(items.filter((i) => i.mode !== 'inbox'));

  const menu = (g: (typeof groups)[number], label: string) => (
    <DropdownMenuContent side="right" align="start" className="min-w-48">
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      {g.items.map((item) => (
        <DropdownMenuItem key={item.mode} onSelect={() => onOpen(item)}
          aria-current={item.mode === activeMode ? 'page' : undefined}
          className={cn(item.mode === activeMode && 'bg-accent text-accent-foreground')}>
          {item.icon}<span className="flex-1 truncate">{item.label}</span>
          {!!item.count && <span className="text-xs tabular-nums text-muted-foreground">{item.count > 99 ? '99+' : item.count}</span>}
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  );

  if (showLabels) {
    // One row per destination: the row opens its main page, the hover
    // button lists the rest. The page you are on shows after the name.
    return <><NeedsYouRow showLabels />{groups.map((g) => {
      const label = t(`rail.${g.id}`);
      const count = g.items.reduce((n, i) => n + (i.count ?? 0), 0);
      const current = g.items.find((i) => i.mode === activeMode);
      return (
        <SidebarMenuItem key={g.id} className="group/dest" data-tour={`rail-group-${g.id}`}>
          <SidebarMenuButton isActive={!!current} aria-label={label} className="group-hover/dest:pr-8 group-focus-within/dest:pr-8"
            onClick={() => onOpen(current ?? g.items[0])}>
            {ICONS[g.id]}<span className="truncate">{label}</span>
            {current && current.label !== label && <span className="truncate text-xs text-muted-foreground">· {current.label}</span>}
            {count > 0 && <UnreadBadge count={count} className="ml-auto group-hover/dest:hidden" aria-label={t('nav.unreadCount', { count })} />}
          </SidebarMenuButton>
          {g.items.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuAction showOnHover className="[@media(hover:none)]:opacity-100" aria-label={t('rail.more', { group: label })}>
                  <ChevronRight />
                </SidebarMenuAction>
              </DropdownMenuTrigger>
              {menu(g, label)}
            </DropdownMenu>
          )}
        </SidebarMenuItem>
      );
    })}</>;
  }

  return <><NeedsYouRow showLabels={false} />{groups.map((g) => {
    const label = t(`rail.${g.id}`);
    const count = g.items.reduce((n, i) => n + (i.count ?? 0), 0);
    const active = g.items.some((i) => i.mode === activeMode);
    return (
      <SidebarMenuItem key={g.id} data-tour={`rail-group-${g.id}`}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton className="relative justify-center!" aria-label={label} tooltip={label} isActive={active}>
              {ICONS[g.id]}
              {count > 0 && <UnreadBadge count={count} size="corner" className="absolute right-0 top-0"
                aria-label={t('nav.unreadCount', { count })} />}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          {menu(g, label)}
        </DropdownMenu>
      </SidebarMenuItem>
    );
  })}</>;
}
