/* CUDMAZE API (Cloudflare Pages Function, catch-all for /api/*). D1 is bound as DB.
   Phase 1: config, auth (Google + phone OTP), profiles, seller profiles, categories, listings (read), home feed. */
import { json, fail, clean, csrfCheck, readJson, HttpError, nowSec, rateLimit, sha256, clientIp, shortId } from '../_lib/util.js';
import * as auth from '../_lib/auth.js';
import * as L from '../_lib/listings.js';

const HANDLE_RE = /^[a-z][a-z0-9_]{2,19}$/;
const RESERVED = new Set(['admin', 'cudmaze', 'support', 'help', 'system', 'moderator', 'root', 'api']);

function accountView(a, profile, seller, identities) {
  return {
    id: a.public_id, displayName: a.display_name, avatar: a.avatar_url, role: a.role,
    email: a.email, phone: auth.maskPhone(a.phone), phoneVerified: !!a.phone_verified_at, emailVerified: !!a.email_verified,
    identities: identities.map((i) => i.provider), createdAt: a.created_at,
    profile: profile ? { handle: profile.handle, bio: profile.bio, city: profile.city, area: profile.area } : null,
    seller: seller ? { slug: seller.slug, name: seller.name, tagline: seller.tagline, bio: seller.bio, city: seller.city, area: seller.area, market: seller.market, verification: seller.verification_status } : null,
  };
}
async function loadMe(env, a) {
  const [profile, seller, ids] = await Promise.all([
    env.DB.prepare('SELECT * FROM profiles WHERE account_id=?').bind(a.id).first(),
    env.DB.prepare('SELECT * FROM seller_profiles WHERE account_id=?').bind(a.id).first(),
    env.DB.prepare('SELECT provider FROM auth_identities WHERE account_id=?').bind(a.id).all(),
  ]);
  return accountView(a, profile, seller, ids.results);
}
const slugify = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'seller';

