import { getApiBaseUrl } from '@/lib/api-base';
import { saveWorkspaceSession, type WorkspaceSession } from '@/lib/workspace-session';

/**
 * Sign-in through Cloudflare Access (no Firebase).
 *
 * A build with NEXT_PUBLIC_CF_ACCESS=1 treats every non-loopback hostname as
 * this app's own (a tunnel hostname is not known at build time) and signs the
 * person in by asking the backend to trade their Cloudflare Access login for a
 * workspace session. Loopback keeps the workspace-token form for the admin.
 */
const LOOPBACK = ['127.0.0.1', '[::1]', '::1'];

export function isAccessHost(hostname: string, flag = process.env.NEXT_PUBLIC_CF_ACCESS): boolean {
  return flag === '1' && !!hostname && !LOOPBACK.includes(hostname);
}

/** The session for the person Cloudflare Access let in, or null (not behind Access, or not accepted). */
export async function fetchAccessSession(fetcher: typeof fetch = fetch): Promise<WorkspaceSession | null> {
  try {
    const res = await fetcher(`${getApiBaseUrl()}/v1/muzmesh/auth/cloudflare`, { method: 'POST', credentials: 'same-origin' });
    if (!res.ok) return null;
    const data = (await res.json())?.data;
    if (!data?.session_token || !data?.email) return null;
    const session: WorkspaceSession = {
      token: data.session_token,
      email: data.email,
      displayName: data.display_name ?? null,
      expiresAt: Math.floor(new Date(data.expires_at).getTime() / 1000),
    };
    saveWorkspaceSession(session);
    return session;
  } catch {
    return null;
  }
}
