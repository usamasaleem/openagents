'use client';

/** The trusted component registry: one component per contract block type. */
import { useContext, type ReactNode } from 'react';
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Circle, CircleDot, Info, OctagonAlert, Square, SquareCheck } from 'lucide-react';
import { MermaidBlock } from '@/components/chat/mermaid-block';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Chart } from './chart';
import { RichForm } from './form';
import { RichReplyContext } from './reply';
import type { Block } from './schema';
import { DataTable } from './table';

type Of<T extends Block['type']> = Extract<Block, { type: T }>;
export type RenderMarkdown = (text: string) => ReactNode;

const GOOD = 'text-emerald-700 dark:text-emerald-400';
const BAD = 'text-red-700 dark:text-red-400';

const Title = ({ children }: { children?: string }) => (children ? <div className="mb-1 text-sm font-semibold">{children}</div> : null);

function Metrics({ items }: Of<'metric'>) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
      {items.map((metric, i) => {
        const Arrow = metric.trend === 'up' ? ArrowUp : metric.trend === 'down' ? ArrowDown : ArrowRight;
        return (
          <div key={i} className="rounded-lg border border-border bg-card p-3">
            <dt className="text-xs text-muted-foreground">{metric.label}</dt>
            <dd className="text-xl font-semibold break-words">{metric.value}</dd>
            {(metric.delta || metric.trend) && (
              <dd className={cn('flex items-center gap-1 text-xs', metric.tone === 'good' ? GOOD : metric.tone === 'bad' ? BAD : 'text-muted-foreground')}>
                {metric.trend && <Arrow aria-label={metric.trend} className="size-3" />}{metric.delta}
              </dd>
            )}
            {metric.note && <dd className="text-xs text-muted-foreground">{metric.note}</dd>}
          </div>
        );
      })}
    </dl>
  );
}

