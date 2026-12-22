/* Phase 2C: expiry sweep, notifications, renewals, dashboards. The sweep runs lazily from normal traffic (Pages has no cron) and is safe to run often. */
import { nowSec, clean, HttpError, rateLimit } from './util.js';
import { PUBLIC_WHERE, TYPES } from './listings.js';

const DAY = 86400, HOUR = 3600;
const need = (c, m, code = 400) => { if (!c) throw new HttpError(code, m); };
const parse = (s, f) => { try { return JSON.parse(s); } catch { return f; } };

export async function notify(env, accountId, { kind, title, body = '', link = '', key = null }) {
  if (!accountId) return;
  await env.DB.prepare('INSERT OR IGNORE INTO notifications (account_id, kind, title, body, link, dedupe_key, created_at) VALUES (?,?,?,?,?,?,?)').bind(accountId, kind, clean(title, 120), clean(body, 300), link, key, nowSec()).run();
}

/* ── the sweep ── */
export async function sweepIfDue(env, { everySeconds = 600 } = {}) {
  try {
    const now = nowSec();
    // atomic claim: only one request wins each interval, however many arrive at once
    const claim = await env.DB.prepare(`UPDATE settings SET value=? WHERE key='last_sweep' AND CAST(value AS INTEGER) <= ?`).bind(String(now), now - everySeconds).run();
    if (!claim.meta.changes) return false;
    await runSweep(env, now); return true;
  } catch (e) { console.error('sweep failed', e); return false; } // a failed sweep must never break the request that triggered it
}
export async function runSweep(env, now = nowSec()) {
  const live = `l.status IN ('active','expiring_soon') AND l.moderation='approved'`;
  const owned = `JOIN seller_profiles sp ON sp.id=l.seller_id WHERE sp.account_id IS NOT NULL AND`; // catalogue sellers have no account: nobody to notify
  const remind = (kind, title, prefix, from, to) => env.DB.prepare(`INSERT OR IGNORE INTO notifications (account_id, kind, title, body, link, dedupe_key, created_at)
    SELECT sp.account_id, ?, ?, l.title || ' will leave search when its time is up. Renew to keep it visible.', '#/my-listings', ? || l.public_id || ':' || l.expires_at, ?
    FROM listings l ${owned} ${live} AND l.expires_at > ? AND l.expires_at <= ?`).bind(kind, title, prefix, now, from, to);
  await env.DB.batch([
    env.DB.prepare(`UPDATE listings SET status='expiring_soon' WHERE status='active' AND expires_at > ? AND expires_at <= ?`).bind(now, now + 72 * HOUR),
    remind('expiry_soon', 'A listing ends in 3 days', 'exp72:', now, now + 72 * HOUR),
    remind('expiry_soon', 'A listing ends within 24 hours', 'exp24:', now, now + 24 * HOUR),
    env.DB.prepare(`INSERT OR IGNORE INTO notifications (account_id, kind, title, body, link, dedupe_key, created_at)
      SELECT sp.account_id, 'expired', 'A listing has expired', l.title || ' is no longer visible. Renew it to bring it back.', '#/my-listings', 'expired:' || l.public_id || ':' || l.expires_at, ?
      FROM listings l ${owned} l.status IN ('active','expiring_soon') AND l.expires_at <= ?`).bind(now, now),
    env.DB.prepare(`UPDATE listings SET status='expired' WHERE status IN ('active','expiring_soon') AND expires_at <= ?`).bind(now),
  ]);
  const day = await env.DB.prepare(`UPDATE settings SET value=? WHERE key='last_daily_sweep' AND CAST(value AS INTEGER) <= ?`).bind(String(now), now - DAY).run();
  if (day.meta.changes) await env.DB.batch([ // once a day: tidy up
    env.DB.prepare('DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < ?').bind(now - 60 * DAY),
    env.DB.prepare('DELETE FROM notifications WHERE created_at < ?').bind(now - 180 * DAY),
    env.DB.prepare('DELETE FROM auth_sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM oauth_states WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now - DAY),
    env.DB.prepare('DELETE FROM listing_views_daily WHERE day < ?').bind(new Date((now - 120 * DAY) * 1000).toISOString().slice(0, 10)),
  ]);
}

/* ── tell followers / saved-search owners about a listing that just went public ── */
function matches(p, L) {
  const text = L.search_text || '';
  if (p.q && !String(p.q).toLowerCase().split(/\s+/).filter(Boolean).every((t) => text.includes(t))) return false;
  if (p.category && p.category !== L.cat_slug) return false;
  if (p.type && !String(p.type).split(',').includes(L.listing_type)) return false;
  if (p.city && String(p.city).toLowerCase() !== String(L.location_city || '').toLowerCase()) return false;
  if (p.min != null || p.max != null) { if (L.price_kobo == null) return false; const n = L.price_kobo / 100; if (p.min != null && n < p.min) return false; if (p.max != null && n > p.max) return false; }
  return true;
}
export async function announce(env, publicId) {
  try {
    const now = nowSec();
    const L = await env.DB.prepare(`SELECT l.id, l.public_id, l.title, l.search_text, l.listing_type, l.price_kobo, l.location_city, c.slug AS cat_slug, sp.id AS sid, sp.name AS sname, sp.account_id AS owner
      FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id JOIN categories c ON c.id=l.category_id WHERE l.public_id=? AND ${PUBLIC_WHERE}`).bind(publicId, now).first();
    if (!L || !L.owner) return;
    await env.DB.prepare(`INSERT OR IGNORE INTO notifications (account_id, kind, title, body, link, dedupe_key, created_at)
      SELECT f.account_id, 'new_listing', ? , ?, ?, ?, ? FROM follows f WHERE f.seller_id=? AND f.account_id != ? LIMIT 500`).bind(`${clean(L.sname, 60)} posted something new`, clean(L.title, 120), `#/listing/${L.public_id}`, `new:${L.public_id}`, now, L.sid, L.owner).run();
    const searches = (await env.DB.prepare('SELECT public_id, account_id, name, params FROM saved_searches WHERE account_id != ? ORDER BY id DESC LIMIT 500').bind(L.owner).all()).results;
    const seen = new Set(); const stmts = [];
    for (const s of searches) { if (seen.has(s.account_id) || !matches(parse(s.params, {}), L)) continue; seen.add(s.account_id);
      stmts.push(env.DB.prepare('INSERT OR IGNORE INTO notifications (account_id, kind, title, body, link, dedupe_key, created_at) VALUES (?,?,?,?,?,?,?)').bind(s.account_id, 'search_match', `New match for “${clean(s.name, 60)}”`, clean(L.title, 120), `#/listing/${L.public_id}`, `ss:${s.public_id}:${L.public_id}`, now)); }
    if (stmts.length) await env.DB.batch(stmts);
  } catch (e) { console.error('announce failed', e); }
}

/* ── notification centre ── */
export async function listNotifications(env, account) {
  const rows = (await env.DB.prepare('SELECT id, kind, title, body, link, created_at, read_at FROM notifications WHERE account_id=? ORDER BY created_at DESC, id DESC LIMIT 60').bind(account.id).all()).results;
  const unread = (await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE account_id=? AND read_at IS NULL').bind(account.id).first()).n;
  return { unread, items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, createdAt: r.created_at, read: !!r.read_at })) };
}
export async function markRead(env, account, body) {
  const now = nowSec();
  if (body.all === true) await env.DB.prepare('UPDATE notifications SET read_at=? WHERE account_id=? AND read_at IS NULL').bind(now, account.id).run();
  else { const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100); if (ids.length) await env.DB.prepare(`UPDATE notifications SET read_at=? WHERE account_id=? AND read_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`).bind(now, account.id, ...ids).run(); }
  return { ok: true };
}

