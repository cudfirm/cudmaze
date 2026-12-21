/* Authentication: sessions, phone OTP (Termii or Twilio Verify), Google OAuth (code flow + PKCE). */
import { nowSec, sha256, randomHex, hmac, safeEqual, b64url, clean, shortId, rateLimit, clientIp, HttpError, json, verifyTurnstile } from './util.js';

const SESSION_DAYS = 30;
export const COOKIE = 'cm_sid';
const OTP_TTL = 600, OTP_MAX_ATTEMPTS = 5;

/* ───────── sessions ───────── */
const cookieStr = (value, maxAge, secure) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
const readCookie = (request) => { const m = (request.headers.get('Cookie') || '').match(new RegExp('(?:^|; )' + COOKIE + '=([a-f0-9]{64})')); return m ? m[1] : null; };

export async function startSession(env, accountId, secure) {
  const raw = randomHex(32), now = nowSec();
  await env.DB.prepare('INSERT INTO auth_sessions (token_hash, account_id, created_at, expires_at) VALUES (?,?,?,?)')
    .bind(await sha256(raw), accountId, now, now + SESSION_DAYS * 86400).run();
  await env.DB.prepare('UPDATE accounts SET last_login_at=? WHERE id=?').bind(now, accountId).run();
  // opportunistic cleanup of expired sessions/states
  await env.DB.batch([env.DB.prepare('DELETE FROM auth_sessions WHERE expires_at < ?').bind(now), env.DB.prepare('DELETE FROM oauth_states WHERE expires_at < ?').bind(now)]);
  return cookieStr(raw, SESSION_DAYS * 86400, secure);
}
export const clearCookie = (secure) => cookieStr('', 0, secure);
export async function endSession(env, request) {
  const raw = readCookie(request);
  if (raw) await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await sha256(raw)).run();
}
/** Returns the signed-in, active account row or null. Suspended accounts are treated as signed out. */
export async function currentAccount(env, request) {
  const raw = readCookie(request); if (!raw) return null;
  return await env.DB.prepare(
    `SELECT a.* FROM auth_sessions s JOIN accounts a ON a.id=s.account_id
     WHERE s.token_hash=? AND s.expires_at>? AND a.status='active'`).bind(await sha256(raw), nowSec()).first();
}
export function requireAccount(account) { if (!account) throw new HttpError(401, 'Please sign in.'); return account; }

/* ───────── account creation / lookup ───────── */
async function createAccount(env, fields) {
  const now = nowSec(); const publicId = shortId(12);
  const r = await env.DB.prepare(
    `INSERT INTO accounts (public_id,email,email_verified,phone,phone_verified_at,display_name,avatar_url,created_at) VALUES (?,?,?,?,?,?,?,?)`)
    .bind(publicId, fields.email ?? null, fields.email ? 1 : 0, fields.phone ?? null, fields.phone ? now : null, fields.name || '', fields.avatar ?? null, now).run();
  const id = r.meta.last_row_id;
  await env.DB.prepare('INSERT INTO profiles (account_id, updated_at) VALUES (?,?)').bind(id, now).run();
  return id;
}
async function identityAccount(env, provider, uid) {
  return await env.DB.prepare(
    `SELECT a.* FROM auth_identities i JOIN accounts a ON a.id=i.account_id WHERE i.provider=? AND i.provider_uid=?`).bind(provider, uid).first();
}
const addIdentity = (env, accountId, provider, uid) =>
  env.DB.prepare('INSERT INTO auth_identities (account_id,provider,provider_uid,created_at) VALUES (?,?,?,?)').bind(accountId, provider, uid, nowSec()).run();

/* ───────── phone numbers ───────── */
export function normalisePhone(input) {
  let p = String(input || '').replace(/[\s()-]/g, '');
  if (/^0\d{10}$/.test(p)) p = '+234' + p.slice(1);           // Nigerian national format 0803...
  else if (/^234\d{10}$/.test(p)) p = '+' + p;
  if (!/^\+[1-9]\d{7,14}$/.test(p)) return null;
  return p;
}
export const maskPhone = (p) => (p ? p.slice(0, 4) + '•••••' + p.slice(-3) : null);

