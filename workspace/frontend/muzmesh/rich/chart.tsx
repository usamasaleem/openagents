'use client';

/**
 * Bar and line charts with no charting library. Series colours are a fixed
 * order validated for colour-blind separation on the light and dark cards;
 * every chart also has a table view, so nothing depends on colour.
 */
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { Block } from './schema';
import { DataTable } from './table';

type ChartBlock = Extract<Block, { type: 'chart' }>;

// Written out in full so Tailwind can see each class.
const FILL = ['bg-[#257de0] dark:bg-[#338ced]', 'bg-[#f47230] dark:bg-[#e76624]', 'bg-[#00b894] dark:bg-[#00a888]',
  'bg-[#f2a600] dark:bg-[#d28e05]', 'bg-[#ee7fac] dark:bg-[#e24d8b]', 'bg-[#008a17] dark:bg-[#0aac23]'];
const STROKE = ['stroke-[#257de0] dark:stroke-[#338ced]', 'stroke-[#f47230] dark:stroke-[#e76624]', 'stroke-[#00b894] dark:stroke-[#00a888]',
  'stroke-[#f2a600] dark:stroke-[#d28e05]', 'stroke-[#ee7fac] dark:stroke-[#e24d8b]', 'stroke-[#008a17] dark:stroke-[#0aac23]'];

export function formatValue(value: number | null, unit?: string): string {
  if (value === null) return '—';
  const n = value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (!unit) return n;
  if (unit === '%') return `${n}%`;
  return /^[$€£¥₹₨]$/.test(unit) ? `${unit}${n}` : `${n} ${unit}`;
}

/** Every series at one label, values first. */
function Readout({ block, index, className }: { block: ChartBlock; index: number; className?: string }) {
  return (
    <div role="status" className={cn('pointer-events-none absolute z-10 min-w-28 rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md', className)}>
      <div className="text-muted-foreground">{block.labels[index]}</div>
      {block.series.map((series, s) => (
        <div key={s} className="flex items-center gap-1.5 whitespace-nowrap">
          <span aria-hidden className={cn('h-0.5 w-3 rounded-full', FILL[s])} />
          <span className="font-semibold tabular-nums">{formatValue(series.values[index], block.unit)}</span>
          <span className="text-muted-foreground">{series.name}</span>
        </div>
      ))}
    </div>
  );
}

function Bars({ block }: { block: ChartBlock }) {
  const [active, setActive] = useState<number | null>(null);
  const all = block.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const low = Math.min(0, ...all);
  const span = Math.max(0, ...all) - low || 1;
  const zero = (-low / span) * 100;
  // Few enough marks to label each; otherwise hover, focus or the table.
  const labelled = block.series.length <= 2 && block.labels.length <= 15;
  return (
    <ul className="flex flex-col gap-1.5">
      {block.labels.map((label, i) => (
        <li key={i} tabIndex={0} className="relative grid grid-cols-[minmax(3rem,28%)_1fr] items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          aria-label={`${label}: ${block.series.map((s) => `${s.name} ${formatValue(s.values[i], block.unit)}`).join(', ')}`}
          onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}>
          <span className="truncate text-xs text-muted-foreground" title={label}>{label}</span>
          <span className="flex min-w-0 flex-col gap-0.5">
            {block.series.map((series, s) => {
              const value = series.values[i];
              const width = value === null ? 0 : (Math.abs(value) / span) * 100;
              return (
                <span key={s} className="flex items-center gap-2">
                  <span className="relative h-3 flex-1">
                    <span className={cn('absolute inset-y-0', FILL[s], value !== null && value < 0 ? 'rounded-l-[4px]' : 'rounded-r-[4px]', active === i && 'brightness-110')}
                      style={{ left: `${value !== null && value < 0 ? zero - width : zero}%`, width: `${width}%` }} />
                  </span>
                  {labelled && <span className="w-20 shrink-0 text-xs tabular-nums">{formatValue(value, block.unit)}</span>}
                </span>
              );
            })}
          </span>
          {active === i && <Readout block={block} index={i} className="right-0 bottom-full" />}
        </li>
      ))}
    </ul>
  );
}