/* ── renewals ── */
export async function renewListing(env, account, publicId, body) {
  const cur = await env.DB.prepare(`SELECT l.id, l.title, l.status, l.moderation, l.expires_at, l.duration_days, sp.account_id AS owner, sp.status AS seller_status FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id WHERE l.public_id=?`).bind(publicId).first();
  need(cur && cur.owner === account.id, 'Listing not found.', 404);
  need(['active', 'expiring_soon', 'expired'].includes(cur.status), 'Only live or expired listings can be renewed.', 409);
  need(cur.moderation === 'approved', 'This listing is waiting for review, so it cannot be renewed yet.', 409);
  need(cur.seller_status === 'active', 'Your seller profile is suspended.', 403);
  need(await rateLimit(env, `renew:${account.id}`, 20, 3600), 'You are renewing too quickly. Please wait a little.', 429);
  const days = Number(body.durationDays ?? cur.duration_days ?? 30); need([7, 14, 30].includes(days), 'Choose a renewal of 7, 14 or 30 days.');
  const now = nowSec(); const winDays = parseInt((await env.DB.prepare(`SELECT value FROM settings WHERE key='renewal_window_days'`).first())?.value, 10) || 7;
  const expires = cur.expires_at || 0;
  need(expires <= now + winDays * DAY, `You can renew when ${winDays} days or fewer are left, or after it expires.`, 409);
  const pkg = await env.DB.prepare(`SELECT id, price_kobo FROM listing_packages WHERE kind='listing' AND duration_days=? AND active=1 ORDER BY sort_order LIMIT 1`).bind(days).first(); need(pkg, 'That duration is not available right now.');
  need(!(pkg.price_kobo > 0), 'This renewal needs payment, which opens in Phase 4.', 402);
  const base = Math.max(now, expires), next = base + days * DAY; // extends from the old end date while still live, from today once expired: never creates a duplicate listing
  await env.DB.batch([
    env.DB.prepare(`UPDATE listings SET status='active', expires_at=?, duration_days=?, package_id=?, updated_at=? WHERE id=?`).bind(next, days, pkg.id, now, cur.id),
    env.DB.prepare('INSERT INTO listing_renewals (listing_id, account_id, previous_expires, new_expires, days, package_id, amount_kobo, created_at) VALUES (?,?,?,?,?,?,0,?)').bind(cur.id, account.id, expires || null, next, days, pkg.id, now),
    env.DB.prepare(`INSERT OR IGNORE INTO notifications (account_id, kind, title, body, link, dedupe_key, created_at) VALUES (?, 'renewed', 'Listing renewed', ?, ?, ?, ?)`).bind(account.id, clean(cur.title, 120), `#/listing/${publicId}`, `renew:${publicId}:${next}`, now),
  ]);
  return { expiresAt: next };
}
export async function renewalHistory(env, account, publicId) {
  const l = await env.DB.prepare('SELECT l.id, sp.account_id AS owner FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id WHERE l.public_id=?').bind(publicId).first(); need(l && l.owner === account.id, 'Listing not found.', 404);
  return (await env.DB.prepare('SELECT previous_expires, new_expires, days, created_at FROM listing_renewals WHERE listing_id=? ORDER BY created_at DESC LIMIT 50').bind(l.id).all()).results.map((r) => ({ previousExpires: r.previous_expires, newExpires: r.new_expires, days: r.days, at: r.created_at }));
}

