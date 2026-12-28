/* Listing creation / editing / moderation (Phase 2A). Everything here runs server-side; the client is never trusted. */
import { nowSec, clean, shortId, HttpError, rateLimit } from './util.js';
import { TYPES } from './listings.js';
import { notify, announce } from './lifecycle.js';

const DAY = 86400;
const PRICE_UNITS = { sale: ['fixed', 'from'], rent: ['day', 'week', 'month'], lease: ['month', 'week', 'day'], hire: ['fixed', 'hour', 'day', 'from'], booking: ['fixed', 'hour', 'day', 'from'], exchange: ['fixed'], free: ['fixed'], wanted: ['fixed', 'from'] };
const PRICED = new Set(['sale', 'rent', 'lease', 'hire', 'booking']);
const SENSITIVE_CATEGORIES = new Set(['ideas-opportunities', 'brands-businesses']); // extra safeguard: held for review before going public
// Deliberately small starter list: a hit sends the listing to human review (never auto-rejects). Admin-editable list arrives with the admin dashboard.
const HOLD_PATTERNS = [/\b(fake|counterfeit|replica)\s+(id|passport|certificate|currency|naira|dollar)/i, /\b(cocaine|heroin|tramadol|codeine|firearm|ak-?47|pistol)\b/i, /\bhacked?\s+(account|facebook|instagram|bvn)/i, /\bbvn\s+(for\s+sale|loan)/i];

const kobo = (v) => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 100_000_000_000) return null; return Math.round(n * 100); };
const int = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const oneOf = (v, list) => (list.includes(v) ? v : null);
const httpsUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' ? x.href.slice(0, 300) : null; } catch { return null; } };
const need = (cond, msg) => { if (!cond) throw new HttpError(400, msg); };

