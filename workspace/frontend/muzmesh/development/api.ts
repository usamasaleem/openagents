import { workspaceApi } from '@/lib/api';

export interface Report {
  name: string; head: string; branch: string; observedAt: string; repo: string | null; port: number | null;
  branches: string[]; worktrees: { head: string; branch: string }[];
  total: number; files: { status: string; file: string }[];
}

export function validate(value: unknown): Report {
  const r = value as Report;
  const text = (s: unknown) => typeof s === 'string';
  if (!r || !text(r.name) || !text(r.branch) || !text(r.head) || !text(r.observedAt) ||
    !Number.isFinite(Date.parse(r.observedAt)) || !Number.isInteger(r.total) ||
    !Array.isArray(r.files) || !r.files.every(f => text(f?.file) && text(f?.status)) ||
    !Array.isArray(r.branches) || !r.branches.every(text) ||
    !Array.isArray(r.worktrees) || !r.worktrees.every(w => text(w?.head) && text(w?.branch)) ||
    (r.port !== null && (!Number.isInteger(r.port) || r.port < 1024 || r.port > 65535)) ||
    (r.repo !== null && (!text(r.repo) || !/^[A-Za-z0-9_-]+\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(r.repo)))) {
    throw new Error('Invalid report');
  }
  return r;
}

export async function readReport(id: string) {
  const cmd = await workspaceApi.enqueueNodeCommand(id, 'development_report');
  for (let i = 0; i < 25; i++) {
    await new Promise(resolve => setTimeout(resolve, 1500));
    const response = await workspaceApi.getNodeCommand(id, cmd.commandId);
    if (response.status === 'error') break;
    if (response.status === 'done' && response.result?.ok) return validate(response.result.data);
  }
  throw new Error('No report');
}
