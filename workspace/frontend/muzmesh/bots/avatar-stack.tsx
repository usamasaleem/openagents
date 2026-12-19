'use client';
import { cn } from '@/lib/utils';
import { AgentAvatar } from '@/components/agents/agent-avatar';

/**
 * Several agents side by side, overlapping like a row of stones. Each keeps
 * a ring in the page colour so the edges stay readable; extras fold into +N.
 */
export function AgentAvatarStack({ names, size = 24, max = 4, className }: { names: string[]; size?: number; max?: number; className?: string }) {
  const unique = Array.from(new Set(names));
  const shown = unique.slice(0, max);
  const extra = unique.length - shown.length;
  const overlap = -Math.round(size * 0.28);
  return (
    <span className={cn('inline-flex shrink-0 items-center', className)} aria-hidden="true">
      {shown.map((name, i) => (
        <span key={name} className="rounded-full ring-2 ring-background" style={{ marginLeft: i ? overlap : 0, zIndex: shown.length - i }}>
          <AgentAvatar name={name} size={size} />
        </span>
      ))}
      {extra > 0 && (
        <span className="grid place-items-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground ring-2 ring-background"
          style={{ width: size, height: size, marginLeft: overlap }}>+{extra}</span>
      )}
    </span>
  );
}
