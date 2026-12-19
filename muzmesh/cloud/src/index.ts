import { Container, getContainer } from '@cloudflare/containers';
import { route } from './route.ts';

export interface Env {
  BACKEND: DurableObjectNamespace<Backend>;
  FRONTEND: DurableObjectNamespace<Frontend>;
  // Secrets (wrangler secret put ...). Never in git.
  DATABASE_URL: string;
  WORKSPACE_SESSION_SECRET: string;
  AWS_ACCESS_KEY_ID: string;
  AWS_SECRET_ACCESS_KEY: string;
  // Plain vars (wrangler.jsonc "vars"): not secret.
  PUBLIC_URL: string;
  MUZMESH_CF_ACCESS_TEAM_DOMAIN: string;
  MUZMESH_CF_ACCESS_AUD: string;
  MUZMESH_ALLOWED_EMAILS: string;
  S3_BUCKET: string;
  AWS_ENDPOINT_URL_S3: string;
  RELEASE_SHA?: string;
}

// Containers keep nothing on disk between restarts: the database is external Postgres and files are in
// R2 (via the app's own S3 file store), so a restart loses nothing.
const DAY = '24h';

export class Backend extends Container<Env> {
  defaultPort = 8000;
  sleepAfter = DAY; // renewed by every request and by the minute-by-minute probe below
  pingEndpoint = 'localhost/ready';
  constructor(ctx: DurableObjectState<{}>, env: Env) {
    super(ctx, env);
    this.envVars = {
      DATABASE_URL: env.DATABASE_URL,
      WORKSPACE_SESSION_SECRET: env.WORKSPACE_SESSION_SECRET,
      AUTH_MODE: 'workspace_token',
      IDENTITY_MODE: 'standalone',
      MUZMESH_PUBLIC_URL: env.PUBLIC_URL,
      CORS_ORIGINS: env.PUBLIC_URL,
      FRONTEND_BASE_URL: env.PUBLIC_URL,
      PUBLIC_API_BASE: env.PUBLIC_URL,
      MUZMESH_CF_ACCESS_TEAM_DOMAIN: env.MUZMESH_CF_ACCESS_TEAM_DOMAIN,
      MUZMESH_CF_ACCESS_AUD: env.MUZMESH_CF_ACCESS_AUD,
      MUZMESH_ALLOWED_EMAILS: env.MUZMESH_ALLOWED_EMAILS,
      FILE_STORAGE_BACKEND: 's3',
      S3_BUCKET: env.S3_BUCKET,
      S3_REGION: 'auto',
      AWS_ENDPOINT_URL_S3: env.AWS_ENDPOINT_URL_S3,
      AWS_ACCESS_KEY_ID: env.AWS_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY: env.AWS_SECRET_ACCESS_KEY,
      // Connection budget for one small instance: 2 workers x (10 + 5) = 30 database connections.
      WEB_CONCURRENCY: '2', DB_POOL_SIZE: '10', DB_MAX_OVERFLOW: '5', THREADPOOL_TOKENS: '15',
      BACKGROUND_JOBS_ENABLED: 'true', // exactly one backend instance, so exactly one scheduler
      RELEASE_SHA: env.RELEASE_SHA ?? 'unknown',
    };
  }

  /** Called every minute. Starts the container if it is down, keeps it awake, and restarts it after 3 straight failures. */
  async probe(): Promise<{ ok: boolean; failures: number }> {
    let ok = false;
    try {
      const r = await this.containerFetch(new Request('http://backend/ready'), 8000);
      ok = r.status === 200;
    } catch { ok = false; }
    const failures = ok ? 0 : ((await this.ctx.storage.get<number>('failures')) ?? 0) + 1;
    await this.ctx.storage.put('failures', failures);
    if (failures >= 3) { await this.ctx.storage.put('failures', 0); await this.destroy(); }
    return { ok, failures };
  }
}

export class Frontend extends Container<Env> {
  defaultPort = 3000;
  sleepAfter = DAY;
  pingEndpoint = 'localhost/';
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Defence in depth. Cloudflare Access already gates the hostname at the edge and adds this header for
    // every authenticated request (people and service tokens). The backend still verifies the signed token.
    if (!request.headers.get('cf-access-jwt-assertion')) return new Response('Forbidden', { status: 403 });

    const url = new URL(request.url);
    const t = route(url.pathname, url.search);
    const upstream = new Request(new URL(t.path, 'http://container').toString(), request);
    const stub = t.service === 'backend' ? getContainer(env.BACKEND, 'main') : getContainer(env.FRONTEND, 'main');
    return stub.fetch(upstream); // streams (SSE) and forwards WebSocket upgrades
  },

  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    await Promise.allSettled([
      getContainer(env.BACKEND, 'main').probe(),
      getContainer(env.FRONTEND, 'main').fetch(new Request('http://frontend/')),
    ]);
  },
} satisfies ExportedHandler<Env>;
