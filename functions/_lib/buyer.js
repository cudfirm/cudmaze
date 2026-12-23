/* Buyer tools (Phase 2B): favourites, collections, cart, follows, saved searches. Every function is scoped to the signed-in account. */
import { nowSec, clean, shortId, HttpError, rateLimit } from './util.js';
import { COLS, FROM, card, effectiveStatus, imgUrl, PUBLIC_WHERE, TYPES } from './listings.js';
import { unreadMessages } from './messaging.js';

const MAX = { favourites: 500, collections: 20, perCollection: 200, cartLines: 50, follows: 500, searches: 20 };
const need = (c, m, code = 400) => { if (!c) throw new HttpError(code, m); };
const parse = (s, f) => { try { return JSON.parse(s); } catch { return f; } };
const ph = (n) => Array(n).fill('?').join(',');
const LIVE = ['active', 'expiring_soon'];

/** Cards for saved items. Expired listings stay visible (flagged) so people see what happened; held/archived/suspended ones are hidden. */
async function cardsFor(env, publicIds) {
  if (!publicIds.length) return new Map();
  const rows = (await env.DB.prepare(`SELECT ${COLS} ${FROM} WHERE l.public_id IN (${ph(publicIds.length)}) AND l.status IN ('active','expiring_soon','expired') AND l.moderation='approved' AND sp.status='active'`).bind(...publicIds).all()).results;
  const now = nowSec(); return new Map(rows.map((r) => [r.public_id, { row: r, card: card(r, now) }]));
}
async function liveListing(env, publicId) { // only genuinely public listings can be saved / added to carts
  const r = await env.DB.prepare(`SELECT l.id, l.public_id, sp.account_id AS owner FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id JOIN categories c ON c.id=l.category_id WHERE l.public_id=? AND ${PUBLIC_WHERE}`).bind(publicId, nowSec()).first();
  if (!r) throw new HttpError(404, 'That listing is no longer available.'); return r;
}
const idsOk = (a) => (Array.isArray(a) ? a : []).map(String).filter((s) => /^[a-z0-9-]{3,80}$/.test(s));

/* ── summary used to paint hearts / badges after sign-in ── */
export async function savedSummary(env, account) {
  const [f, fo, c, un] = await Promise.all([
    env.DB.prepare('SELECT l.public_id FROM favourites f JOIN listings l ON l.id=f.listing_id WHERE f.account_id=?').bind(account.id).all(),
    env.DB.prepare('SELECT sp.slug FROM follows f JOIN seller_profiles sp ON sp.id=f.seller_id WHERE f.account_id=?').bind(account.id).all(),
    env.DB.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM cart_items WHERE account_id=?').bind(account.id).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE account_id=? AND read_at IS NULL').bind(account.id).first(),
  ]);
  return { favourites: f.results.map((r) => r.public_id), follows: fo.results.map((r) => r.slug), cartCount: c.n, unread: un.n, unreadMessages: await unreadMessages(env, account) };
}

/* ── favourites ── */
export async function listFavourites(env, account) {
  const ids = (await env.DB.prepare('SELECT l.public_id FROM favourites f JOIN listings l ON l.id=f.listing_id WHERE f.account_id=? ORDER BY f.created_at DESC LIMIT ?').bind(account.id, MAX.favourites).all()).results.map((r) => r.public_id);
  const m = await cardsFor(env, ids); return ids.filter((i) => m.has(i)).map((i) => m.get(i).card);
}
async function countOf(env, sql, ...args) { return (await env.DB.prepare(sql).bind(...args).first()).n; }
export async function addFavourite(env, account, publicId) {
  const l = await liveListing(env, publicId);
  need((await countOf(env, 'SELECT COUNT(*) AS n FROM favourites WHERE account_id=?', account.id)) < MAX.favourites, `You can save up to ${MAX.favourites} favourites.`, 429);
  await env.DB.prepare('INSERT OR IGNORE INTO favourites (account_id, listing_id, created_at) VALUES (?,?,?)').bind(account.id, l.id, nowSec()).run(); return { saved: true };
}
export async function removeFavourite(env, account, publicId) {
  await env.DB.prepare('DELETE FROM favourites WHERE account_id=? AND listing_id=(SELECT id FROM listings WHERE public_id=?)').bind(account.id, publicId).run(); return { saved: false };
}
export async function mergeFavourites(env, account, ids) {
  ids = idsOk(ids).slice(0, 100); if (!ids.length) return { merged: 0 };
  const room = MAX.favourites - (await countOf(env, 'SELECT COUNT(*) AS n FROM favourites WHERE account_id=?', account.id)); if (room <= 0) return { merged: 0 };
  const rows = (await env.DB.prepare(`SELECT l.id FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id JOIN categories c ON c.id=l.category_id WHERE l.public_id IN (${ph(ids.length)}) AND ${PUBLIC_WHERE}`).bind(...ids, nowSec()).all()).results.slice(0, room);
  if (rows.length) await env.DB.batch(rows.map((r) => env.DB.prepare('INSERT OR IGNORE INTO favourites (account_id, listing_id, created_at) VALUES (?,?,?)').bind(account.id, r.id, nowSec())));
  return { merged: rows.length };
}

