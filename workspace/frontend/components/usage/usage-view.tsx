'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, Bell, Gauge, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { DetailHeader } from '@/components/layout/app-header';
import { useLayout } from '@/components/layout/layout-context';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Spinner } from '@/components/ui/spinner';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { workspaceApi } from '@/lib/api';
import { useT, type MessageKey } from '@/lib/i18n';
import { invalidateUsage } from '@/lib/usage-store';
import type {
  UsageAccount,
  UsageAccountDetail,
  UsageAdminMonitoring,
  UsageAlert,
  UsageHistoryPoint,
  UsageNotificationPrefs,
  UsageOverview,
  UsageRollup,
} from '@/lib/usage-types';
import {
  alertTypeKey, authKindKey, countdownTo, formatPercent, formatTokens, formatUsd,
  providerKey, providerShort, quotaTone, reasonKey, relativeTime, windowLabel,
} from './format';
import { CreditsLine, HealthBadge, Stat, UsageAccountSheet, useNow } from './usage-account-sheet';

const RANGES = ['24h', '7d', '30d', '90d', 'all'] as const;
const PROVIDER_OPTIONS = ['claude_code', 'codex', 'opencode', 'openrouter', 'deepseek', 'custom'] as const;
const SOURCE_OPTIONS = ['local_history', 'provider_stream', 'openagents_run', 'server'] as const;
const ALL = '__all__';

type RangeKey = (typeof RANGES)[number];

function rangeKey(range: string): MessageKey {
  switch (range) {
    case '24h': return 'usage.range24h';
    case '7d': return 'usage.range7d';
    case '30d': return 'usage.range30d';
    case '90d': return 'usage.range90d';
    default: return 'usage.rangeAll';
  }
}

function sourceLabel(source: string, t: (k: MessageKey) => string): string {
  switch (source) {
    case 'local_history': return t('usage.sourceLocalHistory');
    case 'provider_stream': return t('usage.sourceProviderStream');
    case 'openagents_run': return t('usage.sourceRun');
    case 'server': return t('usage.sourceServer');
    default: return source;
  }
}

interface AccountCardProps {
  account: UsageAccount;
  now: number;
  onOpen: (id: string) => void;
}

