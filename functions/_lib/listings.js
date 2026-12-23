/* Listing queries + serialisation. Expiry is enforced HERE, in SQL, on every public read. */
import { nowSec, clean, HttpError } from './util.js';

export const TYPES = ['sale', 'rent', 'lease', 'hire', 'booking', 'exchange', 'free', 'wanted'];
export const TYPE_LABEL = { sale: 'For Sale', rent: 'For Rent', lease: 'For Lease', hire: 'For Hire', booking: 'Book', exchange: 'Swap', free: 'Free', wanted: 'Wanted' };
const EXPIRING_SOON_SECS = 72 * 3600;

/** SQL fragment: the only rows the public may see. `now` is bound by the caller. */
export const PUBLIC_WHERE = `l.status IN ('active','expiring_soon') AND l.expires_at IS NOT NULL AND l.expires_at > ? AND sp.status='active' AND l.moderation='approved'`;

export function effectiveStatus(row, now = nowSec()) {
  if (row.status === 'active' || row.status === 'expiring_soon') {
    if (row.moderation && row.moderation !== 'approved') return row.moderation; // held / rejected: never public
    if (!row.expires_at || row.expires_at <= now) return 'expired';
    return row.expires_at - now <= EXPIRING_SOON_SECS ? 'expiring_soon' : 'active';
  }
  return row.status;
}
const parse = (s, fb) => { try { return JSON.parse(s); } catch { return fb; } };
export const imgUrl = (i) => (i.storage === 'r2' ? `/api/media/${i.path}` : '/' + i.path.replace(/^\/+/, ''));

export const COLS = `l.id, l.public_id, l.title, l.description, l.listing_type, l.price_kobo, l.price_unit, l.compare_at_kobo, l.negotiable,
  l.location_city, l.location_area, l.details, l.variations, l.contact_prefs, l.status, l.moderation, l.moderation_note, l.published_at, l.expires_at, l.views, l.source,
  c.slug AS cat_slug, c.name AS cat_name, c.icon AS cat_icon, c.tone AS cat_tone, sc.slug AS sub_slug, sc.name AS sub_name,
  sp.slug AS seller_slug, sp.name AS seller_name, sp.logo_path AS seller_logo, sp.verification_status AS seller_verification,
  sp.market AS seller_market, sp.whatsapp AS seller_whatsapp,
  (SELECT i.storage||'|'||i.path FROM listing_images i WHERE i.listing_id=l.id ORDER BY i.sort_order, i.id LIMIT 1) AS cover`;
export const FROM = `FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id JOIN categories c ON c.id=l.category_id LEFT JOIN subcategories sc ON sc.id=l.subcategory_id`;

export function card(r, now) {
  const [st, path] = (r.cover || '').split('|');
  const status = effectiveStatus(r, now);
  return {
    id: r.public_id, title: r.title, type: r.listing_type, typeLabel: TYPE_LABEL[r.listing_type],
    price: r.price_kobo == null ? null : { kobo: r.price_kobo, unit: r.price_unit, compareAtKobo: r.compare_at_kobo },
    negotiable: !!r.negotiable, city: r.location_city, area: r.location_area,
    category: { slug: r.cat_slug, name: r.cat_name, icon: r.cat_icon, tone: r.cat_tone },
    image: path ? imgUrl({ storage: st, path }) : null,
    seller: { slug: r.seller_slug, name: r.seller_name, verification: r.seller_verification },
    status, views: r.views, publishedAt: r.published_at, expiresAt: r.expires_at,
  };
}