function Progress({ items }: Of<'progress'>) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item, i) => {
        const percent = Math.round(Math.max(0, Math.min(1, item.value / item.max)) * 100);
        return (
          <li key={i}>
            <div className="mb-1 flex justify-between gap-2 text-xs">
              <span>{item.label}{item.note && <span className="text-muted-foreground"> · {item.note}</span>}</span>
              <span className="text-muted-foreground tabular-nums">{percent}%</span>
            </div>
            <div role="progressbar" aria-label={item.label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Comparison({ title, options }: Of<'comparison'>) {
  const t = useT();
  return (
    <div>
      <Title>{title}</Title>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-2">
        {options.map((option, i) => (
          <div key={i} className={cn('rounded-lg border bg-card p-3 text-sm', option.recommended ? 'border-primary' : 'border-border')}>
            <div className="font-semibold">{option.name}</div>
            {option.recommended && <div className="text-xs font-medium text-primary">{t('richReply.recommended')}</div>}
            {option.summary && <p className="mt-1 text-muted-foreground">{option.summary}</p>}
            {[{ points: option.pros, mark: '+', label: t('richReply.pro'), tone: GOOD }, { points: option.cons, mark: '−', label: t('richReply.con'), tone: BAD }].map((side) => (
              side.points.length > 0 && (
                <ul key={side.mark} className="mt-1">
                  {side.points.map((point, p) => (
                    <li key={p} className="flex gap-1.5">
                      <span aria-label={side.label} className={side.tone}>{side.mark}</span><span>{point}</span>
                    </li>
                  ))}
                </ul>
              )
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const STEP = { done: [CheckCircle2, GOOD], active: [CircleDot, 'text-primary'], pending: [Circle, 'text-muted-foreground'], blocked: [OctagonAlert, BAD] } as const;

function Timeline({ title, items }: Of<'timeline'>) {
  const t = useT();
  return (
    <div>
      <Title>{title}</Title>
      <ol className="flex flex-col gap-2">
        {items.map((step, i) => {
          const [Icon, tone] = STEP[step.status];
          return (
            <li key={i} className="flex gap-2 text-sm">
              <Icon aria-label={t(`richReply.status.${step.status}`)} className={cn('mt-0.5 size-4 shrink-0', tone)} />
              <div className="min-w-0">
                <div className="font-medium">{step.title}{step.time && <span className="ml-2 text-xs font-normal text-muted-foreground">{step.time}</span>}</div>
                {step.detail && <div className="text-muted-foreground">{step.detail}</div>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Checklist({ title, items }: Of<'checklist'>) {
  const t = useT();
  return (
    <div>
      <Title>{title}</Title>
      <ul className="flex flex-col gap-1">
        {items.map((item, i) => {
          const Icon = item.done ? SquareCheck : Square;
          return (
            <li key={i} className="flex gap-2 text-sm">
              <Icon aria-label={t(item.done ? 'richReply.status.done' : 'richReply.status.pending')} className={cn('mt-0.5 size-4 shrink-0', item.done ? GOOD : 'text-muted-foreground')} />
              <span>{item.text}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const CALLOUT = { info: [Info, 'border-border'], success: [CheckCircle2, 'border-emerald-600/50'], warning: [AlertTriangle, 'border-amber-500/60'], error: [OctagonAlert, 'border-destructive/60'] } as const;

function Callout({ tone, title, text }: Of<'callout'>) {
  const t = useT();
  const [Icon, border] = CALLOUT[tone];
  return (
    <div role="note" className={cn('flex gap-2 rounded-lg border bg-card p-3 text-sm', border)}>
      <Icon aria-label={t(`richReply.tone.${tone}`)} className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        {title && <div className="font-semibold">{title}</div>}
        <div className="whitespace-pre-wrap">{text}</div>
      </div>
    </div>
  );
}

function Actions({ buttons }: Of<'actions'>) {
  const t = useT();
  const reply = useContext(RichReplyContext);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {buttons.map((button, i) => (
        <Button key={i} type="button" size="sm" variant={button.primary ? 'default' : 'outline'} disabled={!reply}
          title={reply ? button.text : t('richReply.threadOnly')} onClick={() => reply?.(button.text)}>
          {button.label}
        </Button>
      ))}
    </div>
  );
}

function Fallback({ reason, raw }: Of<'invalid'>) {
  const t = useT();
  return (
    <details className="rounded-md border border-dashed border-border p-2 text-xs text-muted-foreground">
      <summary className="cursor-pointer">{t('richReply.invalid')} ({reason})</summary>
      <pre className="mt-2 max-h-60 overflow-auto font-mono">{raw}</pre>
    </details>
  );
}

export function RichBlock({ block, renderMarkdown }: { block: Block; renderMarkdown: RenderMarkdown }) {
  switch (block.type) {
    case 'markdown': return <div>{renderMarkdown(block.text)}</div>;
    case 'metric': return <Metrics {...block} />;
    case 'progress': return <Progress {...block} />;
    case 'chart': return <Chart block={block} />;
    case 'table': return <DataTable title={block.title} columns={block.columns} rows={block.rows} />;
    case 'comparison': return <Comparison {...block} />;
    case 'timeline': return <Timeline {...block} />;
    case 'checklist': return <Checklist {...block} />;
    case 'diagram': return <MermaidBlock chart={block.mermaid} deferErrors={false} />;
    case 'callout': return <Callout {...block} />;
    case 'form': return <RichForm block={block} />;
    case 'actions': return <Actions {...block} />;
    case 'invalid': return <Fallback {...block} />;
    case 'tabs': return (
      <Tabs defaultValue="0">
        <div className="max-w-full overflow-x-auto">
          <TabsList>{block.tabs.map((tab, i) => <TabsTrigger key={i} value={String(i)}>{tab.label}</TabsTrigger>)}</TabsList>
        </div>
        {block.tabs.map((tab, i) => (
          <TabsContent key={i} value={String(i)} className="flex flex-col gap-3">
            {tab.blocks.map((inner, j) => <RichBlock key={j} block={inner} renderMarkdown={renderMarkdown} />)}
          </TabsContent>
        ))}
      </Tabs>
    );
  }
}