export function UsageAccountCard({ account, now, onOpen }: AccountCardProps) {
  const t = useT();
  const la = account.latestActivity;
  const primary = account.windows[0];
  const reset = primary?.resetsAtMs != null ? countdownTo(primary.resetsAtMs, now) : null;
  return (
    <button
      type="button"
      onClick={() => onOpen(account.id)}
      className="group flex w-full flex-col gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:border-foreground/20 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t('usage.openAccount', { label: account.label })}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-semibold">{account.label}</span>
            {account.scope === 'workspace' && <Badge variant="info" className="h-4 px-1.5 text-[10px]">{t('usage.workspaceKey')}</Badge>}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
            <span>{t(providerKey(account.provider))}</span>
            <span>·</span>
            <span>{t(authKindKey(account.authKind))}</span>
            {account.planType && <><span>·</span><span>{account.planType}</span></>}
            {!account.isOwn && account.ownerEmail && <><span>·</span><span className="truncate">{account.ownerEmail}</span></>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <HealthBadge status={account.health.status} />
          {account.visibility !== 'workspace' && (
            <span className="text-[10px] text-muted-foreground">{t(account.visibility === 'private' ? 'usage.visibilityPrivate' : 'usage.visibilityAdmins')}</span>
          )}
        </div>
      </div>

      {account.windows.length > 0 ? (
        <div className="space-y-2.5">
          {account.windows.slice(0, 3).map((win) => (
            <div key={win.key} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="min-w-0 truncate font-medium">{windowLabel(win, t)}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {win.usedPercent != null ? formatPercent(win.usedPercent, 1) : t('usage.unavailable')}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={win.usedPercent ?? undefined} aria-label={windowLabel(win, t)}>
                {win.usedPercent != null && (
                  <div className={`h-full rounded-full transition-all ${quotaTone(win.usedPercent)}`} style={{ width: `${Math.max(0, Math.min(100, win.usedPercent))}%` }} />
                )}
              </div>
              {win.resetsAt && (
                <div className="text-[10px] text-muted-foreground">
                  {win.resetsAtMs != null && reset ? t('usage.resetsIn', { time: countdownTo(win.resetsAtMs, now) || '—' }) : t('usage.resetsAt', { time: new Date(win.resetsAt).toLocaleString() })}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
          {t('usage.noQuotaWindows')}
          {account.unavailable.includes('subscription_windows')
            ? ` — ${t(reasonKey(account.capabilities.subscription_windows?.reason))}`
            : ''}
        </p>
      )}

      <CreditsLine credits={account.credits} />

      {la && (la.modelId || la.contextUsedPercent != null) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
          {la.modelId && <span className="font-mono text-foreground/80">{la.modelId}</span>}
          {la.reasoningEffortEffective && <span>{t('usage.effort')} {la.reasoningEffortEffective}</span>}
          {la.contextUsedPercent != null && <span>{t('usage.context')} {formatPercent(la.contextUsedPercent, 1)}</span>}
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 border-t pt-2 text-[11px] text-muted-foreground">
        <span>{account.health.lastSuccessAt ? `${t('usage.updated')} ${relativeTime(account.health.lastSuccessAt)} ${t('usage.ago')}` : t('usage.neverSynced')}</span>
        <span className="opacity-0 transition-opacity group-hover:opacity-100">{t('usage.openDetail')} →</span>
      </div>
    </button>
  );
}

function HistoryChart({ history, granularity }: { history: UsageHistoryPoint[]; granularity: string }) {
  const t = useT();
  const max = Math.max(1, ...history.map((h) => h.totalTokens));
  const hasData = history.some((h) => h.totalTokens > 0 || h.costUsd > 0);
  const label = (h: UsageHistoryPoint) => {
    const d = new Date(h.start);
    if (granularity === 'month') return d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  if (!hasData) return <p className="text-xs text-muted-foreground">{t('usage.noActivity')}</p>;
  return (
    <div className="space-y-2">
      <div className="flex h-36 items-end gap-1" role="img" aria-label={t('usage.historyTitle')}>
        {history.map((h) => {
          const height = h.totalTokens > 0 ? Math.max(2, Math.round((h.totalTokens / max) * 100)) : 0;
          return (
            <div key={h.bucket} className="group flex h-full min-w-0 flex-1 flex-col justify-end gap-1">
              <div
                className="w-full rounded-t-sm bg-primary/60 transition-colors group-hover:bg-primary"
                style={{ height: `${height}%` }}
                title={`${label(h)} · ${formatTokens(h.totalTokens)} ${t('usage.tokens')} · ${formatUsd(h.costUsd)}`}
              />
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span>{history.length ? label(history[0]) : ''}</span>
        <span>{t('usage.peak')}: {formatTokens(max)}</span>
        <span>{history.length ? label(history[history.length - 1]) : ''}</span>
      </div>
    </div>
  );
}

function ModelDistribution({ rows }: { rows: UsageOverview['summary']['modelDistribution'] }) {
  const t = useT();
  if (!rows.length) return <p className="text-xs text-muted-foreground">{t('usage.noModels')}</p>;
  return (
    <div className="space-y-2">
      {rows.slice(0, 8).map((row) => {
        const share = row.share != null ? Math.max(0, Math.min(100, row.share * 100)) : (row.totalTokens > 0 ? 2 : 0);
        return (
          <div key={row.modelId} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="min-w-0 truncate font-mono">{row.modelId}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {formatTokens(row.totalTokens)}{row.share != null ? ` · ${formatPercent(row.share * 100, 1)}` : ''}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary/70" style={{ width: `${share}%` }} />
            </div>
            {row.providers.length > 0 && (
              <div className="text-[10px] text-muted-foreground">{row.providers.map((p) => providerShort(p)).join(', ')}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function BreakdownTable({ rows, empty, keyHeader, labelHeader }: {
  rows: { key: string; label: string; roll: UsageRollup; extra?: string }[];
  empty: string;
  keyHeader: string;
  labelHeader: string;
}) {
  const t = useT();
  if (!rows.length) return <p className="text-xs text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b text-left text-[11px] text-muted-foreground">
            <th className="py-1.5 pr-3 font-medium">{keyHeader}</th>
            <th className="py-1.5 pr-3 text-right font-medium">{labelHeader}</th>
            <th className="py-1.5 pr-3 text-right font-medium">{t('usage.inputTokens')}</th>
            <th className="py-1.5 pr-3 text-right font-medium">{t('usage.outputTokens')}</th>
            <th className="py-1.5 pr-3 text-right font-medium">{t('usage.cachedTokens')}</th>
            <th className="py-1.5 text-right font-medium">{t('usage.estimatedCost')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-border/50 last:border-0">
              <td className="max-w-56 truncate py-1.5 pr-3 font-medium">{row.label}{row.extra ? <span className="ms-1.5 font-normal text-muted-foreground">{row.extra}</span> : null}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{formatTokens(row.roll.totalTokens)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{formatTokens(row.roll.inputTokens)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{formatTokens(row.roll.outputTokens)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{formatTokens(row.roll.cachedReadTokens)}</td>
              <td className="py-1.5 text-right tabular-nums">{formatUsd(row.roll.estimatedCostUsd || row.roll.providerReportedCostUsd || row.roll.costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AlertRow({ alert, accountLabel }: { alert: UsageAlert; accountLabel: string | null }) {
  const t = useT();
  return (
    <div className="flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={alert.type === 'threshold' || alert.type === 'spend_threshold' ? 'warning' : alert.type === 'reset' ? 'success' : 'destructive'} className="h-4 px-1.5 text-[10px]">
            {t(alertTypeKey(alert.type))}
          </Badge>
          {alert.threshold != null && <span className="tabular-nums">{alert.threshold}%</span>}
          {accountLabel && <span className="truncate text-muted-foreground">{accountLabel}</span>}
        </div>
        <div className="mt-0.5 text-[11px] text-muted-foreground">
          {alert.windowKey ? `${alert.windowKey} · ` : ''}{alert.firedAt ? `${relativeTime(alert.firedAt)} ${t('usage.ago')}` : ''}
        </div>
      </div>
    </div>
  );
}

function PrefsEditor({ prefs, onSaved }: { prefs: UsageNotificationPrefs; onSaved: (next: UsageNotificationPrefs) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<UsageNotificationPrefs>(prefs);
  const [saving, setSaving] = useState(false);
  const [thresholdInput, setThresholdInput] = useState(prefs.thresholds.join(', '));
  const [spendInput, setSpendInput] = useState(prefs.spendThresholdUsd != null ? String(prefs.spendThresholdUsd) : '');
  const [balanceInput, setBalanceInput] = useState(prefs.lowBalanceUsd != null ? String(prefs.lowBalanceUsd) : '');

  useEffect(() => {
    setDraft(prefs);
    setThresholdInput(prefs.thresholds.join(', '));
    setSpendInput(prefs.spendThresholdUsd != null ? String(prefs.spendThresholdUsd) : '');
    setBalanceInput(prefs.lowBalanceUsd != null ? String(prefs.lowBalanceUsd) : '');
  }, [prefs]);

  const save = async () => {
    const thresholds = thresholdInput.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0 && n <= 100);
    const spend = spendInput.trim() === '' ? null : Number(spendInput);
    const balance = balanceInput.trim() === '' ? null : Number(balanceInput);
    const next: UsageNotificationPrefs = {
      ...draft,
      thresholds: thresholds.length ? thresholds : draft.thresholds,
      spendThresholdUsd: spend != null && Number.isFinite(spend) && spend >= 0 ? spend : null,
      lowBalanceUsd: balance != null && Number.isFinite(balance) && balance >= 0 ? balance : null,
    };
    setSaving(true);
    try {
      const res = await workspaceApi.saveUsageNotificationPrefs(next);
      onSaved(res.prefs);
      setDraft(res.prefs);
      toast.success(t('usage.prefsSaved'));
    } catch {
      toast.error(t('usage.saveFailed'));
    } finally { setSaving(false); }
  };

  const dirty = JSON.stringify(draft) !== JSON.stringify(prefs)
    || thresholdInput !== prefs.thresholds.join(', ')
    || spendInput !== (prefs.spendThresholdUsd != null ? String(prefs.spendThresholdUsd) : '')
    || balanceInput !== (prefs.lowBalanceUsd != null ? String(prefs.lowBalanceUsd) : '');

  const toggle = (key: keyof Pick<UsageNotificationPrefs, 'push' | 'resets' | 'rateLimit' | 'authExpiry' | 'connectivity'>) => (checked: boolean) => {
    setDraft((prev) => ({ ...prev, [key]: checked }));
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {([
          ['push', 'usage.prefPush'],
          ['resets', 'usage.prefResets'],
          ['rateLimit', 'usage.prefRateLimit'],
          ['authExpiry', 'usage.prefAuthExpiry'],
          ['connectivity', 'usage.prefConnectivity'],
        ] as const).map(([key, labelKey]) => (
          <label key={key} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
            <span>{t(labelKey)}</span>
            <Switch size="sm" checked={draft[key]} onCheckedChange={toggle(key)} aria-label={t(labelKey)} />
          </label>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="space-y-1 text-xs">
          <span className="text-muted-foreground">{t('usage.prefThresholds')}</span>
          <Input value={thresholdInput} onChange={(e) => setThresholdInput(e.target.value)} placeholder="75, 90, 100" aria-label={t('usage.prefThresholds')} />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-muted-foreground">{t('usage.prefSpend')}</span>
          <Input value={spendInput} onChange={(e) => setSpendInput(e.target.value)} inputMode="decimal" placeholder="10" aria-label={t('usage.prefSpend')} />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-muted-foreground">{t('usage.prefLowBalance')}</span>
          <Input value={balanceInput} onChange={(e) => setBalanceInput(e.target.value)} inputMode="decimal" placeholder="5" aria-label={t('usage.prefLowBalance')} />
        </label>
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">{t('usage.prefHint')}</p>
        <Button size="sm" disabled={saving || !dirty} onClick={() => void save()}>
          {saving && <Spinner data-icon="inline-start" />}{t('usage.save')}
        </Button>
      </div>
    </div>
  );
}

export function UsageView() {
  const t = useT();
  const { openView } = useLayout();
  const now = useNow(30_000);
  const [range, setRange] = useState<RangeKey>('30d');
  const [provider, setProvider] = useState<string>(ALL);
  const [source, setSource] = useState<string>(ALL);
  const [agent, setAgent] = useState<string>(ALL);
  const [project, setProject] = useState<string>(ALL);
  const [overview, setOverview] = useState<UsageOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<UsageNotificationPrefs | null>(null);
  const [admin, setAdmin] = useState<UsageAdminMonitoring | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [projectInput, setProjectInput] = useState('');

  const load = useCallback(async (opts: { silent?: boolean } = {}) => {
    if (!opts.silent) setLoading(true);
    try {
      const data = await workspaceApi.getUsageOverview({
        range,
        provider: provider !== ALL ? provider : undefined,
        source: source !== ALL ? source : undefined,
        agent: agent !== ALL ? agent : undefined,
        project: project !== ALL ? project : undefined,
      });
      setOverview(data);
      setFailed(false);
      if (data.viewer.isAdmin) {
        setAdminLoading(true);
        try { setAdmin(await workspaceApi.getUsageAdminMonitoring()); } catch { /* admin panel is best-effort */ }
        finally { setAdminLoading(false); }
      } else {
        setAdmin(null);
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [range, provider, source, agent, project]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let active = true;
    void workspaceApi.getUsageNotificationPrefs().then((res) => { if (active) setPrefs(res.prefs); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await workspaceApi.refreshUsage({
        provider: provider !== ALL ? provider : undefined,
      });
      invalidateUsage();
      await load({ silent: true });
      toast.success(t('usage.refreshed', { server: res.serverAccountsRefreshed, devices: res.devicesRequested }));
    } catch {
      toast.error(t('usage.refreshFailed'));
    } finally { setRefreshing(false); }
  };

  const summary = overview?.summary;
  const totals = summary?.totals;
  const agentOptions = useMemo(() => {
    const names = new Set<string>();
    for (const a of summary?.byAgent || []) if (a.agentName && a.agentName !== '(unattributed)') names.add(a.agentName);
    return Array.from(names);
  }, [summary]);
  const projectOptions = useMemo(() => (summary?.byProject || []).map((p) => ({ key: p.projectKey, label: p.projectLabel })), [summary]);

  const clearFilters = () => {
    setProvider(ALL); setSource(ALL); setAgent(ALL); setProject(ALL); setProjectInput('');
  };
  const hasFilter = provider !== ALL || source !== ALL || agent !== ALL || project !== ALL;
  const accountLabel = useCallback((id: string) => overview?.accounts.find((a) => a.id === id)?.label || null, [overview]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DetailHeader
        titleInHeader
        title={<div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-sm font-semibold">{t('usage.title')}</h2>
        </div>}
      >
        <Button size="sm" variant="outline" onClick={() => void handleRefresh()} disabled={refreshing || loading}>
          {refreshing ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
          <span className="hidden sm:inline">{t('usage.refresh')}</span>
        </Button>
      </DetailHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5 sm:px-6">
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{t('usage.subtitle')}</p>
            {overview && (
              <p className="text-[11px] text-muted-foreground">
                {t('usage.generatedAt', { time: new Date(overview.generatedAt).toLocaleString() })}
                {' · '}{t('usage.granularityLabel', { granularity: overview.granularity })}
                {totals ? ` · ${t('usage.eventsCount', { count: totals.events })}` : ''}
              </p>
            )}
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2.5">
            <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5" role="group" aria-label={t('usage.rangeLabel')}>
              {RANGES.map((r) => (
                <Button
                  key={r}
                  size="xs"
                  variant={range === r ? 'secondary' : 'ghost'}
                  className="h-7 px-2 text-xs"
                  aria-pressed={range === r}
                  onClick={() => setRange(r)}
                >
                  {t(rangeKey(r))}
                </Button>
              ))}
            </div>
            <Select value={provider} onValueChange={setProvider}>
              <SelectTrigger className="h-8 w-40 text-xs" aria-label={t('usage.filterProvider')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={ALL}>{t('usage.filterAllProviders')}</SelectItem>
                  {PROVIDER_OPTIONS.map((p) => <SelectItem key={p} value={p}>{providerShort(p)}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Select value={source} onValueChange={setSource}>
              <SelectTrigger className="h-8 w-40 text-xs" aria-label={t('usage.filterSource')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={ALL}>{t('usage.filterAllSources')}</SelectItem>
                  {SOURCE_OPTIONS.map((s) => <SelectItem key={s} value={s}>{sourceLabel(s, t)}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Select value={agent} onValueChange={setAgent}>
              <SelectTrigger className="h-8 w-40 text-xs" aria-label={t('usage.filterAgent')}>
                <span className="truncate">{agent === ALL ? t('usage.filterAllAgents') : agent}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={ALL}>{t('usage.filterAllAgents')}</SelectItem>
                  {agentOptions.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            {projectOptions.length > 0 ? (
              <Select value={project} onValueChange={setProject}>
                <SelectTrigger className="h-8 w-44 text-xs" aria-label={t('usage.filterProject')}>
                  <span className="truncate">{project === ALL ? t('usage.filterAllProjects') : projectOptions.find((p) => p.key === project)?.label || project}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={ALL}>{t('usage.filterAllProjects')}</SelectItem>
                    {projectOptions.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
            ) : (
              <Input
                value={projectInput}
                onChange={(e) => { setProjectInput(e.target.value); const v = e.target.value.trim(); setProject(v || ALL); }}
                placeholder={t('usage.filterProjectPlaceholder')}
                aria-label={t('usage.filterProject')}
                className="h-8 w-44 text-xs"
              />
            )}
            {hasFilter && (
              <Button size="xs" variant="ghost" className="h-8" onClick={clearFilters}>{t('usage.clearFilters')}</Button>
            )}
            <span className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
              {loading && <Spinner />}{failed && <span role="alert" className="text-destructive">{t('usage.loadFailed')}</span>}
            </span>
          </div>

          {!overview && loading ? (
            <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground"><Spinner />{t('common.loading')}</div>
          ) : !overview ? (
            <div className="space-y-2 py-8">
              <p role="alert" className="text-sm text-destructive">{t('usage.loadFailed')}</p>
              <Button variant="outline" size="sm" onClick={() => void load()}>{t('usage.reload')}</Button>
            </div>
          ) : (
            <>
              {failed && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs">
                  <span role="alert">{t('usage.staleData')}</span>
                  <Button size="xs" variant="outline" onClick={() => void load()}>{t('usage.reload')}</Button>
                </div>
              )}

              {/* Attention */}
              {(overview.attention.length > 0 || overview.recentAlerts.length > 0) && (
                <div className="rounded-xl border border-warning/40 bg-warning/5 p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
                    <AlertTriangle className="size-3.5 text-warning" />
                    {t('usage.attentionTitle')}
                    <Badge variant="warning" className="ms-1 h-4 px-1.5 text-[10px]">{overview.attention.length + overview.recentAlerts.length}</Badge>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {overview.recentAlerts.slice(0, 6).map((a, i) => (
                      <AlertRow key={a.id || `alert-${i}`} alert={a} accountLabel={accountLabel(a.accountId)} />
                    ))}
                  </div>
                </div>
              )}

              {/* Totals */}
              {totals && (
                <section className="space-y-2" aria-label={t('usage.summaryTitle')}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Gauge className="size-4" />{t('usage.summaryTitle')}</h3>
                    <span className="text-[11px] text-muted-foreground">
                      {t('usage.twoPlanes', { accounts: overview.planes.providerReported.observedAccounts, reported: overview.planes.providerReported.accountCount, events: overview.planes.locallyRecorded.events })}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    <Stat label={t('usage.totalTokens')} value={formatTokens(totals.totalTokens)} sub={`${t('usage.eventsCount', { count: totals.events })}`} />
                    <Stat label={t('usage.inputTokens')} value={formatTokens(totals.inputTokens)} sub={`${t('usage.cachedTokens')}: ${formatTokens(totals.cachedReadTokens)}`} />
                    <Stat label={t('usage.outputTokens')} value={formatTokens(totals.outputTokens)} sub={totals.reasoningTokens ? `${t('usage.reasoningTokens')}: ${formatTokens(totals.reasoningTokens)}` : undefined} />
                    <Stat label={t('usage.estimatedCost')} value={formatUsd(totals.estimatedCostUsd)} sub={t('usage.localEstimateNote')} />
                    <Stat label={t('usage.providerReportedCost')} value={formatUsd(totals.providerReportedCostUsd)} sub={totals.includedCostUsd ? `${t('usage.includedCost')}: ${formatUsd(totals.includedCostUsd)}` : undefined} />
                    <Stat label={t('usage.sessions')} value={String(totals.sessions)} sub={totals.durationMs ? `${t('usage.duration')}: ${Math.round(totals.durationMs / 60000)}m` : undefined} />
                  </div>
                </section>
              )}

              {/* Accounts */}
              <section className="space-y-2" aria-label={t('usage.accountsTitle')}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold"><ShieldCheck className="size-4" />{t('usage.accountsTitle')}</h3>
                  <span className="text-[11px] text-muted-foreground">{t('usage.accountsCount', { count: overview.accounts.length })}</span>
                </div>
                {overview.accounts.length === 0 ? (
                  <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
                    <p>{t('usage.noAccounts')}</p>
                    <p className="mt-1">{t('usage.noAccountsHint')}</p>
                    <Button size="sm" variant="outline" className="mt-3" onClick={() => openView('connect')}>{t('usage.connectDevices')}</Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {overview.accounts.map((account) => (
                      <UsageAccountCard key={account.id} account={account} now={now} onOpen={setSelectedAccount} />
                    ))}
                  </div>
                )}
              </section>

              {/* History + models */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <section className="space-y-3 rounded-xl border bg-card p-4 lg:col-span-2" aria-label={t('usage.historyTitle')}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Activity className="size-4" />{t('usage.historyTitle')}</h3>
                    <span className="text-[11px] text-muted-foreground">{t('usage.granularityLabel', { granularity: overview.granularity })}</span>
                  </div>
                  <HistoryChart history={summary?.history || []} granularity={overview.granularity} />
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    <span>{t('usage.localActivityNote')}</span>
                    <span>{t('usage.recordedEvents', { count: overview.planes.locallyRecorded.events })}</span>
                  </div>
                </section>
                <section className="space-y-3 rounded-xl border bg-card p-4" aria-label={t('usage.modelDistributionTitle')}>
                  <h3 className="text-sm font-semibold">{t('usage.modelDistributionTitle')}</h3>
                  <ModelDistribution rows={summary?.modelDistribution || []} />
                </section>
              </div>

              {/* Breakdowns */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <section className="space-y-3 rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">{t('usage.byAgentTitle')}</h3>
                  <BreakdownTable
                    keyHeader={t('usage.agent')}
                    labelHeader={t('usage.tokens')}
                    empty={t('usage.noActivity')}
                    rows={(summary?.byAgent || []).map((a) => ({
                      key: a.agentName,
                      label: a.agentName === '(unattributed)' ? t('usage.unattributed') : a.agentName,
                      roll: a,
                      extra: a.models.length ? a.models.slice(0, 2).join(', ') : undefined,
                    }))}
                  />
                </section>
                <section className="space-y-3 rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">{t('usage.byProjectTitle')}</h3>
                  <BreakdownTable
                    keyHeader={t('usage.project')}
                    labelHeader={t('usage.tokens')}
                    empty={t('usage.noActivity')}
                    rows={(summary?.byProject || []).map((p) => ({ key: p.projectKey, label: p.projectLabel || p.projectKey, roll: p }))}
                  />
                </section>
                <section className="space-y-3 rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">{t('usage.byProviderTitle')}</h3>
                  <BreakdownTable
                    keyHeader={t('usage.provider')}
                    labelHeader={t('usage.tokens')}
                    empty={t('usage.noActivity')}
                    rows={(summary?.byProvider || []).map((p) => ({
                      key: p.provider,
                      label: providerShort(p.provider),
                      roll: p,
                      extra: t('usage.accountCountShort', { count: p.accountCount }),
                    }))}
                  />
                </section>
                <section className="space-y-3 rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">{t('usage.bySourceTitle')}</h3>
                  {(summary?.bySource || []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t('usage.noActivity')}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {(summary?.bySource || []).map((s) => (
                        <div key={s.source} className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs">
                          <span>{sourceLabel(s.source, t)}</span>
                          <span className="tabular-nums text-muted-foreground">{formatTokens(s.totalTokens)} · {formatUsd(s.costUsd)} · {s.events}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">{t('usage.sourceNote')}</p>
                </section>
              </div>

              {/* Provider health + alerts */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <section className="space-y-3 rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">{t('usage.providerHealthTitle')}</h3>
                  {overview.providerHealth.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t('usage.noAccounts')}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {overview.providerHealth.map((row) => (
                        <div key={row.accountId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs">
                          <div className="min-w-0">
                            <div className="truncate font-medium">{row.label}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {providerShort(row.provider)}{row.ownerEmail ? ` · ${row.ownerEmail}` : ''}{row.lastSuccessAt ? ` · ${t('usage.updated')} ${relativeTime(row.lastSuccessAt)} ${t('usage.ago')}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {row.errorCode && <span className="text-[11px] text-muted-foreground">{row.errorCode}</span>}
                            <HealthBadge status={row.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
                <section className="space-y-3 rounded-xl border bg-card p-4">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Bell className="size-4" />{t('usage.recentAlertsTitle')}</h3>
                  {overview.recentAlerts.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t('usage.noAlerts')}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {overview.recentAlerts.slice(0, 8).map((a, i) => (
                        <AlertRow key={a.id || `ra-${i}`} alert={a} accountLabel={accountLabel(a.accountId)} />
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Notification prefs */}
              <section className="space-y-3 rounded-xl border bg-card p-4">
                <div>
                  <h3 className="text-sm font-semibold">{t('usage.prefsTitle')}</h3>
                  <p className="text-[11px] text-muted-foreground">{t('usage.prefsSubtitle')}</p>
                </div>
                {prefs ? <PrefsEditor prefs={prefs} onSaved={setPrefs} /> : <div className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner />{t('common.loading')}</div>}
              </section>

              {/* Admin monitoring */}
              {overview.viewer.isAdmin && (
                <section className="space-y-3 rounded-xl border bg-card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Users className="size-4" />{t('usage.adminTitle')}</h3>
                    {adminLoading && <Spinner />}
                  </div>
                  <p className="text-[11px] text-muted-foreground">{t('usage.adminNote')}</p>
                  {admin && admin.accounts.length > 0 ? (
                    <>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <Stat label={t('usage.sharedAccounts')} value={String(admin.sharedAccountCount)} />
                        <Stat label={t('usage.needsAttention')} value={String(admin.attentionCount)} />
                        <Stat label={t('usage.owners')} value={String(admin.byOwner.length)} />
                        <Stat label={t('usage.updated')} value={relativeTime(admin.generatedAt) + ' ' + t('usage.ago')} />
                      </div>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                        {admin.accounts.map((a) => (
                          <UsageAccountCard key={a.id} account={a} now={now} onOpen={setSelectedAccount} />
                        ))}
                      </div>
                    </>
                  ) : admin ? (
                    <p className="text-xs text-muted-foreground">{t('usage.adminEmpty')}</p>
                  ) : null}
                </section>
              )}
            </>
          )}
        </div>
      </div>

      <UsageAccountSheet
        accountId={selectedAccount}
        onOpenChange={(open) => { if (!open) setSelectedAccount(null); }}
        onChanged={() => { void load({ silent: true }); }}
      />
    </div>
  );
}