/** Normalise + validate the type-specific `details` block. Unknown keys are dropped. */
function cleanDetails(type, catSlug, d = {}, publish) {
  const out = {};
  if (type === 'rent' || type === 'lease') {
    if (d.depositNaira != null && d.depositNaira !== '') { const v = kobo(d.depositNaira); need(v != null, 'Deposit must be a valid amount.'); out.depositKobo = v; }
    const unit = oneOf(d.durationUnit, ['day', 'week', 'month']) || (type === 'lease' ? 'month' : 'day'); out.durationUnit = unit;
    if (d.minDuration) { out.minDuration = int(d.minDuration, 1, 3650); need(out.minDuration, 'Minimum duration must be a whole number.'); }
    if (d.maxDuration) { out.maxDuration = int(d.maxDuration, 1, 3650); need(out.maxDuration, 'Maximum duration must be a whole number.'); }
    if (out.minDuration && out.maxDuration) need(out.maxDuration >= out.minDuration, 'Maximum duration cannot be shorter than the minimum.');
    out.fulfilment = oneOf(d.fulfilment, ['pickup', 'delivery', 'both']) || 'pickup';
    out.returnConditions = clean(d.returnConditions, 500); out.availability = clean(d.availability, 300);
    if (publish) need(out.returnConditions.length >= 5, 'Please describe the return conditions.');
  }
  if (type === 'hire' || type === 'booking') {
    out.mode = oneOf(d.mode, ['remote', 'physical', 'both']) || 'physical'; out.availability = clean(d.availability, 300);
    out.portfolio = (Array.isArray(d.portfolio) ? d.portfolio : []).slice(0, 5).map(httpsUrl).filter(Boolean);
  }
  if (type === 'exchange') {
    out.offering = clean(d.offering, 400); out.wanting = clean(d.wanting, 400);
    if (publish) need(out.offering.length >= 3 && out.wanting.length >= 3, 'Say what you are offering and what you want in return.');
  }
  if (type === 'wanted') {
    if (d.budgetNaira != null && d.budgetNaira !== '') { const v = kobo(d.budgetNaira); need(v != null, 'Budget must be a valid amount.'); out.budgetKobo = v; }
    if (d.neededBy) { need(/^\d{4}-\d{2}-\d{2}$/.test(d.neededBy), 'Needed-by date is invalid.'); out.neededBy = d.neededBy; }
  }
  if (catSlug === 'events-tickets') {
    out.venue = clean(d.venue, 150); out.bookingDetails = clean(d.bookingDetails, 600);
    if (d.eventDate) { need(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(d.eventDate), 'Event date is invalid.'); out.eventDate = d.eventDate; }
    out.ticketTypes = (Array.isArray(d.ticketTypes) ? d.ticketTypes : []).slice(0, 5).map((t) => ({ name: clean(t?.name, 60), priceKobo: kobo(t?.priceNaira) ?? 0, quantity: int(t?.quantity, 1, 1_000_000) || 0 })).filter((t) => t.name);
    need(new Set(out.ticketTypes.map((t) => t.name.toLowerCase())).size === out.ticketTypes.length, 'Each ticket type needs a different name.');
    if (publish) {
      need(out.eventDate && out.venue, 'Events need a date and a venue.');
      need(new Date(out.eventDate).getTime() > Date.now() - DAY * 1000, 'The event date cannot be in the past.');
      need(out.ticketTypes.length && out.ticketTypes.every((t) => t.quantity > 0), 'Add at least one ticket type with a quantity.');
    }
  }
  if (catSlug === 'ideas-opportunities' || catSlug === 'brands-businesses') {
    out.intent = oneOf(d.intent, ['sale', 'licensing', 'partnership', 'investment', 'collaboration']) || 'sale';
    out.ownershipDeclared = d.ownershipDeclared === true;
    out.confidentiality = oneOf(d.confidentiality, ['public', 'on_request', 'nda']) || 'on_request';
    out.publicSummaryOnly = true; // the public page shows only what the seller typed in the description; sensitive material is shared via chat later
    if (publish) need(out.ownershipDeclared, 'You must confirm that you own, or are authorised to offer, this idea or business.');
  }
  if (catSlug === 'ideas-opportunities' && type === 'wanted') { // Make It Happen: a project looking for people
    out.needs = (Array.isArray(d.needs) ? d.needs : []).filter((x) => ['partners', 'investors', 'sponsors', 'volunteers', 'contributors'].includes(x)).slice(0, 5);
    out.roles = (Array.isArray(d.roles) ? d.roles : String(d.roles || '').split('\n')).map((x) => clean(x, 80)).filter(Boolean).slice(0, 8);
    out.stage = oneOf(d.stage, ['idea', 'prototype', 'launched']) || 'idea';
    if (publish) need(out.needs.length || out.roles.length, 'Say who you are looking for: tick at least one need or list a role.');
  }
  return out;
}

