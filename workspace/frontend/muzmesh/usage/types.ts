/** Types for the AI usage & model monitoring API (`/v1/usage/*`). */

export type UsageProvider = 'claude_code' | 'codex' | 'opencode' | 'openrouter' | 'deepseek' | 'custom';

export interface UsageCapability {
  status: 'reported' | 'local' | 'unavailable';
  reason?: string;
}

export interface UsageWindow {
  key: string;
  label: string | null;
  usedPercent: number | null;
  remainingPercent: number | null;
  resetsAt: string | null;
  resetsAtMs: number | null;
  resetsInSeconds: number | null;
  windowMinutes: number | null;
  /** When the provider last reported this window; older than a few minutes means a held value, not a live one. */
  observedAt?: string | null;
  usedUsd: number | null;
  limitUsd: number | null;
  limitRemainingUsd: number | null;
  period: string | null;
  source: 'provider';
}

export interface UsageCredits {
  hasCredits?: boolean | null;
  unlimited?: boolean | null;
  balance?: number | null;
  balanceCurrency?: string | null;
  totalCreditsUsd?: number | null;
  totalUsageUsd?: number | null;
  remainingUsd?: number | null;
  source?: string;
}

export interface UsageHealth {
  status: 'connected' | 'stale' | 'rate_limited' | 'auth_expired' | 'unreachable' | 'unavailable';
  reportedStatus: string;
  errorCode: string | null;
  stale: boolean;
  staleAfterSeconds: number;
  retryAfterSeconds: number | null;
  lastSuccessAt: string | null;
}

export interface UsageSyncState {
  id: string;
  accountId: string;
  deviceId: string | null;
  collector: string;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  backoffUntil: string | null;
  nextPollAt: string | null;
  updatedAt: string | null;
}

export interface UsageLatestActivity {
  modelId: string | null;
  modelVersion: string | null;
  modelReported: boolean | null;
  reasoningEffortConfigured: string | null;
  reasoningEffortEffective: string | null;
  effortSource: string | null;
  contextWindowSize: number | null;
  contextUsedTokens: number | null;
  contextUsedPercent: number | null;
  sessionId: string | null;
  agentName: string | null;
  durationMs: number | null;
  costAmountUsd: number | null;
  costKind: string | null;
  observedAt: string | null;
  origin: string | null;
}

export interface UsageAccount {
  id: string;
  provider: UsageProvider;
  authKind: string;
  label: string;
  ownerEmail: string | null;
  accountEmail?: string | null;
  isOwn: boolean;
  source: string;
  scope: 'personal' | 'workspace';
  visibility: 'private' | 'workspace' | 'admins';
  isShared: boolean;
  canManage: boolean;
  planType: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  observedAt: string | null;
  receivedAt: string | null;
  snapshotSource: string | null;
  capabilities: Record<string, UsageCapability>;
  windows: UsageWindow[];
  credits: UsageCredits | null;
  health: UsageHealth;
  sync: UsageSyncState[];
  latestActivity: UsageLatestActivity | null;
  unsupported: { metric: string; reason: string }[];
  rateLimitReached: string | null;
  unavailable: string[];
}

export interface UsageCompactAccount {
  id: string;
  provider: UsageProvider;
  label: string;
  authKind: string;
  ownerEmail: string | null;
  accountEmail?: string | null;
  isOwn: boolean;
  visibility: 'private' | 'workspace' | 'admins';
  canManage: boolean;
  planType: string | null;
  windows: UsageWindow[];
  credits: UsageCredits | null;
  health: UsageHealth;
  observedAt: string | null;
  latestActivity: UsageLatestActivity | null;
  unavailable: string[];
}

export interface UsageRollup {
  events: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  durationMs: number;
  sessions: number;
  totalTokens: number;
  costUsd: number;
  estimatedCostUsd: number;
  providerReportedCostUsd: number;
  includedCostUsd: number;
  uncategorizedCostUsd: number;
}

export interface UsageHistoryPoint extends UsageRollup {
  bucket: string;
  start: string;
  end: string;
}

export interface UsageAgentRollup extends UsageRollup {
  agentName: string;
  models: string[];
  lastActiveAt: string | null;
}

export interface UsageProjectRollup extends UsageRollup {
  projectKey: string;
  projectLabel: string;
  lastActiveAt: string | null;
}

export interface UsageModelRollup extends UsageRollup {
  modelId: string;
  providers: string[];
  reported?: boolean;
  share: number | null;
  lastActiveAt: string | null;
}

export interface UsageProviderRollup extends UsageRollup {
  provider: string;
  accountCount: number;
  accountsAttention: number;
  lastActiveAt: string | null;
}

export interface UsageSourceRollup extends UsageRollup {
  source: string;
}

