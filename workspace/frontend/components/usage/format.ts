import type { MessageKey, TranslateFn } from '@/lib/i18n';
import type { UsageProvider } from '@/lib/usage-types';

export const PROVIDERS: { id: UsageProvider; translationKey: string }[] = [
  { id: 'claude_code', translationKey: 'usage.providerLabelClaude' },
  { id: 'codex', translationKey: 'usage.providerLabelCodex' },
  { id: 'opencode', translationKey: 'usage.providerLabelOpencode' },
  { id: 'openrouter', translationKey: 'usage.providerLabelOpenrouter' },
  { id: 'deepseek', translationKey: 'usage.providerLabelDeepseek' },
  { id: 'custom', translationKey: 'usage.providerLabelCustom' },
];

export function providerKey(provider: string): MessageKey {
  const found = PROVIDERS.find((p) => p.id === provider);
  return (found ? found.translationKey : 'usage.providerLabelCustom') as MessageKey;
}

export function providerShort(provider: string): string {
  switch (provider) {
    case 'claude_code': return 'Claude Code';
    case 'codex': return 'Codex';
    case 'opencode': return 'OpenCode';
    case 'openrouter': return 'OpenRouter';
    case 'deepseek': return 'DeepSeek';
    default: return provider || 'Custom';
  }
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  const rounded = digits > 0 ? Number(n.toFixed(digits)) : Math.round(n);
  return `${rounded}%`;
}

export function formatTokens(value: number | null | undefined): string {
  if (value == null) return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1_000_000_000) return `${trim(n / 1_000_000_000)}B`;
  if (Math.abs(n) >= 1_000_000) return `${trim(n / 1_000_000)}M`;
  if (Math.abs(n) >= 1_000) return `${trim(n / 1_000)}K`;
  return String(Math.round(n));
}

function trim(n: number): string {
  const fixed = n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2);
  return fixed.replace(/\.0+$|(?<=\.[0-9])0+$/g, '');
}