export async function search(env, p) {
  const now = nowSec(); const where = [PUBLIC_WHERE]; const args = [now];
  const words = clean(p.q, 80).toLowerCase().split(' ').filter(Boolean).slice(0, 6);
  for (const w of words) { where.push(`l.search_text LIKE ? ESCAPE '\\'`); args.push('%' + w.replace(/[\\%_]/g, '\\$&') + '%'); }
  if (p.category) { where.push('c.slug=?'); args.push(clean(p.category, 60)); }
  if (p.sub) { where.push('sc.slug=?'); args.push(clean(p.sub, 60)); }
  if (p.types && p.types.length) { const t = p.types.filter((x) => TYPES.includes(x)); if (t.length) { where.push(`l.listing_type IN (${t.map(() => '?').join(',')})`); args.push(...t); } }
  if (p.city) { where.push('l.location_city=? COLLATE NOCASE'); args.push(clean(p.city, 60)); }
  if (p.seller) { where.push('sp.slug=?'); args.push(clean(p.seller, 80)); }
  if (p.ids && p.ids.length) { where.push(`l.public_id IN (${p.ids.map(() => '?').join(',')})`); args.push(...p.ids); }
  if (p.exclude) { where.push('l.public_id<>?'); args.push(p.exclude); }
  if (Number.isFinite(p.minPrice)) { where.push('l.price_kobo>=?'); args.push(Math.round(p.minPrice * 100)); }
  if (Number.isFinite(p.maxPrice)) { where.push('l.price_kobo<=?'); args.push(Math.round(p.maxPrice * 100)); }
  const order = { popular: 'l.views DESC, (l.id * 2654435761 % 997), l.id DESC', price_asc: 'l.price_kobo IS NULL, l.price_kobo ASC, l.id DESC', price_desc: 'l.price_kobo IS NULL, l.price_kobo DESC, l.id DESC', newest: 'l.published_at DESC, l.id DESC' }[p.sort] || null;
  let orderBy = order || 'l.published_at DESC, l.id DESC'; const orderArgs = [];
  if (!order && words.length) { orderBy = `(l.title LIKE ? ESCAPE '\\') DESC, l.views DESC, l.id DESC`; orderArgs.push('%' + words[0].replace(/[\\%_]/g, '\\$&') + '%'); }
  const limit = Math.min(Math.max(parseInt(p.limit) || 12, 1), 48), page = Math.max(parseInt(p.page) || 1, 1);
  const sql = `SELECT ${COLS} ${FROM} WHERE ${where.join(' AND ')} ORDER BY ${orderBy} LIMIT ? OFFSET ?`;
  const countSql = `SELECT COUNT(*) AS n ${FROM} WHERE ${where.join(' AND ')}`;
  const [rows, total] = await Promise.all([
    env.DB.prepare(sql).bind(...args, ...orderArgs, limit + 1, (page - 1) * limit).all(),
    env.DB.prepare(countSql).bind(...args).first(),
  ]);
  const list = rows.results.slice(0, limit).map((r) => card(r, now));
  return { items: list, page, limit, total: total.n, hasMore: rows.results.length > limit };
}

/** Detail view. Public visitors only get active, unexpired listings; an expired one is returned
 *  as read-only history (no contact details, purchasable:false). Owners/admins can see their own non-public listings. */
export async function detail(env, publicId, account) {
  const now = nowSec();
  const r = await env.DB.prepare(`SELECT ${COLS}, sp.account_id AS seller_account, sp.bio AS seller_bio, sp.city AS seller_city ${FROM} WHERE l.public_id=?`).bind(publicId).first();
  if (!r) throw new HttpError(404, 'Listing not found.');
  const status = effectiveStatus(r, now);
  const isOwner = !!(account && (r.seller_account === account.id || account.role === 'admin'));
  const publicStatuses = ['active', 'expiring_soon', 'expired'];
  if (!publicStatuses.includes(status) && !isOwner) throw new HttpError(404, 'Listing not found.');
  const imgs = await env.DB.prepare('SELECT storage,path,alt,width,height FROM listing_images WHERE listing_id=? ORDER BY sort_order,id').bind(r.id).all();
  const live = status === 'active' || status === 'expiring_soon';
  const prefs = parse(r.contact_prefs, {});
  let whatsapp = null;
  if (live && prefs.whatsapp) {
    whatsapp = r.seller_whatsapp;
    if (!whatsapp && r.source === 'catalogue') whatsapp = (await env.DB.prepare(`SELECT value FROM settings WHERE key='catalogue_whatsapp'`).first())?.value || null;
  }
  const base = card(r, now);
  const [similar, more] = live ? await Promise.all([
    search(env, { category: r.cat_slug, exclude: r.public_id, limit: 8, sort: 'popular' }),
    search(env, { seller: r.seller_slug, exclude: r.public_id, limit: 8 }),
  ]) : [{ items: [] }, { items: [] }];
  return {
    ...base, description: r.description, details: parse(r.details, {}), variations: parse(r.variations, []),
    subcategory: r.sub_slug ? { slug: r.sub_slug, name: r.sub_name } : null,
    images: imgs.results.map((i) => ({ url: imgUrl(i), alt: i.alt || r.title, width: i.width, height: i.height })),
    seller: { ...base.seller, logo: r.seller_logo ? '/' + r.seller_logo : null, market: r.seller_market, bio: r.seller_bio, city: r.seller_city },
    purchasable: live, // server-side truth: expired/suspended listings can never be bought or booked
    contact: { whatsapp, chat: live && prefs.chat !== false },
    isOwner, canMessage: !!r.seller_account && !isOwner && ['active', 'expiring_soon'].includes(effectiveStatus(r)), moderation: isOwner ? { state: r.moderation, note: r.moderation_note } : undefined, similar: similar.items, moreFromSeller: more.items,
  };
}

