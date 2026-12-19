import { workspaceApi } from '@/lib/api';

export interface ComputerInfo { nodeId: string; name: string | null; os: string | null }
export interface DeviceInfo {
  nodeId: string; name: string | null; os: string | null; online: boolean; lastSeenAt: string | null;
  runtimes: { type: string; installed: boolean; ready: boolean; version?: string | null }[];
}
export interface ProviderStatus {
  type: 'claude' | 'codex' | string;
  label: string;
  /** ready | busy | agent_offline | device_offline | no_device | no_agent | not_installed | not_signed_in | unknown | mismatch */
  state: string;
  canRun: boolean;
  message: string;
  agent: string | null;
  computer: ComputerInfo | null;
}
export interface MyExecution { executionTarget: 'personal'; devices: DeviceInfo[]; providers: ProviderStatus[] }

export const executionApi = {
  mine(): Promise<MyExecution> {
    const q = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
    return workspaceApi.extensionRequest<MyExecution>(`/v1/muzmesh/execution/mine?${q}`);
  },
};