function Lines({ block }: { block: ChartBlock }) {
  const [active, setActive] = useState<number | null>(null);
  const count = block.labels.length;
  const all = block.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  let low = all.length ? Math.min(...all) : 0;
  let high = all.length ? Math.max(...all) : 1;
  if (low >= 0 && low <= high / 2) low = 0;
  if (low === high) { low -= 1; high += 1; }
  const x = (i: number) => (count === 1 ? 50 : (i / (count - 1)) * 100);
  const y = (v: number) => 100 - ((v - low) / (high - low)) * 100;
  const path = (values: (number | null)[]) => values
    .map((v, i) => (v === null ? '' : `${i === 0 || values[i - 1] === null ? 'M' : 'L'}${x(i)} ${y(v)}`)).join(' ');
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setActive(Math.max(0, Math.min(count - 1, Math.round(((event.clientX - box.left) / (box.width || 1)) * (count - 1)))));
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setActive((now) => Math.max(0, Math.min(count - 1, (now ?? 0) + (event.key === 'ArrowRight' ? 1 : -1))));
  };
  const ticks = [high, (high + low) / 2, low];
  const xLabels = [...new Set([0, Math.floor((count - 1) / 2), count - 1])];
  // The last point of each series, any point with no neighbour, and the hovered one.
  const dot = (values: (number | null)[], i: number) => values[i] !== null
    && (i === active || i === values.findLastIndex((v) => v !== null) || ((values[i - 1] ?? null) === null && (values[i + 1] ?? null) === null));
  return (
    <div className="flex gap-2">
      <div className="flex h-40 shrink-0 flex-col justify-between text-right text-[11px] text-muted-foreground tabular-nums">
        {ticks.map((tick, i) => <span key={i} className="leading-none">{formatValue(tick, block.unit)}</span>)}
      </div>
      <div className="min-w-0 flex-1 pr-1">
        <div className="relative h-40 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50" tabIndex={0} role="group"
          aria-label={[block.title, ...block.series.map((s) => s.name)].filter(Boolean).join(', ')}
          onPointerMove={move} onPointerLeave={() => setActive(null)} onKeyDown={key} onBlur={() => setActive(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
            {[0, 50, 100].map((line) => <line key={line} x1="0" x2="100" y1={line} y2={line} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
            {active !== null && <line x1={x(active)} x2={x(active)} y1="0" y2="100" className="stroke-muted-foreground" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
            {block.series.map((series, s) => <path key={s} d={path(series.values)} fill="none" className={STROKE[s]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
          </svg>
          {block.series.map((series, s) => series.values.map((v, i) => v !== null && dot(series.values, i) && (
            <span key={`${s}-${i}`} aria-hidden className={cn('absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card', FILL[s])} style={{ left: `${x(i)}%`, top: `${y(v)}%` }} />
          )))}
          {active !== null && <Readout block={block} index={active} className={cn('top-0', x(active) > 50 ? 'left-0' : 'right-0')} />}
        </div>
        <div className={cn('mt-1 flex gap-2 text-[11px] text-muted-foreground', count === 1 ? 'justify-center' : 'justify-between')}>
          {xLabels.map((i) => <span key={i} className="truncate">{block.labels[i]}</span>)}
        </div>
      </div>
    </div>
  );
}

export function Chart({ block }: { block: ChartBlock }) {
  const t = useT();
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className="rounded-lg border border-border bg-card p-3">
      <figcaption className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {block.title && <span className="text-sm font-semibold">{block.title}</span>}
        {block.series.length > 1 && !asTable && block.series.map((series, s) => (
          <span key={s} className="flex items-center gap-1 text-xs text-muted-foreground">
            <span aria-hidden className={cn(block.kind === 'bar' ? 'size-2 rounded-[2px]' : 'h-0.5 w-3 rounded-full', FILL[s])} />{series.name}
          </span>
        ))}
        {block.series.length === 1 && !block.title && <span className="text-xs text-muted-foreground">{block.series[0].name}</span>}
        <button type="button" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}
          className="ml-auto rounded px-1.5 py-0.5 text-xs text-muted-foreground underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
          {asTable ? t('richReply.showChart') : t('richReply.showData')}
        </button>
      </figcaption>
      {asTable ? (
        <DataTable columns={['', ...block.series.map((s) => (block.unit ? `${s.name} (${block.unit})` : s.name))]}
          rows={block.labels.map((label, i) => [label, ...block.series.map((s) => formatValue(s.values[i]))])} />
      ) : block.kind === 'bar' ? <Bars block={block} /> : <Lines block={block} />}
    </figure>
  );
}
