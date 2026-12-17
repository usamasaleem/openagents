import { ApiError, workspaceApi } from '@/lib/api';
import type { CommandCatalog, CommandOutcome, RunResult } from './types';

/** The server answers 409 `confirmation_required` for destructive commands until `confirm` is true. */
export class ConfirmationRequired extends Error {
  constructor(readonly command: string, message: string) { super(message); }
}

function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.serverMessage || e.message;
  return e instanceof Error ? e.message : String(e);
}

function reasonOf(e: ApiError): string {
  try { return (JSON.parse(e.message.replace(/^API \d+: /, '')) as { data?: { reason?: string } })?.data?.reason ?? ''; } catch { return ''; }
}

export const commandsApi = {
  errorMessage,

  getCatalog(agent: string, channel: string): Promise<CommandCatalog> {
    const q = new URLSearchParams({ network: workspaceApi.currentWorkspaceId(), channel });
    return workspaceApi.extensionRequest<CommandCatalog>(`/v1/muzmesh/commands/agents/${encodeURIComponent(agent)}/catalog?${q}`);
  },

  refreshCatalog(agent: string, channel: string): Promise<{ requestId: string }> {
    return workspaceApi.extensionRequest(`/v1/muzmesh/commands/agents/${encodeURIComponent(agent)}/catalog/refresh`, {
      method: 'POST', body: JSON.stringify({ network: workspaceApi.currentWorkspaceId(), channel }),
    });
  },

  async run(p: { agent: string; channel: string; command: string; args: string; confirm?: boolean }): Promise<RunResult> {
    try {
      return await workspaceApi.extensionRequest<RunResult>('/v1/muzmesh/commands/run', {
        method: 'POST',
        body: JSON.stringify({ network: workspaceApi.currentWorkspaceId(), ...p, confirm: !!p.confirm }),
      });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && reasonOf(e) === 'confirmation_required') {
        throw new ConfirmationRequired(p.command, e.serverMessage);
      }
      throw e;
    }
  },

  result(agent: string, requestId: string): Promise<CommandOutcome> {
    const q = new URLSearchParams({ network: workspaceApi.currentWorkspaceId(), agent });
    return workspaceApi.extensionRequest<CommandOutcome>(`/v1/muzmesh/commands/result/${encodeURIComponent(requestId)}?${q}`);
  },
};
