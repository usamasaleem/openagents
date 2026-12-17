'use client';

import { LayoutDashboard, Monitor, Moon, Plus, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { CommandGroup, CommandItem } from '@/components/ui/command';
import { useLayout } from '@/components/layout/layout-context';
import { useT } from '@/lib/i18n';
import { openExtensionView } from './navigation';

/** "Actions" group in the ⌘K palette: things to do, beside the core places to go. */
export function PaletteActions({ run }: { run: (fn: () => void) => void }) {
  const t = useT();
  const { setTheme } = useTheme();
  const { openNewThread } = useLayout();
  const actions = [
    { id: 'new-thread', label: t('palette.newThread'), icon: <Plus />, fn: openNewThread },
    { id: 'home', label: t('palette.home'), icon: <LayoutDashboard />, fn: () => { openExtensionView('home'); } },
    { id: 'theme-light', label: `${t('theme.label')}: ${t('theme.light')}`, icon: <Sun />, fn: () => setTheme('light') },
    { id: 'theme-dark', label: `${t('theme.label')}: ${t('theme.dark')}`, icon: <Moon />, fn: () => setTheme('dark') },
    { id: 'theme-system', label: `${t('theme.label')}: ${t('theme.system')}`, icon: <Monitor />, fn: () => setTheme('system') },
  ];
  return (
    <CommandGroup heading={t('palette.actions')}>
      {actions.map((a) => (
        <CommandItem key={a.id} value={`action ${a.label}`} onSelect={() => run(a.fn)}>
          {a.icon}
          <span className="truncate">{a.label}</span>
        </CommandItem>
      ))}
    </CommandGroup>
  );
}