/** Validate a draft/publish payload. Returns normalised columns. `publish` demands the complete set. */
export async function validateListing(env, body, { publish, existing }) {
  const type = existing && existing.status !== 'draft' ? existing.listing_type : body.type;
  need(TYPES.includes(type), 'Choose what kind of listing this is.');
  const title = clean(body.title, 100); need(title.length >= (publish ? 5 : 3), publish ? 'Give your listing a clear title (at least 5 characters).' : 'Give your draft a title.');
  const catSlug = existing && existing.status !== 'draft' ? existing.cat_slug : clean(body.category, 60);
  const cat = await env.DB.prepare('SELECT id, slug FROM categories WHERE slug=? AND active=1').bind(catSlug).first(); need(cat, 'Choose a category.');
  let subId = null;
  if (body.subcategory) { const s = await env.DB.prepare('SELECT id FROM subcategories WHERE slug=? AND category_id=? AND active=1').bind(clean(body.subcategory, 60), cat.id).first(); need(s, 'That subcategory does not belong to the chosen category.'); subId = s.id; }
  const description = String(body.description ?? '').replace(/\r/g, '').trim().slice(0, 4000);
  if (publish) need(description.length >= 20, 'Add a description of at least 20 characters so buyers know what to expect.');

  let priceKobo = null; const unit = oneOf(body.priceUnit, PRICE_UNITS[type]) || PRICE_UNITS[type][0];
  if (type === 'free') priceKobo = 0;
  else if (body.priceNaira != null && body.priceNaira !== '') { priceKobo = kobo(body.priceNaira); need(priceKobo != null, 'Price must be a valid amount.'); }
  if (publish && PRICED.has(type)) need(priceKobo != null && priceKobo > 0, 'Enter a price greater than zero.');
  const city = clean(body.city, 60), area = clean(body.area, 60);
  if (publish) need(city.length >= 2, 'Tell buyers which city you are in.');
  const details = cleanDetails(type, cat.slug, body.details, publish);
  const prefs = { whatsapp: body.contact?.whatsapp !== false, chat: body.contact?.chat !== false }; // chat is stored now; messaging arrives in Phase 3
  const tags = (Array.isArray(body.tags) ? body.tags : String(body.tags || '').split(',')).map((t) => clean(t, 24).toLowerCase()).filter(Boolean).slice(0, 8).join(',');
  const images = [...new Set(Array.isArray(body.images) ? body.images.map(String) : [])];
  const maxImg = parseInt((await env.DB.prepare(`SELECT value FROM settings WHERE key='max_images_per_listing'`).first())?.value, 10) || 8;
  need(images.length <= maxImg, `You can add up to ${maxImg} photos.`);
  if (publish && type !== 'wanted' && type !== 'exchange') need(images.length >= 1, 'Add at least one photo.');
  const days = body.durationDays == null ? null : int(body.durationDays, 7, 30); if (body.durationDays != null) need([7, 14, 30].includes(days), 'Choose a listing duration of 7, 14 or 30 days.');
  const hold = HOLD_PATTERNS.some((r) => r.test(title + ' ' + description));
  return { type, title, cat, subId, description, priceKobo, unit, negotiable: body.negotiable ? 1 : 0, city, area, details, prefs, tags, images, days, sensitive: SENSITIVE_CATEGORIES.has(cat.slug), hold,
    search: [title, description, cat.slug, tags, city, area].join(' ').toLowerCase().slice(0, 2000) };
}

async function attachImages(env, account, listingId, keys, title) {
  const owned = keys.length ? (await env.DB.prepare(`SELECT key, listing_id FROM uploads WHERE account_id=? AND key IN (${keys.map(() => '?').join(',')})`).bind(account.id, ...keys).all()).results : [];
  const map = new Map(owned.map((o) => [o.key, o.listing_id]));
  for (const k of keys) { if (!map.has(k) || (map.get(k) && map.get(k) !== listingId)) throw new HttpError(400, 'One of the photos is not available. Please upload it again.'); }
  const stmts = [env.DB.prepare('DELETE FROM listing_images WHERE listing_id=? AND storage=\'r2\'').bind(listingId)];
  keys.forEach((k, i) => stmts.push(env.DB.prepare(`INSERT INTO listing_images (listing_id, storage, path, alt, sort_order) VALUES (?, 'r2', ?, ?, ?)`).bind(listingId, k, title, i)));
  stmts.push(env.DB.prepare('UPDATE uploads SET listing_id=NULL WHERE listing_id=? AND account_id=?').bind(listingId, account.id));
  if (keys.length) stmts.push(env.DB.prepare(`UPDATE uploads SET listing_id=? WHERE account_id=? AND key IN (${keys.map(() => '?').join(',')})`).bind(listingId, account.id, ...keys));
  await env.DB.batch(stmts);
}

async function sellerOf(env, account) {
  const s = await env.DB.prepare('SELECT id, status FROM seller_profiles WHERE account_id=?').bind(account.id).first();
  if (!s) throw new HttpError(409, 'Create your seller profile before listing.');
  if (s.status !== 'active') throw new HttpError(403, 'Your seller profile is suspended.');
  return s;
}

async function loadOwned(env, account, publicId) {
  const r = await env.DB.prepare(`SELECT l.*, c.slug AS cat_slug, sp.account_id AS owner FROM listings l JOIN categories c ON c.id=l.category_id JOIN seller_profiles sp ON sp.id=l.seller_id WHERE l.public_id=?`).bind(publicId).first();
  if (!r || r.owner !== account.id) throw new HttpError(404, 'Listing not found.'); // 404, not 403: never reveal other people's listings
  return r;
}