/* ── collections ── */
const colView = (c) => ({ id: c.public_id, name: c.name, description: c.description, isPublic: !!c.is_public, count: c.n ?? 0, cover: c.cover ? (([s, p]) => imgUrl({ storage: s, path: p }))(c.cover.split('|')) : null, updatedAt: c.updated_at });
export async function listCollections(env, account) {
  const rows = (await env.DB.prepare(`SELECT c.public_id, c.name, c.description, c.is_public, c.updated_at, (SELECT COUNT(*) FROM collection_items ci WHERE ci.collection_id=c.id) AS n,
      (SELECT i.storage||'|'||i.path FROM collection_items ci JOIN listing_images i ON i.listing_id=ci.listing_id WHERE ci.collection_id=c.id ORDER BY ci.added_at DESC, i.sort_order LIMIT 1) AS cover
    FROM collections c WHERE c.account_id=? ORDER BY c.updated_at DESC`).bind(account.id).all()).results;
  return rows.map(colView);
}
const colFields = (b) => { const name = clean(b.name, 60); need(name.length >= 2, 'Give your collection a name.'); return { name, description: clean(b.description, 200), isPublic: b.isPublic ? 1 : 0 }; };
async function ownedCollection(env, account, publicId) {
  const c = await env.DB.prepare('SELECT * FROM collections WHERE public_id=? AND account_id=?').bind(publicId, account.id).first(); need(c, 'Collection not found.', 404); return c; // 404 for other people's collections too
}
export async function createCollection(env, account, body) {
  const f = colFields(body); need((await countOf(env, 'SELECT COUNT(*) AS n FROM collections WHERE account_id=?', account.id)) < MAX.collections, `You can have up to ${MAX.collections} collections.`, 429);
  need(await rateLimit(env, `col:${account.id}`, 30, 3600), 'You are creating collections too quickly. Please wait a little.', 429);
  const pid = shortId(10), now = nowSec();
  await env.DB.prepare('INSERT INTO collections (public_id, account_id, name, description, is_public, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').bind(pid, account.id, f.name, f.description, f.isPublic, now, now).run();
  return { id: pid };
}
export async function updateCollection(env, account, publicId, body) {
  const c = await ownedCollection(env, account, publicId), f = colFields(body);
  await env.DB.prepare('UPDATE collections SET name=?, description=?, is_public=?, updated_at=? WHERE id=?').bind(f.name, f.description, f.isPublic, nowSec(), c.id).run(); return { ok: true };
}
export async function deleteCollection(env, account, publicId) { const c = await ownedCollection(env, account, publicId); await env.DB.prepare('DELETE FROM collections WHERE id=?').bind(c.id).run(); return { deleted: true }; }
export async function collectionAdd(env, account, publicId, listingPublicId) {
  const c = await ownedCollection(env, account, publicId), l = await liveListing(env, listingPublicId);
  need((await countOf(env, 'SELECT COUNT(*) AS n FROM collection_items WHERE collection_id=?', c.id)) < MAX.perCollection, `A collection can hold up to ${MAX.perCollection} listings.`, 429);
  await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO collection_items (collection_id, listing_id, added_at) VALUES (?,?,?)').bind(c.id, l.id, nowSec()), env.DB.prepare('UPDATE collections SET updated_at=? WHERE id=?').bind(nowSec(), c.id)]);
  return { added: true };
}
export async function collectionRemove(env, account, publicId, listingPublicId) {
  const c = await ownedCollection(env, account, publicId);
  await env.DB.prepare('DELETE FROM collection_items WHERE collection_id=? AND listing_id=(SELECT id FROM listings WHERE public_id=?)').bind(c.id, listingPublicId).run(); return { removed: true };
}
/** Which of my collections already contain this listing (for the "Save to collection" picker). */
export async function collectionsFor(env, account, listingPublicId) {
  const mine = await listCollections(env, account);
  const has = new Set((await env.DB.prepare('SELECT c.public_id FROM collection_items ci JOIN collections c ON c.id=ci.collection_id JOIN listings l ON l.id=ci.listing_id WHERE c.account_id=? AND l.public_id=?').bind(account.id, listingPublicId).all()).results.map((r) => r.public_id));
  return mine.map((c) => ({ ...c, has: has.has(c.id) }));
}
export async function getCollection(env, account, publicId) {
  const c = await env.DB.prepare('SELECT c.*, a.display_name AS owner_name FROM collections c JOIN accounts a ON a.id=c.account_id WHERE c.public_id=?').bind(publicId).first();
  const isOwner = !!(c && account && c.account_id === account.id);
  if (!c || (!c.is_public && !isOwner)) throw new HttpError(404, 'Collection not found.'); // private ones look exactly like missing ones
  const ids = (await env.DB.prepare('SELECT l.public_id FROM collection_items ci JOIN listings l ON l.id=ci.listing_id WHERE ci.collection_id=? ORDER BY ci.added_at DESC').bind(c.id).all()).results.map((r) => r.public_id);
  const m = await cardsFor(env, ids);
  return { id: c.public_id, name: c.name, description: c.description, isPublic: !!c.is_public, isOwner, owner: (c.owner_name || 'A CUDMAZE member').split(' ')[0], items: ids.filter((i) => m.has(i)).map((i) => m.get(i).card), updatedAt: c.updated_at };
}

