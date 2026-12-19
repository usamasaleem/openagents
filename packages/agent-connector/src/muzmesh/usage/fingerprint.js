'use strict';

const crypto = require('crypto');
const os = require('os');

/** One-way stable account fingerprint. The raw identity never leaves this
 *  process (and is never stored in the spool or sent to the workspace). */
function fingerprint(provider, rawIdentity) {
  const material = `${provider}:${String(rawIdentity == null ? '' : rawIdentity).trim()}`;
  return crypto.createHash('sha256').update(material, 'utf8').digest('hex').slice(0, 32);
}

function keyFingerprint(provider, apiKey) {
  if (!apiKey) return null;
  return fingerprint(provider, crypto.createHash('sha256').update(String(apiKey), 'utf8').digest('hex'));
}

function localUserIdentity(provider, suffix = '') {
  let user = 'unknown';
  try { user = os.userInfo().username || os.hostname() || 'unknown'; } catch {}
  return `${provider}:local:${user}${suffix ? `:${suffix}` : ''}`;
}

function safeLabel(value, fallback, limit = 80) {
  const s = String(value == null ? '' : value).replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  return (s || fallback || '').slice(0, limit);
}

function toIso(value) {
  if (value == null) return null;
  if (typeof value === 'number') {
    const ms = value > 1e12 ? value : value > 1e9 ? value * 1000 : null;
    if (!ms) return null;
    try { return new Date(ms).toISOString(); } catch { return null; }
  }
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s) return null;
    const n = Number(s);
    if (Number.isFinite(n) && /^\d+(\.\d+)?$/.test(s)) return toIso(n);
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function toEpochSeconds(value) {
  const iso = toIso(value);
  return iso ? Math.floor(new Date(iso).getTime() / 1000) : null;
}

module.exports = { fingerprint, keyFingerprint, localUserIdentity, safeLabel, toIso, toEpochSeconds };