/* ───────── OTP providers ───────── */
export function otpProvider(env) {
  const p = (env.OTP_PROVIDER || '').toLowerCase();
  if (p === 'termii' && env.TERMII_API_KEY && env.TERMII_SENDER_ID && env.AUTH_SECRET) return 'termii';
  if (p === 'twilio' && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_VERIFY_SERVICE_SID) return 'twilio';
  return null;
}
export const googleConfigured = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

const sixDigits = () => { const b = new Uint32Array(1); let n; do { crypto.getRandomValues(b); n = b[0]; } while (n >= 4294000000); return String(n % 1000000).padStart(6, '0'); };

async function twilioCall(env, path, params) {
  const res = await fetch(`https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/${path}`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  return { ok: res.ok, data: await res.json().catch(() => ({})) };
}

export async function phoneStart(env, request, phoneRaw, turnstileToken) {
  const provider = otpProvider(env);
  if (!provider) throw new HttpError(503, 'Phone sign-in is not configured yet.');
  const phone = normalisePhone(phoneRaw);
  if (!phone) throw new HttpError(400, 'Enter a valid phone number, e.g. 0803 123 4567 or +234 803 123 4567.');
  if (!(await verifyTurnstile(env, turnstileToken, clientIp(request)))) throw new HttpError(400, 'Please complete the security check and try again.');
  const ip = await sha256(clientIp(request));
  if (!(await rateLimit(env, `otp:p:${phone}`, 3, 900)) || !(await rateLimit(env, `otp:ip:${ip}`, 10, 3600)))
    throw new HttpError(429, 'Too many code requests. Please wait a few minutes and try again.');
  // global daily ceiling = hard cap on SMS spend / SMS-pumping abuse (override with OTP_DAILY_CAP)
  const cap = Math.max(1, parseInt(env.OTP_DAILY_CAP, 10) || 300);
  if (!(await rateLimit(env, `otp:day:${new Date().toISOString().slice(0, 10)}`, cap, 86400)))
    throw new HttpError(503, 'Phone sign-in is busy right now. Please use Google or try again later.');
  const now = nowSec();
  let codeHash = null;
  if (provider === 'termii') {
    const code = sixDigits();
    const base = (env.TERMII_BASE_URL || 'https://api.ng.termii.com').replace(/\/+$/, '');
    const res = await fetch(`${base}/api/sms/send`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: phone.replace('+', ''), from: env.TERMII_SENDER_ID, sms: `Your CUDMAZE code is ${code}. It expires in 10 minutes. Do not share it.`, type: 'plain', channel: env.TERMII_CHANNEL || 'generic', api_key: env.TERMII_API_KEY }),
    });
    if (!res.ok) { console.error('termii send failed', res.status); throw new HttpError(502, 'We could not send the code. Please try again shortly.'); }
    codeHash = await hmac(env.AUTH_SECRET, `${phone}:${code}`);
  } else {
    const r = await twilioCall(env, 'Verifications', { To: phone, Channel: 'sms' });
    if (!r.ok) { console.error('twilio start failed', r.data && r.data.code); throw new HttpError(502, 'We could not send the code. Please check the number and try again.'); }
  }
  await env.DB.prepare('UPDATE verification_records SET status=? WHERE target=? AND status=?').bind('expired', phone, 'pending').run();
  await env.DB.prepare('INSERT INTO verification_records (kind,target,provider,code_hash,created_at,expires_at) VALUES (?,?,?,?,?,?)')
    .bind('phone_otp', phone, provider, codeHash, now, now + OTP_TTL).run();
  return { phoneMasked: maskPhone(phone), expiresIn: OTP_TTL };
}

