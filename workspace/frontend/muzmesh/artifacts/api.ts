import { workspaceApi } from '@/lib/api';

export interface Revision {
  id: string; number: number; parentId: string | null; author: string; sha256: string;
  size: number; contentType: string; note: string | null; createdAt: string | null;
  status: 'published' | 'proposed' | 'accepted' | 'rejected'; baseId: string | null;
}

const base = (fileId: string) => `/v1/muzmesh/artifacts/files/${encodeURIComponent(fileId)}`;
const network = () => encodeURIComponent(workspaceApi.currentWorkspaceId() || '');

export async function listRevisions(fileId: string): Promise<Revision[]> {
  const data = await workspaceApi.extensionRequest<{ revisions: Revision[] }>(`${base(fileId)}/revisions?network=${network()}`);
  return data.revisions;
}

export async function downloadRevision(fileId: string, revision: Revision): Promise<void> {
  const data = await workspaceApi.extensionRequest<{ contentBase64: string; filename: string; contentType: string }>(
    `${base(fileId)}/revisions/${encodeURIComponent(revision.id)}?network=${network()}`);
  const bytes = Uint8Array.from(atob(data.contentBase64), (c) => c.charCodeAt(0));
  // Saved, never opened: an old HTML version must not run on this origin.
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const name = data.filename.split('/').pop() || 'file';
  const dot = name.lastIndexOf('.');
  const anchor = Object.assign(document.createElement('a'), {
    href: url, download: dot > 0 ? `${name.slice(0, dot)} (v${revision.number})${name.slice(dot)}` : `${name} (v${revision.number})`,
  });
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function restoreRevision(fileId: string, revisionId: string, baseSha256: string): Promise<void> {
  await workspaceApi.extensionRequest(`${base(fileId)}/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ network: workspaceApi.currentWorkspaceId(), revision_id: revisionId, base_sha256: baseSha256 }),
  });
}

const post = (path: string, body: Record<string, unknown>) => workspaceApi.extensionRequest(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ network: workspaceApi.currentWorkspaceId(), ...body }),
});

/** Make a proposed version current. Refused (409) if the file moved on since `baseSha256`. */
export const acceptProposal = (fileId: string, revisionId: string, baseSha256: string) =>
  post(`${base(fileId)}/proposals/accept`, { revision_id: revisionId, base_sha256: baseSha256 });
export const rejectProposal = (fileId: string, revisionId: string) =>
  post(`${base(fileId)}/proposals/reject`, { revision_id: revisionId });

export interface Comment {
  id: string; revisionId: string | null; quote: string | null; body: string; author: string;
  resolvedBy: string | null; resolvedAt: string | null; createdAt: string | null;
}
export async function listComments(fileId: string): Promise<Comment[]> {
  return (await workspaceApi.extensionRequest<{ comments: Comment[] }>(`${base(fileId)}/comments?network=${network()}`)).comments;
}
export const addComment = (fileId: string, body: string, quote?: string) => post(`${base(fileId)}/comments`, { body, quote: quote || undefined });
export const resolveComment = (fileId: string, commentId: string, resolved: boolean) =>
  post(`${base(fileId)}/comments/${encodeURIComponent(commentId)}/resolve`, { resolved });
