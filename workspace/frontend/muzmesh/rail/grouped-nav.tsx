'use client';
import * as React from 'react';
import { Layers, Library, MonitorPlay, Sun } from 'lucide-react';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UnreadBadge } from '@/components/ui/unread-badge';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { groupRailItems, type RailGroupId } from './groups';

const ICONS: Record<RailGroupId, React.ReactNode> = {
  today: <Sun />, floor: <MonitorPlay />, spaces: <Layers />, library: <Library />,
};

interface Item { mode: string; label: string; icon: React.ReactNode; count?: number }

/**
 * The rail's views as four destinations (Studio Floor step 1). Expanded, each
 * group is a captioned section of the usual rows. Collapsed, each group is one
 * icon that opens a menu of its views, so every view is two clicks away.
 */
export function GroupedRailNav<T extends Item>({ items, showLabels, activeMode, renderItem, onOpen }: {
  items: T[];
  showLabels: boolean;
  activeMode: string;
  renderItem: (item: T) => React.ReactNode;
  onOpen: (item: T) => void;
}) {
  const t = useT();
  const groups = groupRailItems(items);

  if (showLabels) {
    return <>{groups.map((g) => (
      <React.Fragment key={g.id}>
        <li role="presentation" className={cn('px-2 pb-1 text-xs font-medium text-muted-foreground', 'pt-3')}>
          {t(`rail.${g.id}`)}
        </li>
        {g.items.map(renderItem)}
      </React.Fragment>
    ))}</>;
  }

  return <>{groups.map((g) => {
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
        </DropdownMenu>
      </SidebarMenuItem>
    );
  })}</>;
}
