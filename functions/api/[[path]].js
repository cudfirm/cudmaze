/* CUDMAZE API (Cloudflare Pages Function, catch-all for /api/*). D1 is bound as DB.
   Phase 1: config, auth (Google + phone OTP), profiles, seller profiles, categories, listings (read), home feed. */
import * as lw from '../_lib/listing-write.js';
import * as by from '../_lib/buyer.js';
import * as lc from '../_lib/lifecycle.js';
import * as msg from '../_lib/messaging.js';
import * as rv from '../_lib/reviews.js';
import * as sp from '../_lib/special.js';
import { json, fail, clean, csrfCheck, readJson, HttpError, nowSec, rateLimit, sha256, clientIp, shortId, turnstileEnabled } from '../_lib/util.js';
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

async function route(request, env, ctx) {
  const url = new URL(request.url); const secure = url.protocol === 'https:';
  const path = url.pathname.replace(/\/+$/, ''); const method = request.method; const q = url.searchParams;
  const isWrite = method !== 'GET' && method !== 'HEAD';
  let body = {};
  const isUpload = method === 'POST' && (path === '/api/me/uploads' || path === '/api/me/chat-uploads'); // binary body: Origin is still enforced, JSON content-type is not
  if (isUpload) { const o = request.headers.get('Origin'); if (o && o !== url.origin) throw new HttpError(403, 'Cross-site request blocked.'); }
  else if (isWrite) { csrfCheck(request, url); body = await readJson(request); }
  const account = await auth.currentAccount(env, request);

  /* ── public config ── */
  if (path === '/api/config' && method === 'GET' && ctx?.waitUntil) ctx.waitUntil(lc.sweepIfDue(env)); // lazy scheduler: every page load gives the expiry check a chance to run (at most once per 10 minutes)
  if (path === '/api/config' && method === 'GET')
    return json({ ok: true, auth: { google: auth.googleConfigured(env), phone: !!auth.otpProvider(env), turnstileSiteKey: turnstileEnabled(env) ? env.TURNSTILE_SITE_KEY : null }, currency: 'NGN',
      packages: (await env.DB.prepare(`SELECT duration_days AS days, price_kobo AS priceKobo FROM listing_packages WHERE kind='listing' AND active=1 ORDER BY duration_days`).all()).results });

  /* ── auth ── */
  if (path === '/api/auth/me' && method === 'GET') return json({ ok: true, account: account ? await loadMe(env, account) : null });
  if (path === '/api/auth/logout' && method === 'POST') { await auth.endSession(env, request); return json({ ok: true }, 200, { 'Set-Cookie': auth.clearCookie(secure) }); }
  if (path === '/api/auth/phone/start' && method === 'POST') return json({ ok: true, ...(await auth.phoneStart(env, request, body.phone, body.turnstileToken)) });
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
  if (path === '/api/home' && method === 'GET') return json(await sp.addRatings(env, { ok: true, ...(await L.homeFeed(env, clean(q.get('city'), 60))) }));
  if (path === '/api/listings' && method === 'GET') {
    const ids = (q.get('ids') || '').split(',').map((s) => s.trim()).filter((s) => /^[a-z0-9-]{3,80}$/.test(s)).slice(0, 24);
    const num = (k) => (q.get(k) !== null && q.get(k) !== '' ? Number(q.get(k)) : NaN);
    return json(await sp.addRatings(env, { ok: true, ...(await L.search(env, {
      q: q.get('q'), category: q.get('category'), sub: q.get('sub'), city: q.get('city'), seller: q.get('seller'), sort: q.get('sort'),
      types: (q.get('type') || '').split(',').filter(Boolean), ids: q.get('ids') ? ids : null, limit: q.get('limit'), page: q.get('page'), minPrice: num('min'), maxPrice: num('max'),
    })) }));
  }
  let m;
  if ((m = path.match(/^\/api\/listings\/([a-z0-9-]{3,80})$/)) && method === 'GET') { const d = await L.detail(env, m[1], account); if (d.category?.slug === 'events-tickets') d.ticketAvailability = await sp.ticketAvailability(env, d.id, d.details?.ticketTypes); return json({ ok: true, listing: d }); }
  if ((m = path.match(/^\/api\/listings\/([a-z0-9-]{3,80})\/view$/)) && method === 'POST') {
    const ip = await sha256(clientIp(request));
    if (await rateLimit(env, `view:${m[1]}:${ip}`, 1, 1800)) {
      const t = nowSec(); await env.DB.batch([env.DB.prepare(`UPDATE listings SET views=views+1 WHERE public_id=? AND status IN ('active','expiring_soon') AND expires_at>?`).bind(m[1], t),
        env.DB.prepare(`INSERT INTO listing_views_daily (listing_id, day, views) SELECT id, ?, 1 FROM listings WHERE public_id=? AND status IN ('active','expiring_soon') AND expires_at>? ON CONFLICT(listing_id, day) DO UPDATE SET views=views+1`).bind(new Date(t * 1000).toISOString().slice(0, 10), m[1], t)]);
    }
    return json({ ok: true });
  }
  if ((m = path.match(/^\/api\/sellers\/([a-z0-9-]{2,80})$/)) && method === 'GET') return json({ ok: true, seller: await L.sellerPublic(env, m[1]) });

  /* ── public reviews ── */
  if ((m = path.match(/^\/api\/sellers\/([a-z0-9-]{2,80})\/reviews$/)) && method === 'GET') return json({ ok: true, ...(await rv.sellerReviews(env, m[1], url.searchParams.get('page'))) });
  if ((m = path.match(/^\/api\/listings\/([a-z0-9-]{3,80})\/reviews$/)) && method === 'GET') return json({ ok: true, ...(await rv.listingReviews(env, m[1], url.searchParams.get('page'))) });

  /* ── public buyer routes: shared collections, guest cart pricing ── */
  if ((m = path.match(/^\/api\/collections\/([a-z0-9]{6,20})$/)) && method === 'GET') return json({ ok: true, collection: await by.getCollection(env, account, m[1]) });
  if (path === '/api/cart/quote' && method === 'POST') {
    if (!(await rateLimit(env, `quote:${await sha256(clientIp(request))}`, 120, 3600))) return fail(429, 'Too many requests. Please wait a little.');
    return json({ ok: true, ...(await by.cartQuote(env, body.items)) });
  }

  /* ── public media (R2). Only objects under listings/ are served; with no MEDIA binding this is a plain 404 ── */
  if ((m = path.match(/^\/api\/media\/(listings\/[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,200})$/)) && method === 'GET') {
    if (!env.MEDIA || m[1].includes('..')) return fail(404, 'Not found.');
    const obj = await env.MEDIA.get(m[1]); if (!obj) return fail(404, 'Not found.');
    const type = obj.httpMetadata?.contentType || '';
    if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return fail(404, 'Not found.'); // never serve anything that is not a vetted image
    return new Response(obj.body, { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=86400' } });
  }
  if (path.startsWith('/api/media/')) return fail(404, 'Not found.');

  /* ── everything below needs a signed-in account; ownership is always taken from the session, never from the request ── */
  auth.requireAccount(account);

  /* ── event desk, tickets, responses ── */
  if (path === '/api/me/tickets' && method === 'GET') return json({ ok: true, tickets: await sp.myTickets(env, account) });
  if ((m = path.match(/^\/api\/me\/events\/([a-z0-9]{6,20})\/(desk|checkin)$/))) { if (m[2] === 'desk' && method === 'GET') return json({ ok: true, ...(await sp.eventDesk(env, account, m[1])) }); if (m[2] === 'checkin' && method === 'POST') return json({ ok: true, ...(await sp.checkIn(env, account, m[1], body.code)) }); }
  if ((m = path.match(/^\/api\/me\/tickets\/([a-z0-9]{6,20})\/cancel$/)) && method === 'POST') return json({ ok: true, ...(await sp.cancelTicket(env, account, m[1])) });
  if ((m = path.match(/^\/api\/me\/conversations\/([a-z0-9]{6,20})\/tickets$/)) && method === 'POST') return json({ ok: true, ...(await sp.issueTickets(env, account, m[1], body)) }, 201);
  if ((m = path.match(/^\/api\/me\/listings\/([a-z0-9]{6,20})\/responses$/)) && method === 'GET') return json({ ok: true, responses: await sp.responsesFor(env, account, m[1]) });

  /* ── deals + reviews ── */
  if (path === '/api/me/deals' && method === 'GET') return json({ ok: true, deals: await rv.myDeals(env, account) });
  if (path === '/api/me/deals' && method === 'POST') return json({ ok: true, ...(await rv.confirmDeal(env, account, String(body.conversationId || ''))) }, 201);
  if ((m = path.match(/^\/api\/me\/deals\/([a-z0-9]{6,20})$/)) && method === 'GET') return json({ ok: true, deal: await rv.getDeal(env, account, m[1]) });
  if (path === '/api/me/reviews' && method === 'GET') return json({ ok: true, ...(await rv.myReviews(env, account)) });
  if (path === '/api/me/reviews' && method === 'POST') return json({ ok: true, ...(await rv.createReview(env, account, body)) }, 201);
  if ((m = path.match(/^\/api\/me\/reviews\/([a-z0-9]{6,20})(?:\/(reply))?$/))) { if (!m[2] && method === 'PUT') return json({ ok: true, ...(await rv.updateReview(env, account, m[1], body)) }); if (m[2] && method === 'POST') return json({ ok: true, ...(await rv.replyToReview(env, account, m[1], body)) }); }
  if ((m = path.match(/^\/api\/reviews\/([a-z0-9]{6,20})\/report$/)) && method === 'POST') return json({ ok: true, ...(await rv.reportReview(env, account, m[1], body)) });

  /* ── messaging ── */
  if (path === '/api/me/chat-uploads' && method === 'POST') return json({ ok: true, ...(await msg.saveChatUpload(env, account, request)) }, 201);
  if (path === '/api/me/conversations' && method === 'GET') return json({ ok: true, conversations: await msg.listConversations(env, account) });
  if (path === '/api/me/conversations' && method === 'POST') return json({ ok: true, ...(await msg.startConversation(env, account, body)) }, 201);
  if ((m = path.match(/^\/api\/me\/conversations\/([a-z0-9]{6,20})(?:\/(messages|block|report|image\/(\d{1,12})))?$/))) {
    const [, cid, sub, mid] = m;
    if (!sub && method === 'GET') return json({ ok: true, ...(await msg.getThread(env, account, cid, url.searchParams.get('after'))) });
    if (sub === 'messages' && method === 'POST') return json({ ok: true, ...(await msg.sendMessage(env, account, cid, body)) }, 201);
    if (sub === 'block' && method === 'PUT') return json({ ok: true, ...(await msg.setBlock(env, account, cid, true)) });
    if (sub === 'block' && method === 'DELETE') return json({ ok: true, ...(await msg.setBlock(env, account, cid, false)) });
    if (sub === 'report' && method === 'POST') return json({ ok: true, ...(await msg.reportUser(env, account, cid, body)) });
    if (mid && method === 'GET') return await msg.chatImage(env, account, cid, Number(mid));
  }

  /* ── lifecycle: notifications, renewals, dashboard ── */
  if (path === '/api/me/notifications' && method === 'GET') { await lc.sweepIfDue(env); return json({ ok: true, ...(await lc.listNotifications(env, account)) }); }
  if (path === '/api/me/notifications/read' && method === 'POST') return json(await lc.markRead(env, account, body));
  if (path === '/api/me/dashboard' && method === 'GET') return json({ ok: true, ...(await lc.dashboard(env, account)) });
  if ((m = path.match(/^\/api\/me\/listings\/([a-z0-9]{6,20})\/renew$/)) && method === 'POST') return json({ ok: true, ...(await lc.renewListing(env, account, m[1], body)) });
  if ((m = path.match(/^\/api\/me\/listings\/([a-z0-9]{6,20})\/renewals$/)) && method === 'GET') return json({ ok: true, renewals: await lc.renewalHistory(env, account, m[1]) });

  /* ── buyer tools (all scoped to the signed-in account) ── */
  if (path === '/api/me/saved' && method === 'GET') return json({ ok: true, ...(await by.savedSummary(env, account)) });
  if (path === '/api/me/favourites' && method === 'GET') return json({ ok: true, items: await by.listFavourites(env, account) });
  if (path === '/api/me/favourites/merge' && method === 'POST') return json({ ok: true, ...(await by.mergeFavourites(env, account, body.ids)) });
  if ((m = path.match(/^\/api\/me\/favourites\/([a-z0-9-]{3,80})$/))) { if (method === 'PUT') return json({ ok: true, ...(await by.addFavourite(env, account, m[1])) }); if (method === 'DELETE') return json({ ok: true, ...(await by.removeFavourite(env, account, m[1])) }); }
  if (path === '/api/me/collections' && method === 'GET') return json({ ok: true, collections: await by.listCollections(env, account) });
  if (path === '/api/me/collections' && method === 'POST') return json({ ok: true, ...(await by.createCollection(env, account, body)) }, 201);
  if ((m = path.match(/^\/api\/me\/collections\/for\/([a-z0-9-]{3,80})$/)) && method === 'GET') return json({ ok: true, collections: await by.collectionsFor(env, account, m[1]) });
  if ((m = path.match(/^\/api\/me\/collections\/([a-z0-9]{6,20})$/))) { if (method === 'PUT') return json({ ok: true, ...(await by.updateCollection(env, account, m[1], body)) }); if (method === 'DELETE') return json({ ok: true, ...(await by.deleteCollection(env, account, m[1])) }); }
  if ((m = path.match(/^\/api\/me\/collections\/([a-z0-9]{6,20})\/items\/([a-z0-9-]{3,80})$/))) { if (method === 'PUT') return json({ ok: true, ...(await by.collectionAdd(env, account, m[1], m[2])) }); if (method === 'DELETE') return json({ ok: true, ...(await by.collectionRemove(env, account, m[1], m[2])) }); }
  if (path === '/api/cart' && method === 'GET') return json({ ok: true, ...(await by.getCart(env, account)) });
  if (path === '/api/cart/items' && method === 'POST') return json({ ok: true, ...(await by.cartAdd(env, account, body)) }, 201);
  if (path === '/api/cart/merge' && method === 'POST') return json({ ok: true, ...(await by.cartMerge(env, account, body.items)) });
  if ((m = path.match(/^\/api\/cart\/items\/(\d{1,12})$/))) { if (method === 'PUT') return json({ ok: true, ...(await by.cartSet(env, account, Number(m[1]), body)) }); if (method === 'DELETE') return json({ ok: true, ...(await by.cartRemove(env, account, Number(m[1]))) }); }
  if (path === '/api/me/follows' && method === 'GET') return json({ ok: true, sellers: await by.listFollows(env, account) });
  if ((m = path.match(/^\/api\/me\/follows\/([a-z0-9-]{2,80})$/))) { if (method === 'PUT') return json({ ok: true, ...(await by.follow(env, account, m[1])) }); if (method === 'DELETE') return json({ ok: true, ...(await by.unfollow(env, account, m[1])) }); }
  if (path === '/api/me/saved-searches' && method === 'GET') return json({ ok: true, searches: await by.listSearches(env, account) });
  if (path === '/api/me/saved-searches' && method === 'POST') return json({ ok: true, ...(await by.createSearch(env, account, body)) }, 201);
  if ((m = path.match(/^\/api\/me\/saved-searches\/([a-z0-9]{6,20})$/)) && method === 'DELETE') return json({ ok: true, ...(await by.deleteSearch(env, account, m[1])) });

  /* ── listing management (owner only; ownership is re-checked inside every function) ── */
  if (path === '/api/me/uploads' && method === 'POST') return json({ ok: true, ...(await lw.saveUpload(env, account, request)) }, 201);
  if (path === '/api/me/listings' && method === 'GET') { await lc.sweepIfDue(env); return json({ ok: true, listings: await lw.myListings(env, account) }); }
  if (path === '/api/me/listings' && method === 'POST') return json({ ok: true, ...(await lw.createListing(env, account, body)) }, 201);
  if ((m = path.match(/^\/api\/me\/listings\/([a-z0-9]{6,20})$/))) {
    if (method === 'GET') return json({ ok: true, listing: await lw.myListing(env, account, m[1]) });
    if (method === 'PUT') return json({ ok: true, ...(await lw.updateListing(env, account, m[1], body)) });
    if (method === 'DELETE') return json({ ok: true, ...(await lw.removeListing(env, account, m[1])) });
  }
  if ((m = path.match(/^\/api\/listings\/([a-z0-9]{6,20})\/report$/)) && method === 'POST') return json({ ok: true, ...(await lw.reportListing(env, account, m[1], body)) });
  /* ── staff only (404 for everyone else) ── */
  if (path.startsWith('/api/admin/')) {
    lw.requireStaff(account);
    if (path === '/api/admin/queue' && method === 'GET') return json({ ok: true, ...(await lw.adminQueue(env)), userReports: await msg.userReportQueue(env), suspended: await msg.suspendedAccounts(env), reviewReports: await rv.reviewReportQueue(env) });
    if ((m = path.match(/^\/api\/admin\/reviews\/([a-z0-9]{6,20})\/moderate$/)) && method === 'POST') return json(await rv.moderateReview(env, account, m[1], body));
    if ((m = path.match(/^\/api\/admin\/user-reports\/(\d{1,12})\/resolve$/)) && method === 'POST') return json(await msg.resolveUserReport(env, account, Number(m[1]), body));
    if ((m = path.match(/^\/api\/admin\/accounts\/([a-z0-9]{6,20})\/restore$/)) && method === 'POST') return json(await msg.restoreAccount(env, account, m[1]));
    if ((m = path.match(/^\/api\/admin\/listings\/([a-z0-9]{6,20})\/moderate$/)) && method === 'POST') return json(await lw.moderate(env, account, m[1], body));
    if ((m = path.match(/^\/api\/admin\/reports\/(\d{1,12})\/dismiss$/)) && method === 'POST') return json(await lw.dismissReport(env, account, Number(m[1])));
  }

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
    let wa = null; if (body.whatsapp) { const p = auth.normalisePhone(String(body.whatsapp)); if (!p) return fail(400, 'Enter a valid WhatsApp number.'); wa = p.replace(/^\+/, ''); }
    const existing = await env.DB.prepare('SELECT id FROM seller_profiles WHERE account_id=?').bind(account.id).first();
    if (method === 'POST') {
      if (existing) return fail(409, 'You already have a seller profile.');
      const base = slugify(name); let slug = base, n = 1;
      while (await env.DB.prepare('SELECT 1 FROM seller_profiles WHERE slug=?').bind(slug).first()) slug = `${base}-${++n}${n > 5 ? shortId(3) : ''}`;
      await env.DB.prepare(`INSERT INTO seller_profiles (slug,account_id,name,tagline,bio,city,area,market,source,created_at) VALUES (?,?,?,?,?,?,?,?, 'user', ?)`)
        .bind(slug, account.id, name, f.tagline, f.bio, f.city, f.area, f.market, nowSec()).run();
      if (wa) await env.DB.prepare('UPDATE seller_profiles SET whatsapp=? WHERE account_id=?').bind(wa, account.id).run();
    } else {
      if (!existing) return fail(404, 'Create a seller profile first.');
      await env.DB.prepare('UPDATE seller_profiles SET name=?, tagline=?, bio=?, city=?, area=?, market=?, whatsapp=COALESCE(?, whatsapp) WHERE account_id=?').bind(name, f.tagline, f.bio, f.city, f.area, f.market, wa, account.id).run();
    }
    return json({ ok: true, account: await loadMe(env, account) }, method === 'POST' ? 201 : 200);
  }
  return fail(404, 'Not found.');
}

export async function onRequest({ request, env, waitUntil }) {
  if (!env.DB) return fail(503, 'The database is not connected yet. See DEPLOY.md.');
  try { return await route(request, env, { waitUntil }); }
  catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.message);
    console.error(e); return fail(500, 'Something went wrong. Please try again.');
  }
}
