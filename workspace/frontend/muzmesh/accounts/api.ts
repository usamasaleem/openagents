import { workspaceApi } from '@/lib/api';

export type AgentAccount = { account: string; email?: string; chosen?: string; options?: { email: string; label: string }[]; primary: boolean; since: string; at: string };

export const listAccounts = async () =>
  workspaceApi.extensionRequest<{ accounts: Record<string, AgentAccount> }>(
    `/v1/muzmesh/accounts?network=${encodeURIComponent(workspaceApi.currentWorkspaceId())}`,
  );

export const chooseAccount = async (agent: string, email: string | null) =>
  workspaceApi.extensionRequest<{ email: string | null }>(
    `/v1/muzmesh/accounts/${encodeURIComponent(agent)}?network=${encodeURIComponent(workspaceApi.currentWorkspaceId())}`,
    { method: 'PUT', body: JSON.stringify({ email }) },
  );