/** Decide the public state when publishing. Money is Phase 4: any package with a price waits in pending_payment. */
async function publishState(env, v, now) {
  const days = v.days || parseInt((await env.DB.prepare(`SELECT value FROM settings WHERE key='default_listing_days'`).first())?.value, 10) || 30;
  const pkg = await env.DB.prepare(`SELECT id, price_kobo FROM listing_packages WHERE kind='listing' AND duration_days=? AND active=1 ORDER BY sort_order LIMIT 1`).bind(days).first();
  if (!pkg) throw new HttpError(400, 'That duration is not available right now.');
  const moderation = v.sensitive || v.hold ? 'pending_review' : 'approved';
  if (pkg.price_kobo > 0) return { status: 'pending_payment', days, pkgId: pkg.id, moderation, published: null, expires: null };
  return { status: 'active', days, pkgId: pkg.id, moderation, published: now, expires: now + days * DAY };
}

export async function createListing(env, account, body) {
  const seller = await sellerOf(env, account);
  const publish = body.action === 'publish';
  const max = parseInt((await env.DB.prepare(`SELECT value FROM settings WHERE key='max_listings_per_account'`).first())?.value, 10) || 50;
  const n = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM listings WHERE seller_id=? AND status NOT IN ('archived')`).bind(seller.id).first()).n;
  if (n >= max) throw new HttpError(429, `You have reached the limit of ${max} listings. Archive some to add more.`);
  if (!(await rateLimit(env, `lst:c:${account.id}`, 30, 3600))) throw new HttpError(429, 'You are creating listings too quickly. Please wait a little.');
  const v = await validateListing(env, body, { publish });
  const now = nowSec(); const pid = shortId(10);
  const st = publish ? await publishState(env, v, now) : { status: 'draft', days: v.days, pkgId: null, moderation: 'approved', published: null, expires: null };
  await env.DB.prepare(`INSERT INTO listings (public_id, seller_id, category_id, subcategory_id, listing_type, title, description, price_kobo, price_unit, negotiable, location_city, location_area, details, contact_prefs, tags, status, duration_days, package_id, published_at, expires_at, moderation, source, search_text, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'user', ?,?,?)`)
    .bind(pid, seller.id, v.cat.id, v.subId, v.type, v.title, v.description, v.priceKobo, v.unit, v.negotiable, v.city, v.area, JSON.stringify(v.details), JSON.stringify(v.prefs), v.tags, st.status, st.days, st.pkgId, st.published, st.expires, st.moderation, v.search, now, now).run();
  const row = await env.DB.prepare('SELECT id FROM listings WHERE public_id=?').bind(pid).first();
  try { await attachImages(env, account, row.id, v.images, v.title); } catch (e) { await env.DB.prepare('DELETE FROM listings WHERE id=?').bind(row.id).run(); throw e; }
  if (publish && st.moderation === 'pending_review') await env.DB.prepare(`INSERT INTO moderation_actions (listing_id, actor_id, action, note, created_at) VALUES (?,?, 'submit_review', ?, ?)`).bind(row.id, account.id, v.hold ? 'content filter' : 'sensitive category', now).run();
  if (st.status === 'active' && st.moderation === 'approved') await announce(env, pid);
  return { id: pid, status: st.status, moderation: st.moderation, expiresAt: st.expires };
}

export async function updateListing(env, account, publicId, body) {
  const cur = await loadOwned(env, account, publicId);
  if (['archived', 'suspended'].includes(cur.status)) throw new HttpError(409, cur.status === 'archived' ? 'Archived listings cannot be edited.' : 'This listing is suspended. Contact support.');
  const wasDraft = cur.status === 'draft'; const publish = body.action === 'publish' || !wasDraft;
  const v = await validateListing(env, body, { publish, existing: cur });
  const now = nowSec(); let st = { status: cur.status, days: cur.duration_days, pkgId: cur.package_id, moderation: cur.moderation, published: cur.published_at, expires: cur.expires_at };
  if (wasDraft && body.action === 'publish') st = await publishState(env, v, now);
  else if (!wasDraft) { // live edit: duration and dates untouched; sensitive/held content goes (back) to review, an approved listing stays approved otherwise
    if (v.sensitive || v.hold || cur.moderation === 'rejected') st.moderation = 'pending_review';
  }
  await env.DB.prepare(`UPDATE listings SET category_id=?, subcategory_id=?, listing_type=?, title=?, description=?, price_kobo=?, price_unit=?, negotiable=?, location_city=?, location_area=?, details=?, contact_prefs=?, tags=?,
    status=?, duration_days=?, package_id=?, published_at=?, expires_at=?, moderation=?, search_text=?, updated_at=? WHERE id=?`)
    .bind(v.cat.id, v.subId, v.type, v.title, v.description, v.priceKobo, v.unit, v.negotiable, v.city, v.area, JSON.stringify(v.details), JSON.stringify(v.prefs), v.tags, st.status, st.days, st.pkgId, st.published, st.expires, st.moderation, v.search, now, cur.id).run();
  await attachImages(env, account, cur.id, v.images, v.title);
  if (st.moderation === 'pending_review' && cur.moderation !== 'pending_review') await env.DB.prepare(`INSERT INTO moderation_actions (listing_id, actor_id, action, note, created_at) VALUES (?,?, 'submit_review', ?, ?)`).bind(cur.id, account.id, v.hold ? 'content filter' : 'sensitive category', now).run();
  if (wasDraft && body.action === 'publish' && st.status === 'active' && st.moderation === 'approved') await announce(env, publicId);
  return { id: publicId, status: st.status, moderation: st.moderation, expiresAt: st.expires };
}

export async function removeListing(env, account, publicId) {
  const cur = await loadOwned(env, account, publicId);
  if (cur.status === 'draft') { // drafts were never public: remove outright, and free their R2 objects
    const ups = (await env.DB.prepare('SELECT key FROM uploads WHERE listing_id=? AND account_id=?').bind(cur.id, account.id).all()).results;
    if (env.MEDIA) await Promise.all(ups.map((u) => env.MEDIA.delete(u.key).catch(() => {})));
    await env.DB.batch([env.DB.prepare('DELETE FROM uploads WHERE listing_id=?').bind(cur.id), env.DB.prepare('DELETE FROM listings WHERE id=?').bind(cur.id)]);
    return { deleted: true };
  }
  await env.DB.prepare(`UPDATE listings SET status='archived', updated_at=? WHERE id=?`).bind(nowSec(), cur.id).run(); // history retained
  return { archived: true };
}

export async function myListings(env, account) {
  const rows = await env.DB.prepare(`SELECT l.public_id, l.title, l.listing_type, l.status, l.moderation, l.moderation_note, l.price_kobo, l.price_unit, l.expires_at, l.published_at, l.views, l.updated_at, c.name AS cat_name, c.slug AS cat_slug,
      (SELECT i.path FROM listing_images i WHERE i.listing_id=l.id ORDER BY i.sort_order, i.id LIMIT 1) AS cover, (SELECT i.storage FROM listing_images i WHERE i.listing_id=l.id ORDER BY i.sort_order, i.id LIMIT 1) AS cover_storage
    FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id JOIN categories c ON c.id=l.category_id WHERE sp.account_id=? ORDER BY l.updated_at DESC LIMIT 200`).bind(account.id).all();
  return rows.results;
}

export async function myListing(env, account, publicId) {
  const r = await loadOwned(env, account, publicId);
  const sub = r.subcategory_id ? await env.DB.prepare('SELECT slug FROM subcategories WHERE id=?').bind(r.subcategory_id).first() : null;
  const imgs = (await env.DB.prepare(`SELECT path FROM listing_images WHERE listing_id=? AND storage='r2' ORDER BY sort_order,id`).bind(r.id).all()).results;
  const p = (s, f) => { try { return JSON.parse(s); } catch { return f; } };
  return { id: r.public_id, type: r.listing_type, title: r.title, description: r.description, category: r.cat_slug, subcategory: sub?.slug || '', priceNaira: r.price_kobo == null ? '' : r.price_kobo / 100, priceUnit: r.price_unit,
    negotiable: !!r.negotiable, city: r.location_city, area: r.location_area, details: p(r.details, {}), contact: p(r.contact_prefs, {}), tags: r.tags, status: r.status, moderation: r.moderation, moderationNote: r.moderation_note, durationDays: r.duration_days,
    expiresAt: r.expires_at, images: imgs.map((i) => i.path) };
}

/* ── uploads (R2) ── */
const SIGS = [['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, 'jpg'], ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, 'png'],
  ['image/webp', (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50, 'webp']];
export const MAX_UPLOAD = 5 * 1024 * 1024;
export async function saveUpload(env, account, request) {
  await sellerOf(env, account);
  if (!env.MEDIA) throw new HttpError(503, 'Photo uploads are not set up yet. Please try again later.');
  if (!(await rateLimit(env, `up:${account.id}`, 40, 3600))) throw new HttpError(429, 'Too many uploads. Please wait a little.');
  const unattached = (await env.DB.prepare('SELECT COUNT(*) AS n FROM uploads WHERE account_id=? AND listing_id IS NULL').bind(account.id).first()).n;
  if (unattached >= 40) throw new HttpError(429, 'Too many unused photos. Publish or delete a draft first.');
  const declared = Number(request.headers.get('Content-Length') || 0); if (declared > MAX_UPLOAD) throw new HttpError(413, 'Photo is too large (max 5 MB).');
  const buf = new Uint8Array(await request.arrayBuffer()); if (!buf.length) throw new HttpError(400, 'Empty upload.'); if (buf.length > MAX_UPLOAD) throw new HttpError(413, 'Photo is too large (max 5 MB).');
  const sig = SIGS.find(([, test]) => test(buf)); if (!sig) throw new HttpError(415, 'Only JPEG, PNG or WebP photos are allowed.'); // type comes from the bytes, never from the client header
  const key = `listings/${account.id}/${shortId(16)}.${sig[2]}`;
  await env.MEDIA.put(key, buf, { httpMetadata: { contentType: sig[0] } });
  await env.DB.prepare('INSERT INTO uploads (account_id, key, content_type, bytes, listing_id, created_at) VALUES (?,?,?,?,NULL,?)').bind(account.id, key, sig[0], buf.length, nowSec()).run();
  return { key, url: `/api/media/${key}` };
}

/* ── reports & moderation ── */
const REASONS = ['prohibited', 'scam', 'misleading', 'counterfeit', 'duplicate', 'offensive', 'other'];
export async function reportListing(env, account, publicId, body) {
  if (!(await rateLimit(env, `rep:${account.id}`, 10, 86400))) throw new HttpError(429, 'You have reached today\'s report limit.');
  const reason = oneOf(body.reason, REASONS); need(reason, 'Choose a reason for your report.');
  const l = await env.DB.prepare(`SELECT l.id, l.title, l.moderation, sp.account_id AS owner FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id WHERE l.public_id=? AND l.status IN ('active','expiring_soon','expired')`).bind(publicId).first();
  if (!l) throw new HttpError(404, 'Listing not found.');
  if (l.owner === account.id) throw new HttpError(400, 'You cannot report your own listing.');
  const now = nowSec();
  const r = await env.DB.prepare('INSERT OR IGNORE INTO reports (listing_id, reporter_id, reason, details, created_at) VALUES (?,?,?,?,?)').bind(l.id, account.id, reason, clean(body.details, 500), now).run();
  if (!r.meta.changes) return { duplicate: true };
  // Protection against both bad listings and brigading: 3 independent open reports hold a listing for review, but never one an admin already approved.
  const open = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM reports WHERE listing_id=? AND status='open'`).bind(l.id).first()).n;
  const approvedByAdmin = await env.DB.prepare(`SELECT 1 FROM moderation_actions WHERE listing_id=? AND action IN ('approve','restore')`).bind(l.id).first();
  if (open >= 3 && l.moderation === 'approved' && !approvedByAdmin) {
    await env.DB.batch([env.DB.prepare(`UPDATE listings SET moderation='pending_review', moderation_note='Held after multiple reports', updated_at=? WHERE id=?`).bind(now, l.id),
      env.DB.prepare(`INSERT INTO moderation_actions (listing_id, actor_id, action, note, created_at) VALUES (?, NULL, 'auto_hold', 'reports >= 3', ?)`).bind(l.id, now)]);
    await notify(env, l.owner, { kind: 'moderation', title: 'Your listing is under review', body: `${l.title} was reported by several people and is being reviewed.`, link: '#/my-listings', key: `hold:${publicId}:${now}` });
  }
  return { reported: true };
}

