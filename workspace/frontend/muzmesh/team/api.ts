import type { Work } from '../project-work/model';
import { workspaceApi } from '@/lib/api';

type Role = 'owner' | 'member' | 'viewer';
export interface Project {
  work?: Work;
  id: string; name: string; revision: number; role: Role;
  roles: Record<string, Role>; notes: string; threads: string[];
  tasks: { title: string; assignee: string; stage: 'todo' | 'review' | 'done' }[];
  activity: { actor: string; at: string; action: 'task' | 'access' | 'notes' | 'advance' | 'link' | 'unlink' | 'work' }[];
}
export interface Overview {
  projects: Project[]; email: string; editable: boolean;
  channels: Record<string, { name: string; title: string }>;
}
export function teamRequest<T>(suffix = '', method = 'GET', body?: unknown) {
  const q = new URLSearchParams({ network: workspaceApi.currentWorkspaceId() });
  return workspaceApi.extensionRequest<T>(`/v1/muzmesh/team${suffix}?${q}`, { method, body: JSON.stringify(body) });
}
