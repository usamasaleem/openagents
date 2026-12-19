'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { RefreshCw } from 'lucide-react';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { workspaceApi } from '@/lib/api';
import { usageApi } from './api';
import { useT } from '@/lib/i18n';
import { invalidateUsage } from './store';
import type { UsageAccount, UsageAccountDetail, UsageCapability, UsageCredits, UsageEventItem, UsageWindow } from './types';
import {
  alertTypeKey, authKindKey, capabilityKey, countdownTo, formatDuration, formatPercent, formatTokens, formatUsd,
  healthKey, healthTone, providerKey, quotaTone, reasonKey, relativeTime, visibilityKey, windowLabel,
} from './format';

interface Props {
  accountId: string | null;
  onOpenChange: (open: boolean) => void;
  onChanged?: () => void;
  initialAccount?: UsageAccount | null;
}

/** Ticking clock shared by countdown labels; updates once per 30s. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function ToneBadge({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'muted'; children: React.ReactNode }) {
  const variant = tone === 'ok' ? 'success' : tone === 'warn' ? 'warning' : tone === 'bad' ? 'destructive' : 'secondary';
  return <Badge variant={variant}>{children}</Badge>;
}

export function HealthBadge({ status }: { status: string }) {
  const t = useT();
  return <ToneBadge tone={healthTone(status)}>{t(healthKey(status))}</ToneBadge>;
}

export function QuotaWindowBar({ win, now }: { win: UsageWindow; now: number }) {
  const t = useT();
  const used = win.usedPercent;
  const reset = win.resetsAtMs != null ? countdownTo(win.resetsAtMs, now) : null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate font-medium">{windowLabel(win, t)}</span>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {used != null ? t('usage.usedPercent', { percent: formatPercent(used, 1) }) : t('usage.unavailable')}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used ?? undefined} aria-label={windowLabel(win, t)}>
        {used != null && (
          <div className={`h-full rounded-full transition-all ${quotaTone(used)}`} style={{ width: `${Math.max(0, Math.min(100, used))}%` }} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
        {used != null && <span>{t('usage.remainingPercent', { percent: formatPercent(win.remainingPercent, 1) })}</span>}
        {win.resetsAt && (
          <span>
            {win.resetsAtMs != null && win.resetsAtMs <= now
              ? t('usage.resetDue')
              : reset ? t('usage.resetsIn', { time: reset }) : t('usage.resetsAt', { time: new Date(win.resetsAt).toLocaleString() })}
          </span>
        )}
        {win.usedUsd != null && win.limitUsd != null && (
          <span className="tabular-nums">{formatUsd(win.usedUsd)} / {formatUsd(win.limitUsd)}</span>
        )}
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground/70">{t('usage.providerReportedTag')}</span>
        {win.observedAt && now - Date.parse(win.observedAt) > 10 * 60_000 && (
          <span className="text-[10px] text-muted-foreground/70">{t('usage.asOf', { time: relativeTime(win.observedAt, now) })}</span>
        )}
      </div>
    </div>
  );
}

export function CreditsLine({ credits }: { credits: UsageCredits | null }) {
  const t = useT();
  if (!credits) return null;
  const parts: string[] = [];
  if (credits.unlimited) parts.push(t('usage.unlimited'));
  else if (credits.balance != null) parts.push(`${credits.balanceCurrency || 'USD'} ${Number(credits.balance).toFixed(2)}`);
  else if (credits.remainingUsd != null) parts.push(`${t('usage.remainingCredits')}: ${formatUsd(credits.remainingUsd)}`);
  if (credits.totalCreditsUsd != null) parts.push(`${t('usage.totalCredits')}: ${formatUsd(credits.totalCreditsUsd)}`);
  if (credits.totalUsageUsd != null) parts.push(`${t('usage.totalUsage')}: ${formatUsd(credits.totalUsageUsd)}`);
  if (credits.hasCredits === false) parts.push(t('usage.noCredits'));
  if (!parts.length) return null;
  return (
    <div className="text-xs text-muted-foreground">
      <span className="font-medium text-foreground/80">{t('usage.credits')}:</span> {parts.join(' · ')}
      <span className="ms-2 text-[10px] uppercase tracking-wide text-muted-foreground/70">{t('usage.providerReportedTag')}</span>
    </div>
  );
}

export function AccountModelLine({ account }: { account: UsageAccount }) {
  const t = useT();
  const la = account.latestActivity;
  if (!la) return null;
  const parts: string[] = [];
  if (la.modelId) parts.push(la.modelId);
  if (la.reasoningEffortEffective) {
    parts.push(`${t('usage.effort')}: ${la.reasoningEffortEffective}${la.reasoningEffortConfigured && la.reasoningEffortConfigured !== la.reasoningEffortEffective ? ` (${t('usage.configuredShort')}: ${la.reasoningEffortConfigured})` : ''}`);
  }
  if (la.contextWindowSize || la.contextUsedPercent != null) {
    const used = la.contextUsedPercent != null ? formatPercent(la.contextUsedPercent, 1) : null;
    parts.push(`${t('usage.context')}: ${used || '—'}${la.contextWindowSize ? ` / ${formatTokens(la.contextWindowSize)}` : ''}`);
  }
  if (la.sessionId) parts.push(`${t('usage.session')}: ${la.sessionId.slice(0, 12)}`);
  if (la.durationMs != null) parts.push(`${t('usage.duration')}: ${formatDuration(la.durationMs)}`);
  if (!parts.length) return null;
  return (
    <div className="text-xs text-muted-foreground">
      <span className="font-medium text-foreground/80">{t('usage.activeModel')}:</span>{' '}
      {la.modelId ? <span className="font-mono text-foreground/90">{la.modelId}</span> : <span>{t('usage.unavailable')}</span>}
      {parts.slice(1).map((p) => <span key={p}> · {p}</span>)}
      {la.modelReported === false && <span className="ms-1">({t('usage.notReported')})</span>}
    </div>
  );
}

function CapabilityPill({ metric, cap }: { metric: string; cap: UsageCapability }) {
  const t = useT();
  const variant = cap.status === 'unavailable' ? 'outline' : cap.status === 'local' ? 'info' : 'success';
  return (
    <div className="flex min-w-0 flex-col items-start gap-1 rounded-md border px-2.5 py-1.5">
      <span className="text-xs font-medium">{t(capabilityKey(metric))}</span>
      <Badge variant={variant} className="h-auto max-w-full whitespace-normal break-words py-0.5 text-left text-[10px] leading-tight">
        {cap.status === 'unavailable' ? `${t('usage.unavailable')} · ${t(reasonKey(cap.reason))}` : cap.status === 'local' ? t('usage.locallyObserved') : t('usage.providerReportedTag')}
      </Badge>
    </div>
  );
}

function EventRow({ ev }: { ev: UsageEventItem }) {
  const t = useT();
  const tokens = [ev.tokens.input, ev.tokens.output, ev.tokens.cachedRead, ev.tokens.cacheWrite].some((v) => v != null);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 rounded-md border px-2.5 py-2 text-xs">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-mono">{ev.modelId || t('usage.unavailable')}</span>
          {ev.reasoningEffortEffective && <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{ev.reasoningEffortEffective}</Badge>}
          {!ev.agentName && <span className="text-[10px] text-muted-foreground">{ev.source === 'local_history' ? t('usage.sourceLocalHistory') : ev.source === 'provider_stream' ? t('usage.sourceProviderStream') : t('usage.sourceOther')}</span>}
        </div>
        <div className="text-muted-foreground">
          {ev.agentName ? `${ev.agentName} · ` : ''}{ev.projectLabel || '—'}
          {ev.context.usedPercent != null ? ` · ${t('usage.context')} ${formatPercent(ev.context.usedPercent, 1)}` : ''}
        </div>
      </div>
      <div className="text-right tabular-nums">
        <div>{tokens ? `${formatTokens(ev.tokens.input)} in / ${formatTokens(ev.tokens.output)} out` : t('usage.unavailable')}</div>
        <div className="text-muted-foreground">
          {ev.cost.amountUsd != null ? formatUsd(ev.cost.amountUsd) : '—'} · {relativeTime(ev.occurredAt)}
        </div>
      </div>
    </div>
  );
}

export function UsageAccountSheet({ accountId, onOpenChange, onChanged, initialAccount }: Props) {
  const t = useT();
  const now = useNow();
  const [detail, setDetail] = useState<UsageAccountDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [visibility, setVisibility] = useState<'private' | 'workspace' | 'admins'>('private');
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!accountId) return;
    setLoading(true); setFailed(false);
    try {
      const data = await usageApi.getUsageAccountDetail(accountId, { range: '30d' });
      setDetail(data);
      setVisibility(data.account.visibility);
      setLabel(data.account.label);
    } catch { setFailed(true); }
    finally { setLoading(false); }
  }, [accountId]);

  useEffect(() => {
    if (!accountId) { setDetail(null); setFailed(false); return; }
    void load();
  }, [accountId, load]);

  const account = detail?.account || initialAccount || null;
  const capEntries = useMemo(() => Object.entries(account?.capabilities || {}), [account]);
  const maxHistory = useMemo(() => Math.max(1, ...(detail?.history || []).map((h) => h.totalTokens)), [detail]);
  const maxUsed = useMemo(() => {
    const all = (detail?.snapshotHistory || []).flatMap((p) => p.windows.map((w) => w.usedPercent ?? 0));
    return Math.max(10, ...all);
  }, [detail]);

  const save = async (update: { visibility?: 'private' | 'workspace' | 'admins'; label?: string }) => {
    if (!account) return;
    setSaving(true);
    try {
      const res = await usageApi.updateUsageAccount(account.id, update);
      if (res.account) {
        setDetail((prev) => prev ? { ...prev, account: res.account as UsageAccount } : prev);
        setVisibility(res.account.visibility);
        setLabel(res.account.label);
        invalidateUsage();
        onChanged?.();
        toast.success(t('usage.saved'));
      }
    } catch {
      toast.error(t('usage.saveFailed'));
    } finally { setSaving(false); }
  };

  const canShare = !!account?.canManage && (account?.isOwn || account?.visibility !== 'private');

  return (
    <Sheet open={!!accountId} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            {account ? account.label : t('usage.detailTitle')}
            {account && <HealthBadge status={account.health.status} />}
          </SheetTitle>
          {account && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>{t(providerKey(account.provider))}</span>
              <span>·</span>
              <span>{t(authKindKey(account.authKind))}</span>
              {account.planType && <><span>·</span><span>{account.planType}</span></>}
              <Badge variant="outline" className="text-[10px]">{t(visibilityKey(account.visibility))}</Badge>
              {account.accountEmail && <span className="max-w-full truncate" title={account.accountEmail}>· {account.accountEmail}</span>}
              {account.ownerEmail && <span>· {account.ownerEmail}</span>}
              {account.scope === 'workspace' && <Badge variant="info" className="text-[10px]">{t('usage.workspaceKey')}</Badge>}
            </div>
          )}
        </SheetHeader>
        <SheetBody className="space-y-4 px-6 pb-4">
          {failed && !detail ? (
            <div className="space-y-2 text-sm">
              <p role="alert" className="text-destructive">{t('usage.detailLoadFailed')}</p>
              <Button variant="outline" size="sm" onClick={() => void load()}>{t('usage.reload')}</Button>
            </div>
          ) : !account ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />{t('common.loading')}</div>
          ) : (
            <>
              {loading && <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner />{t('common.loading')}</div>}

              {account.health.status !== 'connected' && (
                <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs">
                  <HealthBadge status={account.health.status} />
                  {account.health.errorCode && <span className="ms-2 text-muted-foreground">{t(reasonKey(account.health.errorCode === 'rate_limit_reached' ? 'rate_limited' : account.health.errorCode))}</span>}
                  {account.health.stale && <span className="ms-2 text-muted-foreground">{t('usage.staleHint')}</span>}
                </div>
              )}

              <section className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('usage.detailWindows')}</h3>
                {account.windows.length === 0 ? (
                  <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                    {t('usage.noQuotaWindows')} {account.unsupported.some((u) => u.metric === 'subscription_windows') || account.unavailable.includes('subscription_windows') ? `— ${t(reasonKey(account.capabilities.subscription_windows?.reason))}` : ''}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {account.windows.map((w) => <QuotaWindowBar key={w.key} win={w} now={now} />)}
                  </div>
                )}
                <CreditsLine credits={account.credits} />
                <AccountModelLine account={account} />
                <p className="text-[11px] text-muted-foreground">
                  {t('usage.lastSuccess')}: {account.health.lastSuccessAt ? `${relativeTime(account.health.lastSuccessAt)} ${t('usage.ago')}` : '—'}
                  {account.sync[0]?.collector ? ` · ${t('usage.collector')}: ${account.sync.map((s) => s.collector).join(', ')}` : ''}
                </p>
              </section>

              {account.canManage && (
                <section className="space-y-2 rounded-md border p-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('usage.manage')}</h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={visibility} onValueChange={(v) => { const next = v as 'private' | 'workspace' | 'admins'; setVisibility(next); void save({ visibility: next }); }} disabled={saving || !canShare}>
                      <SelectTrigger className="h-8 w-44"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value="private">{t('usage.visibilityPrivate')}</SelectItem>
                          <SelectItem value="workspace">{t('usage.visibilityWorkspace')}</SelectItem>
                          <SelectItem value="admins">{t('usage.visibilityAdmins')}</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <Input aria-label={t('usage.label')} value={label} onChange={(e) => setLabel(e.target.value)} className="h-8 min-w-0 flex-1" maxLength={80} />
                      <Button size="sm" variant="outline" disabled={saving || !label.trim() || label.trim() === account.label} onClick={() => void save({ label: label.trim() })}>{t('usage.save')}</Button>
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {account.visibility === 'private' ? t('usage.visibilityPrivateHint') : account.visibility === 'workspace' ? t('usage.visibilityWorkspaceHint') : t('usage.visibilityAdminsHint')}
                  </p>
                </section>
              )}

              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('usage.detailCapabilities')}</h3>
                <div className="grid grid-cols-1 gap-1.5 min-[34rem]:grid-cols-2 [&>*]:min-w-0">
                  {capEntries.map(([metric, cap]) => <CapabilityPill key={metric} metric={metric} cap={cap} />)}
                </div>
                <p className="text-[11px] text-muted-foreground">{t('usage.capabilitiesHint')}</p>
              </section>

              {detail && (
                <>
                  <section className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('usage.detailTotals')}</h3>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <Stat label={t('usage.tokens')} value={formatTokens(detail.totals.totalTokens)} />
                      <Stat label={t('usage.inputTokens')} value={formatTokens(detail.totals.inputTokens)} />
                      <Stat label={t('usage.outputTokens')} value={formatTokens(detail.totals.outputTokens)} />
                      <Stat label={t('usage.estimatedCost')} value={formatUsd(detail.totals.estimatedCostUsd)} />
                    </div>
                  </section>

                  {detail.snapshotHistory.length > 1 && (
                    <section className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('usage.detailSnapshotHistory')}</h3>
                      <div className="flex h-16 items-end gap-0.5 rounded-md border p-2" aria-label={t('usage.detailSnapshotHistory')}>
                        {detail.snapshotHistory.map((p, i) => {
                          const peak = Math.max(0, ...p.windows.map((w) => w.usedPercent ?? 0));
                          return (
                            <div key={i} className="min-w-0 flex-1 rounded-t-sm bg-primary/60" title={`${p.observedAt ? new Date(p.observedAt).toLocaleString() : ''} — ${formatPercent(peak, 1)}`}
                              style={{ height: `${Math.max(2, (peak / maxUsed) * 100)}%` }} />
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {detail.history.some((h) => h.events > 0) && (
                    <section className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('usage.historyTitle')}</h3>
                      <div className="flex h-20 items-end gap-0.5 rounded-md border p-2">
                        {detail.history.map((h) => (
                          <div key={h.bucket} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${h.bucket}: ${formatTokens(h.totalTokens)} · ${formatUsd(h.costUsd)}`}>
                            <div className="w-full rounded-t-sm bg-primary/70" style={{ height: `${h.totalTokens ? Math.max(2, (h.totalTokens / maxHistory) * 100) : 0}%` }} />
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {detail.alerts.length > 0 && (
                    <section className="space-y-1.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('usage.detailAlerts')}</h3>
                      {detail.alerts.slice(0, 5).map((a) => (
                        <div key={a.id || `${a.type}-${a.firedAt}`} className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs">
                          <span>{t(alertTypeKey(a.type))}{a.threshold != null ? ` · ${a.threshold}%` : ''}{a.windowKey ? ` · ${a.windowKey}` : ''}</span>
                          <span className="text-muted-foreground">{relativeTime(a.firedAt)} {t('usage.ago')}</span>
                        </div>
                      ))}
                    </section>
                  )}

                  <section className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('usage.detailRecentEvents')}</h3>
                    {detail.recentEvents.length === 0 ? (
                      <p className="text-xs text-muted-foreground">{t('usage.noActivity')}</p>
                    ) : (
                      <div className="space-y-1.5">
                        {detail.recentEvents.slice(0, 15).map((ev, i) => <EventRow key={ev.id || i} ev={ev} />)}
                      </div>
                    )}
                  </section>

                  <section className="space-y-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('usage.detailSync')}</h3>
                    {detail.sync.length === 0 ? <p className="text-xs text-muted-foreground">—</p> : detail.sync.map((s) => (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs">
                        <span>{s.collector}{s.deviceId ? ` · ${t('usage.device')} ${s.deviceId.slice(0, 8)}` : ''}</span>
                        <span className="text-muted-foreground">
                          {t('usage.lastAttempt')}: {relativeTime(s.lastAttemptAt)} {t('usage.ago')} · {t('usage.lastSuccess')}: {relativeTime(s.lastSuccessAt)} {t('usage.ago')}
                          {s.lastErrorCode ? ` · ${s.lastErrorCode}` : ''}
                        </span>
                      </div>
                    ))}
                  </section>
                </>
              )}
            </>
          )}
        </SheetBody>
        <SheetFooter className="flex-row items-center justify-between gap-2 border-t px-6 py-3">
          <span className="text-[11px] text-muted-foreground">{t('usage.privacyNote')}</span>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Spinner /> : <RefreshCw data-icon="inline-start" />}{t('usage.reload')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="text-sm font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}