export interface UsageProviderHealthRow {
  accountId: string;
  provider: string;
  label: string;
  ownerEmail: string | null;
  accountEmail?: string | null;
  visibility: string;
  status: string;
  reportedStatus: string;
  errorCode: string | null;
  stale: boolean;
  observedAt: string | null;
  lastSuccessAt: string | null;
  retryAfterSeconds: number | null;
}

export interface UsageAlert {
  id?: string;
  accountId: string;
  type: string;
  windowKey: string | null;
  threshold: number | null;
  resetAt: string | null;
  firedAt: string | null;
  details: Record<string, unknown>;
}

export interface UsageViewer {
  email: string | null;
  role: string | null;
  isAdmin: boolean;
  machine: boolean;
}

export interface UsageOverview {
  generatedAt: string;
  range: string;
  granularity: string;
  since: string | null;
  until: string;
  filters: {
    provider: string | null;
    accountId: string | null;
    agent: string | null;
    project: string | null;
    source: string | null;
  };
  viewer: UsageViewer;
  accounts: UsageAccount[];
  summary: {
    totals: UsageRollup;
    byProvider: UsageProviderRollup[];
    byAgent: UsageAgentRollup[];
    byProject: UsageProjectRollup[];
    byModel: UsageModelRollup[];
    modelDistribution: UsageModelRollup[];
    bySource: UsageSourceRollup[];
    history: UsageHistoryPoint[];
    daily: UsageHistoryPoint[];
  };
  providerHealth: UsageProviderHealthRow[];
  attention: UsageProviderHealthRow[];
  recentAlerts: UsageAlert[];
  planes: {
    providerReported: { label: string; description: string; accountCount: number; observedAccounts: number };
    locallyRecorded: { label: string; description: string; events: number; inputTokens: number; outputTokens: number; costUsd: number; window: string };
  };
}

export interface UsageWidget {
  generatedAt: string;
  agent: string | null;
  accountCount: number;
  visibleAccountCount: number;
  accountsShown: number;
  attentionCount: number;
  accounts: UsageCompactAccount[];
  activity: {
    modelId: string | null;
    modelReported: boolean | null;
    reasoningEffortConfigured: string | null;
    reasoningEffortEffective: string | null;
    effortSource: string | null;
    contextWindowSize: number | null;
    contextUsedTokens: number | null;
    contextUsedPercent: number | null;
    sessionId: string | null;
    provider: string;
    accountId: string | null;
    observedAt: string | null;
    origin: string | null;
  } | null;
  summary24h: UsageRollup;
  summary7d: UsageRollup;
  recentAlerts: UsageAlert[];
  agentName?: string;
}

export interface UsageEventItem {
  id: string | null;
  provider: string;
  accountId: string | null;
  deviceId: string | null;
  agentName: string | null;
  projectKey: string | null;
  projectLabel: string | null;
  sessionId: string | null;
  modelId: string | null;
  modelReported: boolean;
  reasoningEffortConfigured: string | null;
  reasoningEffortEffective: string | null;
  effortSource: string | null;
  tokens: { input: number | null; output: number | null; cachedRead: number | null; cacheWrite: number | null; reasoning: number | null };
  context: { windowSize: number | null; usedTokens: number | null; usedPercent: number | null };
  durationMs: number | null;
  cost: { amountUsd: number | null; kind: string | null; source: string | null };
  source: string;
  occurredAt: string | null;
  receivedAt: string | null;
}

export interface UsageSnapshotPoint {
  observedAt: string | null;
  receivedAt: string | null;
  windows: { key: string; usedPercent: number | null; resetsAt: string | null; usedUsd: number | null; limitUsd: number | null }[];
  credits: UsageCredits | null;
  health: { status?: string; errorCode?: string | null } | null;
}

export interface UsageAccountDetail {
  generatedAt: string;
  range: string;
  granularity: string;
  account: UsageAccount;
  totals: UsageRollup;
  history: UsageHistoryPoint[];
  byModel: { modelId: string; [key: string]: unknown }[];
  recentEvents: UsageEventItem[];
  snapshotHistory: UsageSnapshotPoint[];
  sync: UsageSyncState[];
  syncSources: string[];
  alerts: UsageAlert[];
}

export interface UsageAdminMonitoring {
  generatedAt: string;
  accounts: UsageAccount[];
  byOwner: { ownerEmail: string; accounts: number; providers: string[]; attention: number }[];
  sharedAccountCount: number;
  attentionCount: number;
  note: string;
}

export interface UsageNotificationPrefs {
  enabled: boolean;
  push: boolean;
  resets: boolean;
  rateLimit: boolean;
  authExpiry: boolean;
  connectivity: boolean;
  thresholds: number[];
  spendThresholdUsd: number | null;
  lowBalanceUsd: number | null;
}

export interface UsageNotificationPrefsResponse {
  prefs: UsageNotificationPrefs;
  persisted: boolean;
  updatedAt?: string;
}

export interface UsageRefreshResponse {
  serverAccountsRefreshed: number;
  devicesRequested: number;
  deviceIds: string[];
  refreshedAt: string;
}
