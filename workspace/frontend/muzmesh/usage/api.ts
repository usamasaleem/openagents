/** Usage monitoring API calls (moved out of lib/api.ts). */
import { workspaceApi } from '@/lib/api';
import type {
  UsageAccount,
  UsageAccountDetail,
  UsageAdminMonitoring,
  UsageNotificationPrefs,
  UsageNotificationPrefsResponse,
  UsageOverview,
  UsageRefreshResponse,
  UsageWidget,
} from './types';

export const usageApi = {
  // ── AI usage & model monitoring ──────────────────────────────────────────

  async getUsageOverview(params: {
    range?: string;
    granularity?: string;
    provider?: string;
    accountId?: string;
    agent?: string;
    project?: string;
    source?: string;
  } = {}): Promise<UsageOverview> {
    const query = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
    if (params.range) query.set('range', params.range);
    if (params.granularity) query.set('granularity', params.granularity);
    if (params.provider) query.set('provider', params.provider);
    if (params.accountId) query.set('account_id', params.accountId);
    if (params.agent) query.set('agent', params.agent);
    if (params.project) query.set('project', params.project);
    if (params.source) query.set('source', params.source);
    return workspaceApi.extensionRequest<UsageOverview>(`/v1/usage/overview?${query}`);
  },

  async getUsageWidget(agent?: string): Promise<UsageWidget> {
    const query = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
    if (agent) query.set('agent', agent);
    return workspaceApi.extensionRequest<UsageWidget>(`/v1/usage/widget?${query}`);
  },

  async getUsageAccountDetail(accountId: string, params: { range?: string; granularity?: string } = {}): Promise<UsageAccountDetail> {
    const query = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
    if (params.range) query.set('range', params.range);
    if (params.granularity) query.set('granularity', params.granularity);
    return workspaceApi.extensionRequest<UsageAccountDetail>(`/v1/usage/accounts/${encodeURIComponent(accountId)}?${query}`);
  },

  async updateUsageAccount(accountId: string, update: { visibility?: 'private' | 'workspace' | 'admins'; label?: string }): Promise<{ account: UsageAccount | null }> {
    return workspaceApi.extensionRequest(`/v1/usage/accounts/${encodeURIComponent(accountId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ network: workspaceApi.currentWorkspaceId(), ...update }),
    });
  },

  async refreshUsage(params: { provider?: string; accountId?: string } = {}): Promise<UsageRefreshResponse> {
    return workspaceApi.extensionRequest('/v1/usage/refresh', {
      method: 'POST',
      body: JSON.stringify({ network: workspaceApi.currentWorkspaceId(), ...params }),
      signal: AbortSignal.timeout(25_000),
    });
  },

  async getUsageNotificationPrefs(): Promise<UsageNotificationPrefsResponse> {
    const query = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
    return workspaceApi.extensionRequest<UsageNotificationPrefsResponse>(`/v1/usage/notification-prefs?${query}`);
  },

  async saveUsageNotificationPrefs(prefs: Partial<UsageNotificationPrefs>): Promise<UsageNotificationPrefsResponse> {
    return workspaceApi.extensionRequest('/v1/usage/notification-prefs', {
      method: 'PUT',
      body: JSON.stringify({ network: workspaceApi.currentWorkspaceId(), prefs }),
    });
  },

  async getUsageAdminMonitoring(): Promise<UsageAdminMonitoring> {
    const query = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
    return workspaceApi.extensionRequest<UsageAdminMonitoring>(`/v1/usage/admin/monitoring?${query}`);
  },
};
