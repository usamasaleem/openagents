'use client';

import { Plus, Sun } from 'lucide-react';
import { CommandGroup, CommandItem } from '@/components/ui/command';
import { useT } from '@/lib/i18n';
import { useDirectory } from './bots/directory';
import { openExtensionView } from './navigation';

/** "Actions" group in the ⌘K palette: things to do, beside the core places to go. */
export function PaletteActions({ run }: { run: (fn: () => void) => void }) {
  const t = useT();
  const { briefTeam } = useDirectory();
  const actions = [
    // Same flow as the rail's "Brief the team" (alignment D3/D4), not a blank thread.
    { id: 'brief', label: t('palette.newThread'), icon: <Plus />, fn: briefTeam },
    { id: 'today', label: t('palette.home'), icon: <Sun />, fn: () => { openExtensionView('home'); } },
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
