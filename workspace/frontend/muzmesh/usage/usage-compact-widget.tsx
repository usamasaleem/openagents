'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, Cpu, EyeOff, Gauge } from 'lucide-react';
import { openExtensionView } from '../navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useT } from '@/lib/i18n';
import { useWorkspace } from '@/lib/workspace-context';
import { agentLabel } from '@/lib/helpers';
import { useUsageWidget } from './store';
import { setQuotaMode, shownPercent, useCardState, useQuotaMode, type QuotaMode } from './mode';
import { ArrowUpDown } from 'lucide-react';
import { DotDigits } from '../theme/dot-digits';
import type { UsageCompactAccount, UsageWidget } from './types';
import { countdownTo, formatPercent, formatTokens, formatUsd, providerShort } from './format';
import { HealthBadge, QuotaWindowBar, UsageAccountSheet, useNow } from './usage-account-sheet';

type Variant = 'composer' | 'sidebar' | 'panel' | 'profile' | 'directory';

interface Props {
  variant: Variant;
  agent?: string;
  showLabels?: boolean;
  className?: string;
  /** Rendered when the widget loaded and there is nothing to show. */
  fallback?: ReactNode;
}

function primaryWindow(account: UsageCompactAccount) {
  return account.windows.find((w) => w.usedPercent != null) || account.windows[0] || null;
}

/** The two limits people watch: the 5-hour window and the weekly one. Shown together, labelled, never merged. */
function limitWindows(account: UsageCompactAccount) {
  const five = account.windows.find((w) => w.key === 'five_hour' && w.usedPercent != null) || null;
  const week = account.windows.find((w) => w.key === 'seven_day' && w.usedPercent != null) || null;
  return { five, week };
}

/** Bar colour by how much is used, so it reads the same whether the bar shows used or left. */
function quotaFill(used: number) {
  return used >= 75 ? 'bg-[var(--ws-hot)]' : 'bg-[var(--ws-text)]';
}

function tone(percent: number) {
  return percent >= 75 ? 'text-[var(--ws-hot)]' : '';
}

function activityLine(widget: UsageWidget, t: ReturnType<typeof useT>): string | null {
  const a = widget.activity;
  if (!a) return null;
  const parts: string[] = [];
  if (a.modelId) parts.push(a.modelId);
  if (a.reasoningEffortEffective) parts.push(`${t('usage.effort')} ${a.reasoningEffortEffective}`);
  if (a.contextUsedPercent != null) parts.push(`${t('usage.context')} ${formatPercent(a.contextUsedPercent, 1)}${a.contextWindowSize ? ` / ${formatTokens(a.contextWindowSize)}` : ''}`);
  return parts.length ? parts.join(' · ') : null;
}

const METER_DOTS = 20;

/** A bar drawn as dots, so it belongs to the same family as the dot-matrix number above it. */
function DotMeter({ percent }: { percent: number | null }) {
  const lit = percent == null ? 0 : Math.max(percent > 0 ? 1 : 0, Math.round((percent / 100) * METER_DOTS));
  return (
    <svg className="ws-dots-svg w-full" viewBox={`0 0 ${METER_DOTS * 4 - 1} 3`} aria-hidden>
      {Array.from({ length: METER_DOTS }, (_, i) => <circle key={i} cx={i * 4 + 1.5} cy={1.5} r={1.4} opacity={i < lit ? 1 : 0.16} />)}
    </svg>
  );
}