/* ── cart ── */
function variationKey(listingRow, options) {
  const groups = parse(listingRow.variations, []); if (!Array.isArray(groups) || !groups.length) return '';
  const o = options && typeof options === 'object' ? options : {}; const parts = [];
  for (const g of groups) { const v = String(o[g.name] ?? ''); need((g.options || []).includes(v), `Choose a ${g.name}.`); parts.push(`${g.name}: ${v}`); }
  return parts.join('; ');
}
const qty = (v) => { const n = Number(v); need(Number.isInteger(n) && n >= 1 && n <= 99, 'Quantity must be between 1 and 99.'); return n; };
/** Server-side cart check: prices come from the database, expired or non-purchasable lines are flagged and excluded from totals. */
async function priceLines(env, lines) {
  const ids = [...new Set(lines.map((l) => l.listingId))]; const m = await cardsFor(env, ids); const now = nowSec(); const groups = new Map(); let total = 0, count = 0;
  const gone = (l) => ({ lineId: l.lineId, listingId: l.listingId, state: 'unavailable', quantity: l.quantity, variation: l.variation || '', title: 'This listing is no longer available', unitKobo: 0, lineKobo: 0 });
  for (const l of lines) {
    const hit = m.get(l.listingId); let line, seller;
    if (!hit) { seller = { slug: '_', name: 'Unavailable', whatsapp: null }; line = gone(l); }
    else {
      const { row, card: c } = hit; const status = effectiveStatus(row, now);
      const eligible = row.listing_type === 'sale' && row.price_unit === 'fixed' && row.price_kobo > 0;
      const state = status === 'expired' ? 'expired' : !LIVE.includes(status) ? 'unavailable' : !eligible ? 'not_for_cart' : 'ok';
      const prefs = parse(row.contact_prefs, {}); seller = { slug: row.seller_slug, name: row.seller_name, whatsapp: state === 'ok' && prefs.whatsapp !== false ? row.seller_whatsapp || null : null };
      line = { lineId: l.lineId, listingId: l.listingId, state, title: row.title, image: c.image, quantity: l.quantity, variation: l.variation || '', unitKobo: row.price_kobo || 0, lineKobo: state === 'ok' ? row.price_kobo * l.quantity : 0 };
    }
    if (!groups.has(seller.slug)) groups.set(seller.slug, { seller, lines: [], subtotalKobo: 0 }); const g = groups.get(seller.slug); g.lines.push(line); g.subtotalKobo += line.lineKobo;
    if (line.state === 'ok') { total += line.lineKobo; count += line.quantity; }
  }
  return { groups: [...groups.values()], totalKobo: total, itemCount: count, currency: 'NGN' };
}
async function checkAdd(env, account, listingId, options) {
  const l = await liveListing(env, listingId); need(!account || l.owner !== account.id, 'You cannot buy your own listing.');
  const row = await env.DB.prepare('SELECT listing_type, price_kobo, price_unit, variations FROM listings WHERE id=?').bind(l.id).first();
  need(row.listing_type === 'sale', 'Only items for sale can go in the cart. Contact the seller for rentals, services and swaps.');
  need(row.price_unit === 'fixed' && row.price_kobo > 0, 'This item has no fixed price. Please contact the seller.');
  return { l, key: variationKey(row, options) };
}
export async function getCart(env, account) {
  const rows = (await env.DB.prepare('SELECT ci.id, l.public_id, ci.quantity, ci.variation FROM cart_items ci JOIN listings l ON l.id=ci.listing_id WHERE ci.account_id=? ORDER BY ci.updated_at DESC').bind(account.id).all()).results;
  return priceLines(env, rows.map((r) => ({ lineId: r.id, listingId: r.public_id, quantity: r.quantity, variation: r.variation })));
}
export async function cartAdd(env, account, body) {
  const { l, key } = await checkAdd(env, account, String(body.listingId || ''), body.options), q = qty(body.quantity ?? 1);
  const existing = await env.DB.prepare('SELECT id FROM cart_items WHERE account_id=? AND listing_id=? AND variation=?').bind(account.id, l.id, key).first();
  if (!existing) need((await countOf(env, 'SELECT COUNT(*) AS n FROM cart_items WHERE account_id=?', account.id)) < MAX.cartLines, `Your cart can hold up to ${MAX.cartLines} different items.`, 429);
  const now = nowSec();
  await env.DB.prepare(`INSERT INTO cart_items (account_id, listing_id, quantity, variation, added_at, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(account_id, listing_id, variation) DO UPDATE SET quantity=MIN(99, quantity+excluded.quantity), updated_at=excluded.updated_at`).bind(account.id, l.id, q, key, now, now).run();
  return { count: (await env.DB.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM cart_items WHERE account_id=?').bind(account.id).first()).n };
}
export async function cartSet(env, account, lineId, body) {
  const own = await env.DB.prepare('SELECT id FROM cart_items WHERE id=? AND account_id=?').bind(lineId, account.id).first(); need(own, 'Cart item not found.', 404);
  if (Number(body.quantity) === 0) await env.DB.prepare('DELETE FROM cart_items WHERE id=?').bind(lineId).run();
  else await env.DB.prepare('UPDATE cart_items SET quantity=?, updated_at=? WHERE id=?').bind(qty(body.quantity), nowSec(), lineId).run();
  return { ok: true };
}
export async function cartRemove(env, account, lineId) { await env.DB.prepare('DELETE FROM cart_items WHERE id=? AND account_id=?').bind(lineId, account.id).run(); return { ok: true }; }
/** Guest cart (kept in the browser) -> account cart after sign-in. Bad lines are skipped, never fatal. */
export async function cartMerge(env, account, items) {
  let merged = 0; for (const it of (Array.isArray(items) ? items : []).slice(0, MAX.cartLines)) { try { await cartAdd(env, account, { listingId: it.listingId, quantity: it.quantity, options: it.options }); merged++; } catch { /* skip unavailable lines */ } } return { merged };
}
/** Guest cart pricing: nothing is stored, the browser sends its lines and gets server prices back. */
export async function cartQuote(env, items) {
  const lines = []; for (const it of (Array.isArray(items) ? items : []).slice(0, MAX.cartLines)) {
    const listingId = String(it.listingId || ''); if (!/^[a-z0-9-]{3,80}$/.test(listingId)) continue;
    let q = 1; try { q = qty(it.quantity ?? 1); } catch { continue; }
    const row = await env.DB.prepare('SELECT variations FROM listings WHERE public_id=?').bind(listingId).first(); let key = ''; try { key = row ? variationKey(row, it.options) : ''; } catch { key = ''; }
    lines.push({ lineId: String(it.ref ?? '').slice(0, 20) || null, listingId, quantity: q, variation: key });
  } return priceLines(env, lines);
}

/* ── follows ── */
export async function follow(env, account, slug) {
  const s = await env.DB.prepare(`SELECT id, account_id FROM seller_profiles WHERE slug=? AND status='active'`).bind(slug).first(); need(s, 'Seller not found.', 404); need(s.account_id !== account.id, 'You cannot follow yourself.');
  need((await countOf(env, 'SELECT COUNT(*) AS n FROM follows WHERE account_id=?', account.id)) < MAX.follows, `You can follow up to ${MAX.follows} sellers.`, 429);
  await env.DB.prepare('INSERT OR IGNORE INTO follows (account_id, seller_id, created_at) VALUES (?,?,?)').bind(account.id, s.id, nowSec()).run(); return { following: true };
}
export async function unfollow(env, account, slug) { await env.DB.prepare('DELETE FROM follows WHERE account_id=? AND seller_id=(SELECT id FROM seller_profiles WHERE slug=?)').bind(account.id, slug).run(); return { following: false }; }
export async function listFollows(env, account) {
  const rows = (await env.DB.prepare(`SELECT sp.slug, sp.name, sp.tagline, sp.logo_path, sp.city, sp.verification_status,
      (SELECT COUNT(*) FROM listings l WHERE l.seller_id=sp.id AND l.status IN ('active','expiring_soon') AND l.moderation='approved' AND l.expires_at>?) AS live
    FROM follows f JOIN seller_profiles sp ON sp.id=f.seller_id WHERE f.account_id=? AND sp.status='active' ORDER BY f.created_at DESC`).bind(nowSec(), account.id).all()).results;
  return rows.map((r) => ({ slug: r.slug, name: r.name, tagline: r.tagline, logo: r.logo_path ? '/' + r.logo_path : null, city: r.city, verification: r.verification_status, liveListings: r.live }));
}

/* ── saved searches ── */
const SORTS = ['newest', 'popular', 'price_asc', 'price_desc'];
async function cleanParams(env, b) {
  const p = {}; const q = clean(b.q, 80); if (q) p.q = q;
  if (b.category) { need(await env.DB.prepare('SELECT 1 FROM categories WHERE slug=?').bind(clean(b.category, 60)).first(), 'Unknown category.'); p.category = clean(b.category, 60); }
  if (b.sub) p.sub = clean(b.sub, 60);
  const types = String(b.type || '').split(',').filter((t) => TYPES.includes(t)); if (types.length) p.type = types.join(',');
  const city = clean(b.city, 60); if (city) p.city = city;
  for (const k of ['min', 'max']) if (b[k] !== undefined && b[k] !== '' && b[k] !== null) { const n = Number(b[k]); need(Number.isFinite(n) && n >= 0, 'Price filters must be valid amounts.'); p[k] = n; }
  if (b.sort && SORTS.includes(b.sort)) p.sort = b.sort;
  need(Object.keys(p).filter((k) => k !== 'sort').length > 0, 'Search for something first, then save it.'); return p;
}
export async function listSearches(env, account) {
  return (await env.DB.prepare('SELECT public_id, name, params, created_at FROM saved_searches WHERE account_id=? ORDER BY created_at DESC').bind(account.id).all()).results.map((r) => ({ id: r.public_id, name: r.name, params: parse(r.params, {}), createdAt: r.created_at }));
}
export async function createSearch(env, account, body) {
  const p = await cleanParams(env, body); const key = JSON.stringify(Object.fromEntries(Object.entries(p).sort()));
  need(await rateLimit(env, `ss:${account.id}`, 30, 3600), 'You are saving searches too quickly. Please wait a little.', 429);
  const dup = await env.DB.prepare('SELECT public_id FROM saved_searches WHERE account_id=? AND params=?').bind(account.id, key).first(); if (dup) return { id: dup.public_id, duplicate: true };
  need((await countOf(env, 'SELECT COUNT(*) AS n FROM saved_searches WHERE account_id=?', account.id)) < MAX.searches, `You can save up to ${MAX.searches} searches.`, 429);
  const name = clean(body.name, 60) || [p.q, p.category && p.category.replace(/-/g, ' '), p.city].filter(Boolean).join(' · ') || 'My search'; const pid = shortId(10);
  await env.DB.prepare('INSERT INTO saved_searches (public_id, account_id, name, params, created_at) VALUES (?,?,?,?,?)').bind(pid, account.id, name, key, nowSec()).run(); return { id: pid };
}
export async function deleteSearch(env, account, publicId) { await env.DB.prepare('DELETE FROM saved_searches WHERE public_id=? AND account_id=?').bind(publicId, account.id).run(); return { deleted: true }; }
