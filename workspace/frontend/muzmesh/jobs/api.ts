import { workspaceApi } from '@/lib/api';

export type Job = {
  id: string;
  name: string;
  department: string;
  summary: string;
  never: string[];
  firstTask: string;
};
export type Jobs = { jobs: Job[]; assigned: Record<string, string>; enabled: boolean };

const path = (suffix = '') =>
  `/v1/muzmesh/jobs${suffix}?network=${encodeURIComponent(workspaceApi.currentWorkspaceId())}`;

// async, so a missing workspace is a rejected promise the card ignores, not a crash.
export const listJobs = async () => workspaceApi.extensionRequest<Jobs>(path());

export const setJob = async (agent: string, job: string | null) =>
  workspaceApi.extensionRequest<{ job: string | null }>(path(`/${encodeURIComponent(agent)}`), {
    method: 'PUT',
    body: JSON.stringify({ job }),
  });

/** Jobs grouped by department, in the order the list gives them. */
export function byDepartment(jobs: Job[]): [string, Job[]][] {
  const groups = new Map<string, Job[]>();
  for (const job of jobs) groups.set(job.department, [...(groups.get(job.department) ?? []), job]);
  return [...groups];
}