/** One limit: a dot-matrix number, its unit, a dotted meter and the reset. Ember only when it needs you. */
function LimitBlock({ label, win, mode, now }: { label: string; win: ReturnType<typeof limitWindows>['five']; mode: QuotaMode; now: number }) {
  const t = useT();
  const used = win?.usedPercent ?? null;
  const shown = used != null ? Math.round(shownPercent(used, mode)) : null;
  const reset = win?.resetsAtMs != null && win.resetsAtMs > now ? countdownTo(win.resetsAtMs, now) : null;
  const tint = used != null && used >= 75 ? 'text-[var(--ws-hot)]' : 'text-[var(--ws-text)]';
  return (
    <div className="min-w-0">
      <div className="text-[13px] font-medium text-[var(--ws-muted)]">{label}</div>
      <div className={`mt-3 flex h-10 items-end gap-1.5 ${tint}`}>
        {shown != null ? <DotDigits className="block leading-none" value={shown} height={40} /> : <span className="text-[28px] leading-none">—</span>}
        {shown != null && <span className="text-[15px] font-semibold leading-none">%</span>}
      </div>
      <div className={`mt-4 ${tint}`}><DotMeter percent={shown} /></div>
      <div className="mt-2.5 text-[12px] tabular-nums text-[var(--ws-muted)]">{reset ? t('usage.resetsIn', { time: reset }) : '\u00a0'}</div>
    </div>
  );
}

