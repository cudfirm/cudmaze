/* Shared helpers for CUDMAZE Pages Functions. */
const enc = new TextEncoder();
export const nowSec = () => Math.floor(Date.now() / 1000);
export const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomHex = (bytes = 32) => toHex(crypto.getRandomValues(new Uint8Array(bytes)));
export const sha256 = async (t) => toHex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
export async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}
export const fail = (status, error, extra = {}) => json({ ok: false, error, ...extra }, status);
export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

export const clientIp = (request) => request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';

/** Fixed-window limiter backed by D1. Returns true if the call is allowed. */
export async function rateLimit(env, key, limit, windowSec) {
  const now = nowSec();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END
     RETURNING count`).bind(key, now, windowSec).first();
  // housekeeping: ~1% of calls drop counters idle for over a day so the table cannot grow forever
  if (Math.random() < 0.01) await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now - 86400).run();
  return row.count <= limit;
}

/** Cloudflare Turnstile. Active only when TURNSTILE_SECRET is set; then a valid token is mandatory. */
export const turnstileEnabled = (env) => !!(env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY);
export async function verifyTurnstile(env, token, ip) {
  if (!turnstileEnabled(env)) return true;
  if (!token || typeof token !== 'string' || token.length > 2048) return false;
  try {
    const res = await fetch(env.TURNSTILE_VERIFY_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
    });
    const d = await res.json().catch(() => ({}));
    return res.ok && d.success === true;
  } catch { return false; }
}

/** CSRF guard for state-changing requests: same-origin browser calls with a JSON body only. */
export function csrfCheck(request, url) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) throw new HttpError(403, 'Cross-site request blocked.');
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) throw new HttpError(415, 'JSON required.');
}
export async function readJson(request) {
  const b = await request.json().catch(() => null);
  if (b === null || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'Invalid request.');
  return b;
}
export const shortId = (len = 12) => { // unambiguous lowercase alphabet, rejection-free modulo is fine at this size
  const a = 'abcdefghjkmnpqrstuvwxyz23456789'; const r = crypto.getRandomValues(new Uint8Array(len));
  return [...r].map((x) => a[x % a.length]).join('');
};