/** Verifies the code. Signed-out: logs in or creates the account. Signed-in: links the phone to that account. */
export async function phoneVerify(env, request, phoneRaw, codeRaw, account, secure) {
  const provider = otpProvider(env);
  if (!provider) throw new HttpError(503, 'Phone sign-in is not configured yet.');
  const phone = normalisePhone(phoneRaw); const code = String(codeRaw || '').replace(/\s/g, '');
  if (!phone || !/^\d{6}$/.test(code)) throw new HttpError(400, 'Enter the 6-digit code we sent you.');
  const ip = await sha256(clientIp(request));
  if (!(await rateLimit(env, `otpv:ip:${ip}`, 20, 900))) throw new HttpError(429, 'Too many attempts. Please wait and try again.');
  const now = nowSec();
  const rec = await env.DB.prepare(`SELECT * FROM verification_records WHERE target=? AND status='pending' ORDER BY id DESC LIMIT 1`).bind(phone).first();
  if (!rec || rec.expires_at < now) throw new HttpError(400, 'That code has expired. Request a new one.');
  if (rec.attempts >= OTP_MAX_ATTEMPTS) { await env.DB.prepare(`UPDATE verification_records SET status='failed' WHERE id=?`).bind(rec.id).run(); throw new HttpError(429, 'Too many wrong codes. Request a new one.'); }
  await env.DB.prepare('UPDATE verification_records SET attempts=attempts+1 WHERE id=?').bind(rec.id).run();
  let good = false;
  if (provider === 'termii') good = safeEqual(await hmac(env.AUTH_SECRET, `${phone}:${code}`), rec.code_hash || '');
  else { const r = await twilioCall(env, 'VerificationCheck', { To: phone, Code: code }); good = r.ok && r.data.status === 'approved'; }
  if (!good) throw new HttpError(400, 'That code is not right. Check it and try again.');
  // consume atomically: only one request can flip pending -> verified
  const upd = await env.DB.prepare(`UPDATE verification_records SET status='verified', verified_at=? WHERE id=? AND status='pending'`).bind(now, rec.id).run();
  if (!upd.meta.changes) throw new HttpError(400, 'That code was already used. Request a new one.');

  const existing = await identityAccount(env, 'phone', phone);
  if (account) { // link flow
    if (existing && existing.id !== account.id) throw new HttpError(409, 'That phone number belongs to another CUDMAZE account.');
    if (!existing) {
      await addIdentity(env, account.id, 'phone', phone);
      await env.DB.prepare('UPDATE accounts SET phone=?, phone_verified_at=? WHERE id=?').bind(phone, now, account.id).run();
    }
    return { accountId: account.id, cookie: null, created: false };
  }
  if (existing) {
    if (existing.status !== 'active') throw new HttpError(403, 'This account is suspended. Contact support to appeal.');
    return { accountId: existing.id, cookie: await startSession(env, existing.id, secure), created: false };
  }
  const id = await createAccount(env, { phone });
  await addIdentity(env, id, 'phone', phone);
  return { accountId: id, cookie: await startSession(env, id, secure), created: true };
}