/** The Today version: one tile per account, no frame of its own beyond the panel around it. */
export function UsagePanel({ accounts, attention, now, onOpen }: { accounts: UsageCompactAccount[]; attention: number; now: number; onOpen: (id: string) => void }) {
  const t = useT();
  const [mode] = useQuotaMode();
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[13px] text-[var(--ws-muted)]">
          {attention > 0 && <span className="flex items-center gap-1.5 font-medium text-[var(--ws-hot)]"><span className="size-1.5 rounded-full bg-[var(--ws-hot)]" aria-hidden />{t('usage.needsAttentionCount', { count: attention })}</span>}
        </span>
        <div role="group" aria-label={t('usage.toggleMode')} className="inline-flex rounded-full border border-[var(--ws-line-2)] p-0.5 text-[13px]">
          {(['used', 'left'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setQuotaMode(m)}
              className={`rounded-full px-3.5 py-1 transition-colors ${mode === m ? 'bg-[var(--ws-text)] font-medium text-black' : 'text-[var(--ws-muted)] hover:text-[var(--ws-text)]'}`}>
              {m === 'left' ? t('usage.modeLeft') : t('usage.modeUsed')}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-3">
        {accounts.slice(0, 6).map((account) => {
          const { five, week } = limitWindows(account);
          return (
            // The Today page rounds every button into a pill, so the tile sets its own radius inline.
            <button key={account.id} type="button" onClick={() => onOpen(account.id)} style={{ borderRadius: 'var(--ws-r-card)' }}
              className="flex min-w-0 flex-col items-stretch border border-[var(--ws-line)] bg-[var(--ws-raised)] p-5 text-left transition-colors hover:border-[var(--ws-line-2)] hover:bg-[var(--ws-hover)]">
              <div className="truncate text-[17px] font-semibold tracking-tight text-[var(--ws-text)]">{account.label}</div>
              <div className="truncate text-[13px] text-[var(--ws-muted)]">{account.accountEmail || '\u00a0'}</div>
              {five || week ? (
                <div className="mt-6 grid grid-cols-2 gap-5">
                  <LimitBlock label={t('usage.window5h')} win={five} mode={mode} now={now} />
                  <LimitBlock label={t('usage.window7d')} win={week} mode={mode} now={now} />
                </div>
              ) : <div className="mt-6 text-[13px] text-[var(--ws-muted)]">{t('usage.limitsPending')}</div>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function UsageCompactWidget({ variant, agent, showLabels = true, className, fallback }: Props) {
  const t = useT();
  const now = useNow(30_000);
  const { widget, loading } = useUsageWidget(agent || null);
  const [sheetAccount, setSheetAccount] = useState<string | null>(null);
  const [mode, toggleMode] = useQuotaMode();
  const [card, setCard] = useCardState();

  const goDashboard = () => { openExtensionView('usage'); };
  const sheet = (
    <UsageAccountSheet
      accountId={sheetAccount}
      onOpenChange={(open) => { if (!open) setSheetAccount(null); }}
      onChanged={() => { /* keep current widget until next poll */ }}
    />
  );

  if (!widget) {
    if (variant === 'profile' || variant === 'directory') return loading ? null : <>{fallback ?? null}</>;
    return null;
  }

  const accounts = widget.accounts;
  const primary = accounts[0] || null;
  const activity = activityLine(widget, t);
  const hasData = accounts.length > 0 || !!activity;
  if (!hasData) {
    if (variant === 'profile' || variant === 'directory') return <>{fallback ?? null}</>;
    return null;
  }

  if (variant === 'composer') {
    const win = primary ? primaryWindow(primary) : null;
    const limits = primary ? limitWindows(primary) : null;
    const resetWin = limits?.week ?? win;
    const reset = resetWin?.resetsAtMs != null && resetWin.resetsAtMs > now ? countdownTo(resetWin.resetsAtMs, now) : null;
    return (
      <>
        <button
          type="button"
          onClick={() => (primary ? setSheetAccount(primary.id) : goDashboard())}
          className={`flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-transparent px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground ${className || ''}`}
          title={t('usage.composerHint')}
          aria-label={t('usage.composerHint')}
        >
          <Gauge className="size-3.5 shrink-0" />
          {widget.activity?.modelId && <span className="max-w-28 truncate font-mono text-foreground/80">{widget.activity.modelId}</span>}
          {widget.activity?.contextUsedPercent != null && (
            <span className="shrink-0 tabular-nums">{t('usage.context')} {formatPercent(widget.activity.contextUsedPercent, 0)}</span>
          )}
          {limits && (limits.five || limits.week) ? (
            <>
              <span className={`shrink-0 tabular-nums ${limits.five ? tone(limits.five.usedPercent!) : ''}`}>{t('usage.limit5hShort')} {limits.five ? formatPercent(shownPercent(limits.five.usedPercent!, mode), 0) : '—'}</span>
              <span className={`shrink-0 tabular-nums font-medium ${limits.week ? tone(limits.week.usedPercent!) : ''}`}>{t('usage.limitWeekShort')} {limits.week ? formatPercent(shownPercent(limits.week.usedPercent!, mode), 0) : '—'}</span>
            </>
          ) : win?.usedPercent == null && primary ? (
            <span className="shrink-0">{t('usage.limitsPending')}</span>
          ) : win?.usedPercent != null && (
            <span className={`shrink-0 tabular-nums ${tone(win.usedPercent)}`}>
              {primary ? providerShort(primary.provider) : ''} {formatPercent(win.usedPercent, 0)}
            </span>
          )}
          {reset && <span className="hidden shrink-0 tabular-nums md:inline">{t('usage.resetsIn', { time: reset })}</span>}
          {widget.attentionCount > 0 && <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden />}
        </button>
        {sheet}
      </>
    );
  }

  if (variant === 'panel') {
    return (
      <div className={className}>
        <UsagePanel accounts={accounts} attention={widget.attentionCount} now={now} onOpen={setSheetAccount} />
        {sheet}
      </div>
    );
  }

  if (variant === 'sidebar') {
    if (!showLabels) {
      return (
        <div className={className}>
          <button
            type="button"
            onClick={goDashboard}
            className="flex h-8 w-full items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title={t('usage.title')}
            aria-label={t('usage.title')}
          >
            <Gauge className="size-4" />
            {widget.attentionCount > 0 && <span className="absolute size-1.5 translate-x-2.5 -translate-y-2.5 rounded-full bg-warning" aria-hidden />}
          </button>
          {sheet}
        </div>
      );
    }
    if (card === 'hidden') {
      return (
        <div className={className}>
          <button type="button" onClick={() => setCard('open')} className="flex w-full items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground">
            <Gauge className="size-3.5 shrink-0" /><span className="truncate">{t('usage.showCard')}</span>
            {widget.attentionCount > 0 && <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden />}
          </button>
        </div>
      );
    }
    const collapsed = card === 'collapsed';
    const used = accounts.flatMap((a) => { const l = limitWindows(a); return [l.five, l.week]; }).flatMap((w) => (w?.usedPercent != null ? [w.usedPercent] : []));
    const tightest = used.length ? Math.max(...used) : null;
    return (
      <div className={className}>
        <div className="ws-rim rounded-[32px] p-4" data-glow="graphite">
          <div className="flex items-center justify-between gap-1">
            <button type="button" onClick={goDashboard} className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold tracking-tight text-[var(--ws-text)] hover:text-white">
              <Gauge className="size-3.5 shrink-0 text-[var(--ws-muted)]" /><span className="truncate">{t('usage.title')}</span>
            </button>
            <div className="flex items-center gap-1">
              {!collapsed && <button type="button" onClick={toggleMode} className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] text-[var(--ws-muted)] hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]" title={t('usage.toggleMode')}>
                {mode === 'left' ? t('usage.modeLeft') : t('usage.modeUsed')}<ArrowUpDown className="size-2.5" />
              </button>}
              <button type="button" onClick={() => setCard(collapsed ? 'open' : 'collapsed')} className="rounded-full p-1 text-[var(--ws-muted)] hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]" aria-expanded={!collapsed} aria-label={collapsed ? t('usage.expandCard') : t('usage.collapseCard')} title={collapsed ? t('usage.expandCard') : t('usage.collapseCard')}>
                {collapsed ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              </button>
              <button type="button" onClick={() => setCard('hidden')} className="rounded-full p-1 text-[var(--ws-muted)] hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]" aria-label={t('usage.hideCard')} title={t('usage.hideCard')}>
                <EyeOff className="size-3.5" />
              </button>
            </div>
          </div>
          {!collapsed && tightest != null && (
            <div className="mt-3 px-2">
              <DotDigits className="block text-[var(--ws-text)]" value={shownPercent(tightest, mode)} height={32} />
              <div className="mt-2 text-[12px] text-[var(--ws-muted)]">{t(mode === 'left' ? 'usage.tightestLeft' : 'usage.tightestUsed')}</div>
            </div>
          )}
          {!collapsed && <div className="mt-3 space-y-1">
            {accounts.slice(0, 3).map((account) => {
              const { five, week } = limitWindows(account);
              const rows = [{ label: t('usage.limit5hShort'), key: 'five_hour', win: five }, { label: t('usage.limitWeekShort'), key: 'seven_day', win: week }];
              return (
                <button key={account.id} type="button" onClick={() => setSheetAccount(account.id)} className="block w-full rounded-[16px] p-2 text-left transition-colors hover:bg-[var(--ws-raised)]">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-[13px] font-medium text-[var(--ws-text)]">{account.label}</span>
                  </div>
                  {account.accountEmail && <div className="truncate text-[11px] text-[var(--ws-muted)]" title={account.accountEmail}>{account.accountEmail}</div>}
                  {rows.map(({ label, key, win }) => {
                    const fill = win?.usedPercent != null ? shownPercent(win.usedPercent, mode) : 0;
                    return (
                      <div key={key} className="mt-1.5 grid grid-cols-[1.75rem_minmax(0,1fr)_3.25rem_2.25rem] items-center gap-2 text-[11px] text-[var(--ws-muted)]">
                        <span>{label}</span>
                        <div className={win?.usedPercent != null ? 'h-1 overflow-hidden rounded-full bg-white/[0.08]' : 'h-0 border-t border-dashed border-white/20'}>
                          {win?.usedPercent != null && <div className={`h-full rounded-full ${quotaFill(win.usedPercent)}`} style={{ width: `${fill}%` }} />}
                        </div>
                        <span className="text-right tabular-nums" title={t('usage.resetsIn', { time: win?.resetsAtMs != null && win.resetsAtMs > now ? countdownTo(win.resetsAtMs, now) ?? '' : '—' })}>{win?.resetsAtMs != null && win.resetsAtMs > now ? countdownTo(win.resetsAtMs, now) : ''}</span>
                        <span className="text-right tabular-nums text-[var(--ws-text)]" title={win ? undefined : t('usage.noReading')}>{win?.usedPercent != null ? formatPercent(fill, 0) : '—'}</span>
                      </div>
                    );
                  })}
                  {!five && !week && <div className="mt-1 text-[11px] text-[var(--ws-muted)]">{t('usage.limitsPending')}</div>}
                </button>
              );
            })}
            {accounts.length === 0 && activity && <div className="truncate text-[11px] text-[var(--ws-muted)]">{activity}</div>}
          </div>}
          {widget.attentionCount > 0 && (
            <div className="mt-2 flex items-center gap-1.5 px-2 text-[11px] font-medium text-[var(--ws-hot)]">
              <span className="size-1.5 rounded-full bg-[var(--ws-hot)]" aria-hidden />
              <span>{t('usage.needsAttentionCount', { count: widget.attentionCount })}</span>
            </div>
          )}
        </div>
        {sheet}
      </div>
    );
  }

  if (variant === 'profile') {
    return (
      <div className={`space-y-2 ${className || ''}`}>
        {activity && (
          <div className="flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-xs">
            <Cpu className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 break-words">{activity}</span>
            {widget.activity?.modelReported === false && <Badge variant="outline" className="h-4 shrink-0 px-1.5 text-[10px]">{t('usage.notReported')}</Badge>}
          </div>
        )}
        {accounts.length === 0 ? (
          activity ? (
            <p className="text-[11px] text-muted-foreground">
              {t('usage.recordedActivityOnly', { tokens: formatTokens(widget.summary7d.totalTokens), cost: formatUsd(widget.summary7d.costUsd) })}
            </p>
          ) : <>{fallback ?? null}</>
        ) : (
          <div className="space-y-2">
            {accounts.slice(0, 2).map((account) => (
              <button key={account.id} type="button" onClick={() => setSheetAccount(account.id)} className="block w-full space-y-1.5 rounded-md border p-2.5 text-left transition-colors hover:bg-muted/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-xs font-medium">{account.label}</span>
                  <HealthBadge status={account.health.status} />
                </div>
                {account.windows.length > 0 ? account.windows.slice(0, 2).map((win) => <QuotaWindowBar key={win.key} win={win} now={now} />) : (
                  <p className="text-[11px] text-muted-foreground">{t('usage.noQuotaWindows')}</p>
                )}
                {account.windows.length === 0 && account.latestActivity?.modelId && (
                  <p className="truncate font-mono text-[11px] text-muted-foreground">{account.latestActivity.modelId}</p>
                )}
              </button>
            ))}
            {accounts.length > 2 && (
              <Button variant="link" size="xs" className="h-auto px-0" onClick={goDashboard}>{t('usage.moreAccounts', { count: accounts.length - 2 })}</Button>
            )}
          </div>
        )}
        {sheet}
      </div>
    );
  }

  // directory
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-2.5 py-1.5 ${className || ''}`}>
      <Gauge className="size-3.5 shrink-0 text-muted-foreground" />
      {accounts.slice(0, 3).map((account) => {
        const win = primaryWindow(account);
        return (
          <button key={account.id} type="button" onClick={() => setSheetAccount(account.id)} className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] hover:bg-background" title={account.label}>
            <span className="max-w-28 truncate font-medium">{account.label}</span>
            {win?.usedPercent != null && <span className="tabular-nums text-muted-foreground">{formatPercent(win.usedPercent, 0)}</span>}
          </button>
        );
      })}
      {accounts.length === 0 && activity && <span className="truncate text-[11px] text-muted-foreground">{activity}</span>}
      {accounts.length === 0 && !activity && (
        <span className="text-[11px] text-muted-foreground">{t('usage.noWidgetActivity')}</span>
      )}
      <Button variant="link" size="xs" className="ms-auto h-auto px-0 text-[11px]" onClick={goDashboard}>
        {t('usage.openDashboard')}<ChevronRight data-icon="inline-end" />
      </Button>
      {sheet}
    </div>
  );
}

/** The non-builtin agents taking part in a thread, in thread order. */
export function threadAgentNames(participants: string[], agents: { agentName: string; builtin?: boolean }[]): string[] {
  const known = new Map(agents.map((a) => [a.agentName, a]));
  return participants.filter((name, i) => known.has(name) && !known.get(name)!.builtin && participants.indexOf(name) === i);
}

const INLINE_AGENTS = 3;

/** One agent's limits in a multi-agent thread: its own account only, never someone else's. */
function AgentLimitChip({ name, label, focused, onOpen }: { name: string; label: string; focused: boolean; onOpen: (accountId: string) => void }) {
  const t = useT();
  const [mode] = useQuotaMode();
  const { widget } = useUsageWidget(name);
  const primary = widget?.accounts[0] || null;
  const limits = primary ? limitWindows(primary) : null;
  const pct = (w: { usedPercent: number | null } | null) => (w ? formatPercent(shownPercent(w.usedPercent!, mode), 0) : '—');
  return (
    <button
      type="button"
      onClick={() => primary && onOpen(primary.id)}
      disabled={!primary}
      data-agent={name}
      aria-current={focused || undefined}
      className={`flex min-w-0 shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors enabled:hover:bg-muted ${focused ? 'border-border text-foreground' : 'border-transparent text-muted-foreground'}`}
      title={primary ? `${label}: ${primary.label}${primary.accountEmail ? ` (${primary.accountEmail})` : ''}` : `${label}: ${t('usage.limitsPending')}`}
    >
      <span className="max-w-24 truncate font-medium">{label}</span>
      {limits && (limits.five || limits.week) ? (
        <>
          <span className={`tabular-nums ${limits.five ? tone(limits.five.usedPercent!) : ''}`}>{t('usage.limit5hShort')} {pct(limits.five)}</span>
          <span className={`tabular-nums ${limits.week ? tone(limits.week.usedPercent!) : ''}`}>{t('usage.limitWeekShort')} {pct(limits.week)}</span>
        </>
      ) : (
        <span className="tabular-nums">—</span>
      )}
    </button>
  );
}

/** Every agent in the thread side by side, the @mentioned one highlighted. */
function ThreadAgentChips({ names, labels, focus, className }: { names: string[]; labels: Map<string, string>; focus?: string | null; className?: string }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [sheetAccount, setSheetAccount] = useState<string | null>(null);
  const shown = expanded ? names : names.slice(0, INLINE_AGENTS);
  const hidden = names.length - shown.length;
  return (
    <div className={`flex min-w-0 max-w-full flex-wrap items-center gap-0.5 ${className || ''}`} aria-label={t('usage.composerHint')}>
      <Gauge className="size-3.5 shrink-0 text-muted-foreground" />
      {shown.map((name) => (
        <AgentLimitChip key={name} name={name} label={labels.get(name) || name} focused={focus === name} onOpen={setSheetAccount} />
      ))}
      {hidden > 0 && (
        <button type="button" onClick={() => setExpanded(true)} className="rounded-full px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted">
          {t('usage.moreAgents', { count: hidden })}
        </button>
      )}
      <UsageAccountSheet accountId={sheetAccount} onOpenChange={(open) => { if (!open) setSheetAccount(null); }} onChanged={() => {}} />
    </div>
  );
}

/**
 * Compact pill for the composer toolbar. In a thread with several agents it shows one chip per
 * agent, each with that agent's own account; with one agent it shows that agent's account even
 * before it is @mentioned.
 */
export function UsageComposerWidget({ className, agent, channel }: { className?: string; agent?: string | null; channel?: string | null }) {
  const { sessions = [], agents = [] } = useWorkspace();
  const session = channel ? sessions.find((s) => s.sessionId === channel) : undefined;
  const names = threadAgentNames(session?.participants ?? [], agents);
  if (names.length > 1) {
    const labels = new Map(agents.map((a) => [a.agentName, agentLabel(a)]));
    return <ThreadAgentChips names={names} labels={labels} focus={agent} className={className} />;
  }
  return <UsageCompactWidget variant="composer" className={className} agent={agent || names[0] || undefined} />;
}

/** Compact card for the workspace sidebar rail. */
export function UsageSidebarWidget({ showLabels }: { showLabels: boolean }) {
  return <UsageCompactWidget variant="sidebar" showLabels={showLabels} />;
}

/** Compact widget for the agent profile settings panel. */
export function UsageAgentProfileWidget({ agent, fallback }: { agent: string; fallback?: ReactNode }) {
  return <UsageCompactWidget variant="profile" agent={agent} fallback={fallback} />;
}

/** Compact widget for the agent management directory header. */
export function UsageDirectoryWidget() {
  return <UsageCompactWidget variant="directory" />;
}