/* ── dashboards ── */
export async function dashboard(env, account) {
  const now = nowSec(); const one = (sql, ...a) => env.DB.prepare(sql).bind(...a).first();
  const [cart, favs, cols, fol, ss, unread, seller] = await Promise.all([
    one('SELECT COALESCE(SUM(quantity),0) AS n FROM cart_items WHERE account_id=?', account.id), one('SELECT COUNT(*) AS n FROM favourites WHERE account_id=?', account.id), one('SELECT COUNT(*) AS n FROM collections WHERE account_id=?', account.id),
    one('SELECT COUNT(*) AS n FROM follows WHERE account_id=?', account.id), one('SELECT COUNT(*) AS n FROM saved_searches WHERE account_id=?', account.id), one('SELECT COUNT(*) AS n FROM notifications WHERE account_id=? AND read_at IS NULL', account.id),
    one('SELECT id, name, slug FROM seller_profiles WHERE account_id=?', account.id)]);
  const out = { buying: { cart: cart.n, favourites: favs.n, collections: cols.n, following: fol.n, searches: ss.n, unread: unread.n }, selling: null };
  if (!seller) return out;
  const liveW = `status IN ('active','expiring_soon') AND expires_at > ? AND moderation='approved'`;
  const t = await one(`SELECT COUNT(*) AS total, COALESCE(SUM(status='draft'),0) AS drafts, COALESCE(SUM(${liveW}),0) AS live, COALESCE(SUM(${liveW} AND expires_at <= ?),0) AS expiring,
      COALESCE(SUM(status='expired' OR (status IN ('active','expiring_soon') AND expires_at <= ?)),0) AS expired, COALESCE(SUM(moderation='pending_review' AND status NOT IN ('draft','archived')),0) AS review, COALESCE(SUM(views),0) AS views
    FROM listings WHERE seller_id=? AND status != 'archived'`, now, now, now + 72 * HOUR, now, seller.id);
  const [fr, ci, fo, top, series] = await Promise.all([
    one('SELECT COUNT(*) AS n FROM favourites f JOIN listings l ON l.id=f.listing_id WHERE l.seller_id=?', seller.id),
    one('SELECT COALESCE(SUM(ci.quantity),0) AS n FROM cart_items ci JOIN listings l ON l.id=ci.listing_id WHERE l.seller_id=?', seller.id),
    one('SELECT COUNT(*) AS n FROM follows WHERE seller_id=?', seller.id),
    env.DB.prepare(`SELECT l.public_id, l.title, l.status, l.moderation, l.views, l.expires_at, (SELECT COUNT(*) FROM favourites f WHERE f.listing_id=l.id) AS favs, (SELECT COALESCE(SUM(quantity),0) FROM cart_items c WHERE c.listing_id=l.id) AS carts
      FROM listings l WHERE l.seller_id=? AND l.status NOT IN ('draft','archived') ORDER BY l.views DESC, l.updated_at DESC LIMIT 20`).bind(seller.id).all(),
    env.DB.prepare('SELECT d.day, SUM(d.views) AS v FROM listing_views_daily d JOIN listings l ON l.id=d.listing_id WHERE l.seller_id=? AND d.day >= ? GROUP BY d.day').bind(seller.id, new Date((now - 13 * DAY) * 1000).toISOString().slice(0, 10)).all()]);
  const byDay = new Map(series.results.map((r) => [r.day, r.v])); const days = [];
  for (let i = 13; i >= 0; i--) { const d = new Date((now - i * DAY) * 1000).toISOString().slice(0, 10); days.push({ day: d, views: byDay.get(d) || 0 }); }
  out.selling = { shop: { name: seller.name, slug: seller.slug }, totals: { listings: t.total, drafts: t.drafts, live: t.live, expiring: t.expiring, expired: t.expired, inReview: t.review, views: t.views, favouritesReceived: fr.n, inCarts: ci.n, followers: fo.n },
    perListing: top.results.map((r) => ({ id: r.public_id, title: r.title, status: r.moderation !== 'approved' ? r.moderation : (['active', 'expiring_soon'].includes(r.status) && r.expires_at <= now ? 'expired' : r.status), views: r.views, favourites: r.favs, inCarts: r.carts, expiresAt: r.expires_at })), viewsByDay: days };
  return out;
}