export function requireStaff(account) { if (!account || !['admin', 'moderator'].includes(account.role)) throw new HttpError(404, 'Not found.'); return account; } // 404 hides the admin area from everyone else

export async function adminQueue(env) {
  const held = (await env.DB.prepare(`SELECT l.public_id, l.title, l.listing_type, l.status, l.moderation, l.moderation_note, l.created_at, c.name AS cat_name, sp.name AS seller_name, sp.slug AS seller_slug,
      (SELECT COUNT(*) FROM reports r WHERE r.listing_id=l.id AND r.status='open') AS open_reports FROM listings l JOIN categories c ON c.id=l.category_id JOIN seller_profiles sp ON sp.id=l.seller_id
    WHERE l.moderation='pending_review' ORDER BY l.updated_at LIMIT 100`).all()).results;
  const reports = (await env.DB.prepare(`SELECT r.id, r.reason, r.details, r.created_at, l.public_id, l.title, l.status, l.moderation FROM reports r JOIN listings l ON l.id=r.listing_id WHERE r.status='open' ORDER BY r.created_at LIMIT 100`).all()).results;
  return { held, reports };
}

export async function moderate(env, staff, publicId, body) {
  const action = oneOf(body.action, ['approve', 'reject', 'suspend', 'restore']); need(action, 'Unknown action.');
  const note = clean(body.note, 300); if (action === 'reject' || action === 'suspend') need(note.length >= 3, 'Add a short note so the seller understands why.');
  const l = await env.DB.prepare('SELECT l.id, l.status, l.expires_at, l.title, sp.account_id AS owner FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id WHERE l.public_id=?').bind(publicId).first(); if (!l) throw new HttpError(404, 'Listing not found.');
  const now = nowSec(); const s = [];
  if (action === 'approve') s.push(env.DB.prepare(`UPDATE listings SET moderation='approved', moderation_note='', updated_at=? WHERE id=?`).bind(now, l.id));
  if (action === 'reject') s.push(env.DB.prepare(`UPDATE listings SET moderation='rejected', moderation_note=?, updated_at=? WHERE id=?`).bind(note, now, l.id));
  if (action === 'suspend') s.push(env.DB.prepare(`UPDATE listings SET status='suspended', moderation_note=?, updated_at=? WHERE id=?`).bind(note, now, l.id));
  if (action === 'restore') { need(l.status === 'suspended', 'Only suspended listings can be restored.'); s.push(env.DB.prepare(`UPDATE listings SET status='active', moderation='approved', moderation_note='', updated_at=? WHERE id=?`).bind(now, l.id)); }
  s.push(env.DB.prepare(`INSERT INTO moderation_actions (listing_id, actor_id, action, note, created_at) VALUES (?,?,?,?,?)`).bind(l.id, staff.id, action, note, now));
  if (action !== 'approve' || body.resolveReports) s.push(env.DB.prepare(`UPDATE reports SET status=?, resolved_by=?, resolved_at=? WHERE listing_id=? AND status='open'`).bind(action === 'approve' ? 'dismissed' : 'actioned', staff.id, now, l.id));
  await env.DB.batch(s);
  const MSG = { approve: ['Your listing was approved', `${l.title} is now visible.`, `#/listing/${publicId}`], reject: ['Your listing was not approved', `${l.title}: ${note}`, `#/edit/${publicId}`], suspend: ['Your listing was suspended', `${l.title}: ${note}`, '#/my-listings'], restore: ['Your listing was restored', `${l.title} is visible again.`, `#/listing/${publicId}`] }[action];
  await notify(env, l.owner, { kind: 'moderation', title: MSG[0], body: MSG[1], link: MSG[2], key: `mod:${publicId}:${action}:${now}` });
  if (action === 'approve' || action === 'restore') await announce(env, publicId);
  return { ok: true };
}
export async function dismissReport(env, staff, id) {
  const r = await env.DB.prepare(`UPDATE reports SET status='dismissed', resolved_by=?, resolved_at=? WHERE id=? AND status='open'`).bind(staff.id, nowSec(), id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Report not found.'); return { ok: true };
}
