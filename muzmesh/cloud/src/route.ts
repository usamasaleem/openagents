// Same routing the local Caddy proxy does (muzmesh-ctl): /wsapi/* (prefix stripped) and /v1/* go to the
// backend, everything else to the frontend. Pure, so it is unit-tested without Cloudflare.
export type Target = { service: 'backend' | 'frontend'; path: string };

export function route(pathname: string, search = ''): Target {
  if (pathname === '/wsapi' || pathname.startsWith('/wsapi/')) {
    return { service: 'backend', path: (pathname.slice('/wsapi'.length) || '/') + search };
  }
  if (pathname === '/v1' || pathname.startsWith('/v1/')) return { service: 'backend', path: pathname + search };
  return { service: 'frontend', path: pathname + search };
}