export async function categoriesWithCounts(env) {
  const now = nowSec();
  const rows = await env.DB.prepare(
    `SELECT c.id, c.slug, c.name, c.icon, c.tone,
       (SELECT COUNT(*) FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id WHERE l.category_id=c.id AND ${PUBLIC_WHERE}) AS n
     FROM categories c WHERE c.active=1 ORDER BY c.sort_order`).bind(now).all();
  const subs = await env.DB.prepare('SELECT category_id, slug, name FROM subcategories WHERE active=1 ORDER BY sort_order').all();
  return rows.results.map((c) => ({ slug: c.slug, name: c.name, icon: c.icon, tone: c.tone, count: c.n, subcategories: subs.results.filter((s) => s.category_id === c.id).map((s) => ({ slug: s.slug, name: s.name })) }));
}

export async function homeFeed(env, city) {
  const types = (t, extra = {}) => search(env, { types: t, limit: 8, ...extra });
  const [trending, recent, services, rentals, ideas, events, wanted, nearby, typeCounts] = await Promise.all([
    search(env, { sort: 'popular', limit: 5 }), search(env, { sort: 'newest', limit: 8 }),
    search(env, { category: 'services-skills', limit: 8, sort: 'popular' }), types(['rent', 'lease']),
    search(env, { category: 'ideas-opportunities', limit: 8 }), search(env, { category: 'events-tickets', limit: 8 }),
    types(['wanted']), city ? search(env, { city, limit: 8 }) : Promise.resolve({ items: [], total: 0 }),
    env.DB.prepare(`SELECT l.listing_type AS t, COUNT(*) AS n FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id WHERE ${PUBLIC_WHERE} GROUP BY 1`).bind(nowSec()).all(),
  ]);
  const tc = Object.fromEntries(typeCounts.results.map((x) => [x.t, x.n]));
  return {
    trending: trending.items, recent: recent.items, services: services.items, rentals: rentals.items, ideas: ideas.items,
    events: events.items, wanted: wanted.items, nearby: nearby.items,
    counts: { total: Object.values(tc).reduce((a, b) => a + b, 0), byType: tc, services: services.total, rentals: rentals.total, ideas: ideas.total, events: events.total, wanted: wanted.total },
  };
}

export async function sellerPublic(env, slug) {
  const s = await env.DB.prepare(`SELECT id, slug, name, tagline, bio, logo_path, cover_path, city, area, market, whatsapp, verification_status, source, created_at FROM seller_profiles WHERE slug=? AND status='active'`).bind(slug).first();
  if (!s) throw new HttpError(404, 'Seller not found.');
  const listings = await search(env, { seller: slug, limit: 24 });
  return {
    slug: s.slug, name: s.name, tagline: s.tagline, bio: s.bio, logo: s.logo_path ? '/' + s.logo_path : null, cover: s.cover_path ? '/' + s.cover_path : null,
    city: s.city, area: s.area, market: s.market, verification: s.verification_status, memberSince: s.created_at, canMessage: !!s.account_id, followers: (await env.DB.prepare('SELECT COUNT(*) AS n FROM follows WHERE seller_id=?').bind(s.id).first()).n, listingCount: listings.total, listings: listings.items, hasMore: listings.hasMore,
  };
}