async function route(request, env) {
  const url = new URL(request.url); const secure = url.protocol === 'https:';
  const path = url.pathname.replace(/\/+$/, ''); const method = request.method; const q = url.searchParams;
  const isWrite = method !== 'GET' && method !== 'HEAD';
  let body = {};
  if (isWrite) { csrfCheck(request, url); body = await readJson(request); }
  const account = await auth.currentAccount(env, request);

  /* ── public config ── */
  if (path === '/api/config' && method === 'GET')
    return json({ ok: true, auth: { google: auth.googleConfigured(env), phone: !!auth.otpProvider(env) }, currency: 'NGN' });

  /* ── auth ── */
  if (path === '/api/auth/me' && method === 'GET') return json({ ok: true, account: account ? await loadMe(env, account) : null });
  if (path === '/api/auth/logout' && method === 'POST') { await auth.endSession(env, request); return json({ ok: true }, 200, { 'Set-Cookie': auth.clearCookie(secure) }); }
  if (path === '/api/auth/phone/start' && method === 'POST') return json({ ok: true, ...(await auth.phoneStart(env, request, body.phone)) });
  if (path === '/api/auth/phone/verify' && method === 'POST') {
    const r = await auth.phoneVerify(env, request, body.phone, body.code, account, secure);
    const acc = await env.DB.prepare('SELECT * FROM accounts WHERE id=?').bind(r.accountId).first();
    return json({ ok: true, created: r.created, account: await loadMe(env, acc) }, 200, r.cookie ? { 'Set-Cookie': r.cookie } : {});
  }
  if (path === '/api/auth/google/start' && method === 'GET') {
    const to = await auth.googleStart(env, request, url, account);
    return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store' } });
  }
  if (path === '/api/auth/google/callback' && method === 'GET') {
    try {
      const r = await auth.googleCallback(env, request, url, secure);
      const h = new Headers({ Location: r.returnTo || '/', 'Cache-Control': 'no-store' }); if (r.cookie) h.append('Set-Cookie', r.cookie);
      return new Response(null, { status: 302, headers: h });
    } catch (e) {
      const msg = e instanceof HttpError ? e.message : 'Google sign-in failed.';
      return new Response(null, { status: 302, headers: { Location: '/#/signin?error=' + encodeURIComponent(msg), 'Cache-Control': 'no-store' } });
    }
  }

  /* ── public catalogue ── */
  if (path === '/api/categories' && method === 'GET') return json({ ok: true, categories: await L.categoriesWithCounts(env) });
  if (path === '/api/home' && method === 'GET') return json({ ok: true, ...(await L.homeFeed(env, clean(q.get('city'), 60))) });
  if (path === '/api/listings' && method === 'GET') {
    const ids = (q.get('ids') || '').split(',').map((s) => s.trim()).filter((s) => /^[a-z0-9-]{3,80}$/.test(s)).slice(0, 24);
    const num = (k) => (q.get(k) !== null && q.get(k) !== '' ? Number(q.get(k)) : NaN);
    return json({ ok: true, ...(await L.search(env, {
      q: q.get('q'), category: q.get('category'), sub: q.get('sub'), city: q.get('city'), seller: q.get('seller'), sort: q.get('sort'),
      types: (q.get('type') || '').split(',').filter(Boolean), ids: q.get('ids') ? ids : null, limit: q.get('limit'), page: q.get('page'), minPrice: num('min'), maxPrice: num('max'),
    })) });
  }
  let m;
  if ((m = path.match(/^\/api\/listings\/([a-z0-9-]{3,80})$/)) && method === 'GET') return json({ ok: true, listing: await L.detail(env, m[1], account) });
  if ((m = path.match(/^\/api\/listings\/([a-z0-9-]{3,80})\/view$/)) && method === 'POST') {
    const ip = await sha256(clientIp(request));
    if (await rateLimit(env, `view:${m[1]}:${ip}`, 1, 1800)) {
      await env.DB.prepare(`UPDATE listings SET views=views+1 WHERE public_id=? AND status IN ('active','expiring_soon') AND expires_at>?`).bind(m[1], nowSec()).run();
    }
    return json({ ok: true });
  }
  if ((m = path.match(/^\/api\/sellers\/([a-z0-9-]{2,80})$/)) && method === 'GET') return json({ ok: true, seller: await L.sellerPublic(env, m[1]) });

  /* ── everything below needs a signed-in account; ownership is always taken from the session, never from the request ── */
  auth.requireAccount(account);

  if (path === '/api/me/profile' && method === 'PUT') {
    const name = clean(body.displayName, 60); const bio = clean(body.bio, 300);
    const city = clean(body.city, 60), area = clean(body.area, 60);
    const keepHandle = body.handle === undefined; // omitted = leave unchanged; empty string = clear
    let handle = keepHandle || body.handle === '' ? null : String(body.handle).toLowerCase().trim();
    if (!name) return fail(400, 'Please enter your name.');
    if (handle !== null && (!HANDLE_RE.test(handle) || RESERVED.has(handle))) return fail(400, 'Username must be 3–20 characters: lowercase letters, numbers or underscores, starting with a letter.');
    try {
      await env.DB.batch([
        env.DB.prepare('UPDATE accounts SET display_name=? WHERE id=?').bind(name, account.id),
        env.DB.prepare('UPDATE profiles SET handle=CASE WHEN ?6 THEN handle ELSE ?1 END, bio=?2, city=?3, area=?4, updated_at=?5 WHERE account_id=?7').bind(handle, bio, city, area, nowSec(), keepHandle ? 1 : 0, account.id),
      ]);
    } catch (e) { if (String(e).includes('UNIQUE')) return fail(409, 'That username is taken.'); throw e; }
    return json({ ok: true, account: await loadMe(env, { ...account, display_name: name }) });
  }

  if (path === '/api/me/seller' && (method === 'POST' || method === 'PUT')) {
    const name = clean(body.name, 60); if (name.length < 2) return fail(400, 'Please enter your shop or seller name.');
    const f = { tagline: clean(body.tagline, 100), bio: clean(body.bio, 600), city: clean(body.city, 60), area: clean(body.area, 60), market: clean(body.market, 80) };
    const existing = await env.DB.prepare('SELECT id FROM seller_profiles WHERE account_id=?').bind(account.id).first();
    if (method === 'POST') {
      if (existing) return fail(409, 'You already have a seller profile.');
      const base = slugify(name); let slug = base, n = 1;
      while (await env.DB.prepare('SELECT 1 FROM seller_profiles WHERE slug=?').bind(slug).first()) slug = `${base}-${++n}${n > 5 ? shortId(3) : ''}`;
      await env.DB.prepare(`INSERT INTO seller_profiles (slug,account_id,name,tagline,bio,city,area,market,source,created_at) VALUES (?,?,?,?,?,?,?,?, 'user', ?)`)
        .bind(slug, account.id, name, f.tagline, f.bio, f.city, f.area, f.market, nowSec()).run();
    } else {
      if (!existing) return fail(404, 'Create a seller profile first.');
      await env.DB.prepare('UPDATE seller_profiles SET name=?, tagline=?, bio=?, city=?, area=?, market=? WHERE account_id=?').bind(name, f.tagline, f.bio, f.city, f.area, f.market, account.id).run();
    }
    return json({ ok: true, account: await loadMe(env, account) }, method === 'POST' ? 201 : 200);
  }
  return fail(404, 'Not found.');
}

export async function onRequest({ request, env }) {
  if (!env.DB) return fail(503, 'The database is not connected yet. See DEPLOY.md.');
  try { return await route(request, env); }
  catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.message);
    console.error(e); return fail(500, 'Something went wrong. Please try again.');
  }
}