export function formatUsd(value: number | null | undefined): string {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  if (n === 0) return '$0.00';
  if (Math.abs(n) < 0.01) return `$${n.toFixed(4)}`;
  if (Math.abs(n) < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(Number(ms))) return '—';
  const total = Math.max(0, Math.round(Number(ms) / 1000));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m ${total % 60}s`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export function formatCountdown(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(Number(seconds))) return null;
  const s = Math.max(0, Math.round(Number(seconds)));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}

/** A countdown to an epoch-ms timestamp computed against the current clock. */
export function countdownTo(epochMs: number | null | undefined, now = Date.now()): string | null {
  if (epochMs == null) return null;
  const seconds = Math.max(0, Math.floor((epochMs - now) / 1000));
  return formatCountdown(seconds);
}

export function healthTone(status: string): 'ok' | 'warn' | 'bad' | 'muted' {
  switch (status) {
    case 'connected': return 'ok';
    case 'stale': return 'warn';
    case 'rate_limited': return 'warn';
    case 'auth_expired':
    case 'unreachable': return 'bad';
    default: return 'muted';
  }
}

export function healthKey(status: string): MessageKey {
  switch (status) {
    case 'connected': return 'usage.healthConnected' as MessageKey;
    case 'stale': return 'usage.healthStale' as MessageKey;
    case 'rate_limited': return 'usage.healthRateLimited' as MessageKey;
    case 'auth_expired': return 'usage.healthAuthExpired' as MessageKey;
    case 'unreachable': return 'usage.healthUnreachable' as MessageKey;
    default: return 'usage.healthUnavailable' as MessageKey;
  }
}

export function visibilityKey(visibility: string): MessageKey {
  switch (visibility) {
    case 'workspace': return 'usage.visibilityWorkspace' as MessageKey;
    case 'admins': return 'usage.visibilityAdmins' as MessageKey;
    default: return 'usage.visibilityPrivate' as MessageKey;
  }
}

export function authKindKey(authKind: string): MessageKey {
  switch (authKind) {
    case 'subscription_cli': return 'usage.authSubscriptionCli' as MessageKey;
    case 'api_key': return 'usage.authApiKey' as MessageKey;
    case 'admin_api': return 'usage.authAdminApi' as MessageKey;
    default: return 'usage.authUnknown' as MessageKey;
  }
}

export function reasonKey(reason: string | undefined): MessageKey {
  switch (reason) {
    case 'requires_admin_key': return 'usage.reasonRequiresAdminKey' as MessageKey;
    case 'not_supported_by_auth_mode': return 'usage.reasonNotSupportedByAuthMode' as MessageKey;
    case 'auth_expired': return 'usage.reasonAuthExpired' as MessageKey;
    case 'rate_limited': return 'usage.reasonRateLimited' as MessageKey;
    case 'unreachable': return 'usage.reasonUnreachable' as MessageKey;
    case 'invalid_response': return 'usage.reasonInvalidResponse' as MessageKey;
    case 'parse_error': return 'usage.reasonParseError' as MessageKey;
    case 'forbidden': return 'usage.reasonForbidden' as MessageKey;
    case 'requires_active_session': return 'usage.reasonRequiresActiveSession' as MessageKey;
    default: return 'usage.reasonNotExposed' as MessageKey;
  }
}

export function capabilityKey(metric: string): MessageKey {
  switch (metric) {
    case 'model': return 'usage.capModel' as MessageKey;
    case 'model_version': return 'usage.capModelVersion' as MessageKey;
    case 'effective_effort': return 'usage.capEffort' as MessageKey;
    case 'context_window': return 'usage.capContextWindow' as MessageKey;
    case 'context_utilization': return 'usage.capContextUtilization' as MessageKey;
    case 'tokens': return 'usage.capTokens' as MessageKey;
    case 'session_duration': return 'usage.capSessionDuration' as MessageKey;
    case 'estimated_cost': return 'usage.capEstimatedCost' as MessageKey;
    case 'actual_cost': return 'usage.capActualCost' as MessageKey;
    case 'subscription_windows': return 'usage.capSubscriptionWindows' as MessageKey;
    case 'credits': return 'usage.capCredits' as MessageKey;
    case 'health': return 'usage.capHealth' as MessageKey;
    default: return 'usage.capTokens' as MessageKey;
  }
}

export function alertTypeKey(type: string): MessageKey {
  switch (type) {
    case 'threshold': return 'usage.alertThreshold' as MessageKey;
    case 'reset': return 'usage.alertReset' as MessageKey;
    case 'rate_limited': return 'usage.alertRateLimited' as MessageKey;
    case 'auth_expired': return 'usage.alertAuthExpired' as MessageKey;
    case 'unreachable': return 'usage.alertUnreachable' as MessageKey;
    case 'spend_threshold': return 'usage.alertSpend' as MessageKey;
    case 'low_balance': return 'usage.alertLowBalance' as MessageKey;
    default: return 'usage.alertThreshold' as MessageKey;
  }
}

export function windowLabel(win: { key: string; label: string | null }, t: TranslateFn): string {
  if (win.label) return win.label;
  switch (win.key) {
    case 'five_hour': return t('usage.window5h');
    case 'seven_day': return t('usage.window7d');
    case 'key_limit': return t('usage.keyLimit');
    case 'spend_limit': return t('usage.spendLimit');
    default: return win.key;
  }
}

/** Severity tone for a used-percent quota bar: >90 danger, >75 warning. */
export function quotaTone(usedPercent: number | null | undefined): string {
  if (usedPercent == null) return 'bg-muted-foreground/30';
  if (usedPercent >= 90) return 'bg-destructive';
  if (usedPercent >= 75) return 'bg-amber-500';
  return 'bg-primary';
}

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '—';
  const diff = Math.max(0, now - ts);
  if (diff < 60_000) return `${Math.max(1, Math.round(diff / 1000))}s`;
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h`;
  return `${Math.round(diff / 86_400_000)}d`;
}