/* ───────── Google OAuth (authorization code + PKCE) ───────── */
const gAuthUrl = (env) => env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const gTokenUrl = (env) => env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const redirectUri = (env, url) => `${(env.SITE_URL || url.origin).replace(/\/+$/, '')}/api/auth/google/callback`;
const safeReturn = (v) => (typeof v === 'string' && /^\/[#?A-Za-z0-9/_\-=&.%]*$/.test(v) && !v.startsWith('//') ? v : '/');

export async function googleStart(env, request, url, account) {
  if (!googleConfigured(env)) throw new HttpError(503, 'Google sign-in is not configured yet.');
  const ip = await sha256(clientIp(request));
  if (!(await rateLimit(env, `g:ip:${ip}`, 20, 600))) throw new HttpError(429, 'Too many attempts. Please wait and try again.');
  const state = randomHex(24), verifier = randomHex(32), nonce = randomHex(16);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const link = url.searchParams.get('link') === '1' && account;
  await env.DB.prepare('INSERT INTO oauth_states (state_hash,code_verifier,nonce,mode,account_id,return_to,expires_at) VALUES (?,?,?,?,?,?,?)')
    .bind(await sha256(state), verifier, nonce, link ? 'link' : 'login', link ? account.id : null, safeReturn(url.searchParams.get('return')), nowSec() + 600).run();
  const q = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(env, url), response_type: 'code', scope: 'openid email profile', state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' });
  return `${gAuthUrl(env)}?${q}`;
}

function jwtPayload(idToken) {
  try { const p = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(decodeURIComponent(escape(atob(p + '==='.slice((p.length + 3) % 4))))); } catch { return null; }
}

/** Returns { cookie, returnTo } or throws HttpError. */
export async function googleCallback(env, request, url, secure) {
  if (!googleConfigured(env)) throw new HttpError(503, 'Google sign-in is not configured yet.');
  const state = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '';
  if (url.searchParams.get('error') || !state || !code) throw new HttpError(400, 'Google sign-in was cancelled or failed.');
  const sh = await sha256(state);
  const st = await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash=? RETURNING *').bind(sh).first(); // single use
  if (!st || st.expires_at < nowSec()) throw new HttpError(400, 'This sign-in link has expired. Please try again.');
  const res = await fetch(gTokenUrl(env), {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(env, url), grant_type: 'authorization_code', code_verifier: st.code_verifier }),
  });
  const tok = await res.json().catch(() => ({}));
  if (!res.ok || !tok.id_token) { console.error('google token exchange failed', res.status); throw new HttpError(502, 'Google sign-in failed. Please try again.'); }
  // The ID token came straight from Google's token endpoint over TLS, so (per OIDC Core 3.1.3.7) signature checks may be skipped; claims are still validated.
  const c = jwtPayload(tok.id_token);
  const issOk = c && (c.iss === 'https://accounts.google.com' || c.iss === 'accounts.google.com');
  if (!c || !issOk || c.aud !== env.GOOGLE_CLIENT_ID || c.exp < nowSec() || c.nonce !== st.nonce || !c.sub) throw new HttpError(400, 'Google sign-in could not be verified.');
  const email = c.email && c.email_verified ? String(c.email).toLowerCase() : null;
  const now = nowSec();
  let accountId; const existing = await identityAccount(env, 'google', c.sub);
  if (st.mode === 'link') {
    if (existing && existing.id !== st.account_id) throw new HttpError(409, 'That Google account belongs to another CUDMAZE account.');
    if (!existing) {
      await addIdentity(env, st.account_id, 'google', c.sub);
      const me = await env.DB.prepare('SELECT email FROM accounts WHERE id=?').bind(st.account_id).first();
      if (email && !me.email) { try { await env.DB.prepare('UPDATE accounts SET email=?, email_verified=1 WHERE id=?').bind(email, st.account_id).run(); } catch { /* email already used elsewhere: keep identity only */ } }
    }
    return { cookie: null, returnTo: st.return_to };
  }
  if (existing) {
    if (existing.status !== 'active') throw new HttpError(403, 'This account is suspended. Contact support to appeal.');
    accountId = existing.id;
  } else {
    const byEmail = email ? await env.DB.prepare(`SELECT id,status FROM accounts WHERE email=?`).bind(email).first() : null;
    if (byEmail) { if (byEmail.status !== 'active') throw new HttpError(403, 'This account is suspended.'); accountId = byEmail.id; }
    else accountId = await createAccount(env, { email, name: clean(c.name, 80), avatar: /^https:\/\//.test(c.picture || '') ? c.picture : null });
    await addIdentity(env, accountId, 'google', c.sub);
  }
  return { cookie: await startSession(env, accountId, secure), returnTo: st.return_to };
}
