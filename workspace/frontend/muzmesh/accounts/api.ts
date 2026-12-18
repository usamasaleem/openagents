import { workspaceApi } from '@/lib/api';

export type AgentAccount = { account: string; email?: string; primary: boolean; since: string; at: string };

export const listAccounts = async () =>
  workspaceApi.extensionRequest<{ accounts: Record<string, AgentAccount> }>(
    `/v1/muzmesh/accounts?network=${encodeURIComponent(workspaceApi.currentWorkspaceId())}`,
  );
