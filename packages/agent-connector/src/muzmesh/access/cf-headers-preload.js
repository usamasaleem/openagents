'use strict';
/**
 * Opt-in: lets a connector on another machine reach a Muzmesh workspace that sits
 * behind Cloudflare Access, using an Access *service token* (Zero Trust -> Access
 * -> Service Auth). Nothing happens unless all three variables are set:
 *
 *   MUZMESH_CF_ACCESS_HOST           ai.muzmeshcreative.com
 *   MUZMESH_CF_ACCESS_CLIENT_ID      <service token id>
 *   MUZMESH_CF_ACCESS_CLIENT_SECRET  <service token secret>
 *   NODE_OPTIONS="--require /path/to/cf-headers-preload.js"
 *
 * It adds the two CF-Access-* headers to requests for that one host only (http, https,
 * fetch, and therefore websockets). The connector still authenticates to the app with
 * its own per-device credential; the service token only gets it through the edge.
 */
const http = require('http');
const https = require('https');

function install({ host, id, secret, targets = { http, https }, fetchHolder = globalThis } = {}) {
  if (!host || !id || !secret) return false;
  const extra = { 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret };
  const hostOf = (arg) => {
    if (typeof arg === 'string') { try { return new URL(arg).hostname; } catch { return ''; } }
    if (arg instanceof URL) return arg.hostname;
    if (arg && typeof arg === 'object') return String(arg.hostname || arg.host || '').split(':')[0];
    return '';
  };
  const wrap = (orig) => function patched(first, second, third) {
    const isUrl = typeof first === 'string' || first instanceof URL;
    const matches = hostOf(first) === host || (isUrl && second && typeof second === 'object' && hostOf(second) === host);
    if (!matches) return orig.apply(this, arguments);
    if (isUrl) {
      const opts = typeof second === 'object' && second ? { ...second } : {};
      opts.headers = { ...(opts.headers || {}), ...extra };
      return orig.call(this, first, opts, typeof second === 'function' ? second : third);
    }
    const opts = { ...first, headers: { ...(first.headers || {}), ...extra } };
    return orig.call(this, opts, second);
  };
  for (const mod of Object.values(targets)) { mod.request = wrap(mod.request); mod.get = wrap(mod.get); }
  const origFetch = fetchHolder.fetch;
  if (typeof origFetch === 'function') {
    fetchHolder.fetch = function patchedFetch(input, init = {}) {
      let h = '';
      try { h = new URL(typeof input === 'string' || input instanceof URL ? input : input.url).hostname; } catch { /* ignore */ }
      if (h !== host) return origFetch.call(this, input, init);
      const headers = new Headers(init.headers || (typeof input === 'object' && input.headers) || {});
      for (const [k, v] of Object.entries(extra)) headers.set(k, v);
      return origFetch.call(this, input, { ...init, headers });
    };
  }
  return true;
}

install({
  host: process.env.MUZMESH_CF_ACCESS_HOST,
  id: process.env.MUZMESH_CF_ACCESS_CLIENT_ID,
  secret: process.env.MUZMESH_CF_ACCESS_CLIENT_SECRET,
});

module.exports = { install };
