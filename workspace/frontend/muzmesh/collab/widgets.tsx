'use client';

import { ListTree } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { HumanAvatar } from '@/components/chat/human-avatar';
import { useDelegations, usePresence, type Delegation, type DelegationStatus } from './api';
import type { SlotProps } from '../registry';

const VARIANT: Record<DelegationStatus, 'secondary' | 'success' | 'warning' | 'destructive' | 'outline'> = {
  open: 'secondary', overdue: 'warning', done: 'success', failed: 'destructive', cancelled: 'outline', blocked: 'warning',
};

export function StatusBadge({ task }: { task: Delegation }) {
  const t = useT();
  const offline = (task.status === 'open' || task.status === 'overdue') && task.targetOffline;
  return <Badge variant={offline ? 'warning' : VARIANT[task.status]} data-status={task.status}>
    {offline ? t('teamwork.offline') : t(`teamwork.status.${task.status}`)}
  </Badge>;
}

export function TaskList({ tasks }: { tasks: Delegation[] }) {
  const t = useT();
  const name = (task: Delegation) => task.fromPerson ? task.from.split('@')[0] : task.from;
  return (
    <ul className="flex flex-col gap-2">
      {tasks.map((task) => (
        <li key={task.key} className="flex flex-col gap-0.5 text-xs" style={{ paddingLeft: Math.min(task.depth, 4) * 14 }}>
          <span className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate font-medium">{name(task)} → {task.to}</span>
            <StatusBadge task={task} />
          </span>
          {task.request && <span className="line-clamp-2 text-muted-foreground">{task.request}</span>}
          {task.expected && <span className="line-clamp-1 text-muted-foreground">{t('teamwork.expected', { text: task.expected })}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Thread header: who else is here, and the thread's task tree. */
export function ThreadCollab({ channel, agents }: SlotProps['thread-header']) {
  const t = useT();
  const people = usePresence();
  const tasks = useDelegations(agents > 1 ? channel : null);
  const open = tasks.filter((task) => task.status === 'open' || task.status === 'overdue').length;
  return (
    <>
      {people.length > 0 && (
        <span className="mr-1 flex items-center -space-x-1.5" aria-label={t('teamwork.here', { names: people.map((p) => p.name).join(', ') })}>
          {people.slice(0, 4).map((person) => (
            <span key={person.email} title={t('teamwork.here', { names: person.name })} className="relative">
              <HumanAvatar email={person.email} className="size-6 ring-2 ring-background" />
              <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-success ring-2 ring-background" />
            </span>
          ))}
        </span>
      )}
      {tasks.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={t('teamwork.tasks')}>
              <ListTree data-icon="inline-start" />
              <span className="hidden sm:inline">{t('teamwork.tasks')}</span>
              {open > 0 && <Badge variant="secondary">{open}</Badge>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="max-h-96 w-80 overflow-y-auto"><TaskList tasks={tasks} /></PopoverContent>
        </Popover>
      )}
    </>
  );
}

/** Under a handoff card. */
export function HandoffStatus({ channel, messageId, to }: SlotProps['handoff-status']) {
  const task = useDelegations(channel).find((item) => item.messageId === messageId && item.to === to);
  return task ? <div className="mt-1"><StatusBadge task={task} /></div> : null;
}

/** Keeps you listed as here while no thread is open. */
export function PresenceBeat() {
  usePresence();
  return null;
}
