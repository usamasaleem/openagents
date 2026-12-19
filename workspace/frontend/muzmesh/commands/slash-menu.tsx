'use client';

import * as React from 'react';
import { AlertTriangle, RefreshCw, Slash } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { CommandCatalog, CommandSpec } from './types';

interface Props {
  agent: string;
  /** The agents to switch between; empty when the draft already settles it. */
  agents: string[];
  onAgent: (agent: string) => void;
  sigil: '/' | '$';
  catalog: CommandCatalog | null;
  loadFailed: boolean;
  matches: CommandSpec[];
  activeIndex: number;
  onPick: (cmd: CommandSpec) => void;
  onRefresh: () => void;
}

/** Autocomplete above the composer: name, argument hint, description, destructive flag. */
export function SlashMenu({ agent, agents, onAgent, sigil, catalog, loadFailed, matches, activeIndex, onPick, onRefresh }: Props) {
  const t = useT();
  const activeRef = React.useRef<HTMLButtonElement | null>(null);
  React.useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest' }); }, [activeIndex]);

  const notice = loadFailed ? t('commands.loadFailed')
    : !catalog ? t('commands.loading')
    : !catalog.canRun ? (catalog.message || t('commands.noPermission'))
    : null;

  return (
    <div role="listbox" aria-label={t('commands.menuLabel', { agent })}
      className="absolute bottom-full left-0 right-0 z-20 mb-2 max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
      <div className="flex items-center justify-between px-2 py-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><Slash className="size-3" />{t('commands.header', { agent })}</span>
        {catalog?.canRun && (
          <button type="button" onMouseDown={(e) => { e.preventDefault(); onRefresh(); }}
            className="inline-flex items-center gap-1 hover:text-foreground" title={t('commands.refreshHint')}>
            <RefreshCw className="size-3" />{t('commands.refresh')}
          </button>
        )}
      </div>
      {agents.length > 0 && (
        <div role="tablist" className="flex flex-wrap gap-1 px-2 pb-1">
          {agents.map((name) => (
            <button key={name} type="button" role="tab" aria-selected={name === agent}
              onMouseDown={(e) => { e.preventDefault(); onAgent(name); }}
              className="rounded-md px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted aria-selected:bg-muted aria-selected:font-medium aria-selected:text-foreground">
              {name}
            </button>
          ))}
        </div>
      )}
      {notice && <div className="px-2 py-2 text-sm text-muted-foreground">{notice}</div>}
      {!notice && catalog?.stale && (
        <div className="px-2 pb-1 text-xs text-muted-foreground">{t('commands.stale')}</div>
      )}
      {!notice && catalog && catalog.agentOnline === false && (
        <div className="px-2 pb-1 text-xs text-amber-600">{t('commands.offline', { agent })}</div>
      )}
      {!notice && matches.map((c, i) => (
        <Item asChild size="xs" key={c.name} data-active={i === activeIndex}
          className="cursor-pointer text-left hover:bg-muted data-[active=true]:bg-muted">
          <button type="button" ref={i === activeIndex ? activeRef : undefined} role="option" aria-selected={i === activeIndex}
            onMouseDown={(e) => { e.preventDefault(); onPick(c); }}>
            <ItemContent>
              <ItemTitle className="gap-2">
                <span className="font-mono">{sigil}{c.name}</span>
                {c.argumentHint ? <span className="font-mono text-xs text-muted-foreground">{c.argumentHint}</span> : null}
                {c.destructive && (
                  <Badge variant="outline" className={cn('gap-1 text-amber-600')}>
                    <AlertTriangle className="size-3" />{t('commands.destructive')}
                  </Badge>
                )}
              </ItemTitle>
              {c.description ? <ItemDescription className="line-clamp-2">{c.description}</ItemDescription> : null}
            </ItemContent>
          </button>
        </Item>
      ))}
      {!notice && matches.length === 0 && catalog?.canRun && (
        <div className="px-2 py-2 text-sm text-muted-foreground">{t('commands.noMatch')}</div>
      )}
    </div>
  );
}
