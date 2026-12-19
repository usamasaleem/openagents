'use client';
import * as React from 'react';
import { BookOpen, ChevronRight, Ellipsis, Users } from 'lucide-react';
import { SidebarGroup, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UnreadBadge } from '@/components/ui/unread-badge';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { companyGroups, moreItems, type CompanyId } from './groups';
import { NeedsYouRow } from './needs-you';

const ICONS: Record<CompanyId, React.ReactNode> = { team: <Users />, playbook: <BookOpen /> };

interface Item { mode: string; label: string; icon: React.ReactNode; count?: number }
interface Props<T> { items: T[]; showLabels: boolean; activeMode: string; onOpen: (item: T) => void }

function ViewMenu<T extends Item>({ label, items, activeMode, onOpen }: { label: string; items: T[]; activeMode: string; onOpen: (item: T) => void }) {
  return (
    <DropdownMenuContent side="right" align="start" className="min-w-52">
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      {items.map((item) => (
        <DropdownMenuItem key={item.mode} onSelect={() => onOpen(item)}
          aria-current={item.mode === activeMode ? 'page' : undefined}
          className={cn(item.mode === activeMode && 'bg-accent text-accent-foreground')}>
          {item.icon}<span className="flex-1 truncate">{item.label}</span>
          {!!item.count && <span className="text-xs tabular-nums text-muted-foreground">{item.count > 99 ? '99+' : item.count}</span>}
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  );
}

/**
 * Today, at the top of the sidebar. Collapsed, the rail has no room for
 * Departments and Company, so Team, Playbook and More follow as icons that
 * open their menus (two clicks to any view).
 */
export function GroupedRailNav<T extends Item>({ items, showLabels, activeMode, onOpen }: Props<T>) {
  const t = useT();
  if (showLabels) return <NeedsYouRow showLabels />;
  const rows = [
    ...companyGroups(items).map((g) => ({ id: g.id, label: t(`rail.${g.id}`), icon: ICONS[g.id], items: g.items })),
    { id: 'more', label: t('rail.more'), icon: <Ellipsis />, items: moreItems(items) },
  ].filter((r) => r.items.length > 0);
  return <><NeedsYouRow showLabels={false} />{rows.map((r) => {
    const count = r.items.reduce((n, i) => n + (i.count ?? 0), 0);
    return (
      <SidebarMenuItem key={r.id} data-tour={`rail-group-${r.id}`}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton className="relative justify-center!" aria-label={r.label} tooltip={r.label}
              isActive={r.items.some((i) => i.mode === activeMode)}>
              {r.icon}
              {count > 0 && <UnreadBadge count={count} size="corner" className="absolute right-0 top-0" aria-label={t('nav.unreadCount', { count })} />}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <ViewMenu label={r.label} items={r.items} activeMode={activeMode} onOpen={onOpen} />
        </DropdownMenu>
      </SidebarMenuItem>
    );
  })}</>;
}

/**
 * Company: Team and Playbook, then More. Each row opens its main view; the
 * hover arrow lists the views it holds. More lists everything else
 * (Conversations, Tasks, Home, Browser, ...), so every view is two clicks away.
 */
export function CompanyNav<T extends Item>({ items, activeMode, onOpen }: Omit<Props<T>, 'showLabels'>) {
  const t = useT();
  const more = moreItems(items);
  const currentMore = more.find((i) => i.mode === activeMode);
  return (
    <SidebarGroup className="px-1.5">
      <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">{t('rail.company')}</div>
      <SidebarMenu className="gap-0.5">
        {companyGroups(items).map((g) => {
          const label = t(`rail.${g.id}`);
          const current = g.items.find((i) => i.mode === activeMode);
          const count = g.items.reduce((n, i) => n + (i.count ?? 0), 0);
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
                    <SidebarMenuAction showOnHover className="[@media(hover:none)]:opacity-100" aria-label={t('rail.moreIn', { group: label })}>
                      <ChevronRight />
                    </SidebarMenuAction>
                  </DropdownMenuTrigger>
                  <ViewMenu label={label} items={g.items} activeMode={activeMode} onOpen={onOpen} />
                </DropdownMenu>
              )}
            </SidebarMenuItem>
          );
        })}
        {more.length > 0 && (
          <SidebarMenuItem data-tour="rail-group-more">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton isActive={!!currentMore} aria-label={t('rail.more')}>
                  <Ellipsis /><span className="truncate">{t('rail.more')}</span>
                  {currentMore && <span className="truncate text-xs text-muted-foreground">· {currentMore.label}</span>}
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <ViewMenu label={t('rail.more')} items={more} activeMode={activeMode} onOpen={onOpen} />
            </DropdownMenu>
          </SidebarMenuItem>
        )}
      </SidebarMenu>
    </SidebarGroup>
  );
}
