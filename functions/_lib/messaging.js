/* Phase 3A: private messaging between members, structured requests (enquiry / booking / offer / swap), blocking, user reports. */
import { nowSec, clean, shortId, HttpError, rateLimit } from './util.js';
import { PUBLIC_WHERE, imgUrl } from './listings.js';
import { notify } from './lifecycle.js';

const need = (c, m, code = 400) => { if (!c) throw new HttpError(code, m); };
const parse = (s, f) => { try { return JSON.parse(s); } catch { return f; } };
const MAX_BODY = 2000, MAX_UPLOAD = 5 * 1024 * 1024;
const SIGS = [['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, 'jpg'], ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, 'png'],
  ['image/webp', (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50, 'webp']];
const BOOKABLE = ['hire', 'booking', 'rent', 'lease'];
const text = (v) => String(v ?? '').replace(/\r/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
const LABEL = { enquiry: 'Question about a listing', booking_request: 'Booking request', offer: 'Offer', swap_offer: 'Swap offer' };

async function blockedEither(env, a, b) { return !!(await env.DB.prepare('SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)').bind(a, b, b, a).first()); }
async function loadConv(env, account, publicId) {
  const c = await env.DB.prepare('SELECT * FROM conversations WHERE public_id=? AND (account_a=? OR account_b=?)').bind(publicId, account.id, account.id).first();
  need(c, 'Conversation not found.', 404); // non-participants get the same answer as a missing conversation
  return { c, me: c.account_a === account.id ? 'a' : 'b', other: c.account_a === account.id ? c.account_b : c.account_a };
}

/* ── chat photos (private: only the two participants can fetch them) ── */
export async function saveChatUpload(env, account, request) {
  need(env.MEDIA, 'Photo sharing is not set up yet.', 503);
  need(await rateLimit(env, `chatup:${account.id}`, 30, 3600), 'Too many photos. Please wait a little.', 429);
  const declared = Number(request.headers.get('Content-Length') || 0); need(declared <= MAX_UPLOAD, 'Photo is too large (max 5 MB).', 413);
  const buf = new Uint8Array(await request.arrayBuffer()); need(buf.length > 0, 'Empty upload.'); need(buf.length <= MAX_UPLOAD, 'Photo is too large (max 5 MB).', 413);
  const sig = SIGS.find(([, t]) => t(buf)); need(sig, 'Only JPEG, PNG or WebP photos are allowed.', 415);
  const key = `chat/${account.id}/${shortId(16)}.${sig[2]}`;
  await env.MEDIA.put(key, buf, { httpMetadata: { contentType: sig[0] } });
  await env.DB.prepare('INSERT INTO uploads (account_id, key, content_type, bytes, listing_id, created_at) VALUES (?,?,?,?,NULL,?)').bind(account.id, key, sig[0], buf.length, nowSec()).run();
  return { key };
}
export async function chatImage(env, account, convPublicId, messageId) {
  const { c } = await loadConv(env, account, convPublicId);
  const m = await env.DB.prepare('SELECT image_key FROM messages WHERE id=? AND conversation_id=? AND image_key IS NOT NULL').bind(messageId, c.id).first(); need(m && env.MEDIA, 'Not found.', 404);
  const obj = await env.MEDIA.get(m.image_key); need(obj, 'Not found.', 404); const type = obj.httpMetadata?.contentType || ''; need(/^image\/(jpeg|png|webp)$/.test(type), 'Not found.', 404);
  return new Response(obj.body, { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' } });
}
async function claimImage(env, account, key) {
  if (!key) return null; key = String(key);
  need(key.startsWith(`chat/${account.id}/`), 'That photo is not available. Please upload it again.');
  need(await env.DB.prepare('SELECT 1 FROM uploads WHERE key=? AND account_id=?').bind(key, account.id).first(), 'That photo is not available. Please upload it again.');
  need(!(await env.DB.prepare('SELECT 1 FROM messages WHERE image_key=?').bind(key).first()), 'That photo was already sent.'); return key;
}

/* ── structured message checks ── */
async function ownLiveListing(env, account, publicId) {
  const r = await env.DB.prepare(`SELECT l.public_id, l.title FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id JOIN categories c ON c.id=l.category_id WHERE l.public_id=? AND sp.account_id=? AND ${PUBLIC_WHERE}`).bind(publicId, account.id, nowSec()).first();
  need(r, 'You can only attach your own live listings.'); return r;
}
async function cleanMeta(env, account, kind, meta, listing) {
  meta = meta && typeof meta === 'object' ? meta : {}; const out = {};
  if (kind === 'booking_request' && listing && listing.cat_slug === 'events-tickets') { // ticket request for an event
    const types = parse(listing.details, {}).ticketTypes || []; const t = types.find((x) => x.name === String(meta.ticketType || '')); need(t, 'Choose one of the ticket types.');
    const q = Number(meta.quantity); need(Number.isInteger(q) && q >= 1 && q <= 10, 'Ask for between 1 and 10 tickets.'); out.ticketType = t.name; out.quantity = q; out.note = text(meta.note).slice(0, 500);
  } else if (kind === 'booking_request') {
    need(listing && BOOKABLE.includes(listing.listing_type), 'Booking requests are for rentals, hire and bookable services.');
    if (meta.date) { need(/^\d{4}-\d{2}-\d{2}$/.test(meta.date) && new Date(meta.date + 'T23:59:59Z').getTime() >= Date.now(), 'Choose a date that is today or later.'); out.date = meta.date; }
    out.time = clean(meta.time, 20); out.duration = clean(meta.duration, 40); out.note = text(meta.note).slice(0, 500);
    need(out.date || out.note, 'Add a date or a short note so the seller can respond.');
  } else if (kind === 'offer' || kind === 'swap_offer') {
    need(listing && listing.listing_type === (kind === 'offer' ? 'wanted' : 'exchange'), kind === 'offer' ? 'Offers are for Wanted requests.' : 'Swap offers are for Swap It listings.');
    if (meta.offerListingId) { const o = await ownLiveListing(env, account, String(meta.offerListingId)); out.offerListingId = o.public_id; } else if (kind === 'swap_offer') need(false, 'Pick one of your listings to offer in the swap.');
    if (meta.priceNaira != null && meta.priceNaira !== '') { const n = Number(meta.priceNaira); need(Number.isFinite(n) && n >= 0 && n < 1e11, 'Offer price must be a valid amount.'); out.priceKobo = Math.round(n * 100); }
  } else if (kind === 'enquiry') { need(!!listing, 'An enquiry needs a listing.'); if (meta.role) out.role = clean(meta.role, 80); }
  return out;
}
const preview = (kind, body, image) => (body ? body.slice(0, 80) : image ? '📷 Photo' : LABEL[kind] || 'Message');

async function insertMessage(env, c, senderId, { kind, body, image, meta }, now) {
  const r = await env.DB.prepare('INSERT INTO messages (conversation_id, sender_id, kind, body, image_key, meta, created_at) VALUES (?,?,?,?,?,?,?)').bind(c.id, senderId, kind, body, image, JSON.stringify(meta), now).run();
  const mid = r.meta.last_row_id; const side = c.account_a === senderId ? 'a_read' : 'b_read';
  await env.DB.prepare(`UPDATE conversations SET last_message_at=?, last_preview=?, ${side}=? WHERE id=?`).bind(now, preview(kind, body, image), mid, c.id).run(); // sending counts as having read everything so far
  return mid;
}

export async function startConversation(env, account, b) {
  need(await rateLimit(env, `conv:${account.id}`, 20, 86400), 'You have started a lot of conversations today. Please try again tomorrow.', 429);
  let listing = null, other = null;
  if (b.listingId) {
    listing = await env.DB.prepare(`SELECT l.id, l.public_id, l.title, l.listing_type, l.details, c.slug AS cat_slug, sp.account_id AS owner FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id JOIN categories c ON c.id=l.category_id WHERE l.public_id=? AND ${PUBLIC_WHERE}`).bind(String(b.listingId), nowSec()).first();
    need(listing, 'That listing is no longer available.', 404); other = listing.owner;
  } else if (b.sellerSlug) {
    const s = await env.DB.prepare(`SELECT account_id FROM seller_profiles WHERE slug=? AND status='active'`).bind(String(b.sellerSlug)).first(); need(s, 'Seller not found.', 404); other = s.account_id;
  } else need(false, 'Say who or what this message is about.');
  need(other, 'This seller is contacted on WhatsApp. Use the contact button on the listing.', 409);
  need(other !== account.id, 'You cannot message yourself.');
  need(!(await blockedEither(env, account.id, other)), "This person isn't accepting messages right now.", 403);
  const kind = ['text', 'enquiry', 'booking_request', 'offer', 'swap_offer'].includes(b.kind) ? b.kind : listing ? 'enquiry' : 'text';
  const body = text(b.body); need(body.length <= MAX_BODY, `Messages can be up to ${MAX_BODY} characters.`);
  const meta = await cleanMeta(env, account, kind, b.meta, listing); const image = await claimImage(env, account, b.image);
  need(body || image || Object.keys(meta).length, 'Write a message first.');
  const [x, y] = account.id < other ? [account.id, other] : [other, account.id]; const now = nowSec();
  let c = await env.DB.prepare('SELECT * FROM conversations WHERE account_a=? AND account_b=? AND COALESCE(listing_id,0)=?').bind(x, y, listing ? listing.id : 0).first(); let created = false;
  if (!c) { const pid = shortId(10); await env.DB.prepare('INSERT INTO conversations (public_id, listing_id, account_a, account_b, created_by, created_at, last_message_at) VALUES (?,?,?,?,?,?,?)').bind(pid, listing ? listing.id : null, x, y, account.id, now, now).run(); c = await env.DB.prepare('SELECT * FROM conversations WHERE public_id=?').bind(pid).first(); created = true; }
  need(await rateLimit(env, `msg:${account.id}`, 60, 3600), 'You are sending messages too quickly. Please wait a little.', 429);
  const mid = await insertMessage(env, c, account.id, { kind, body, image, meta }, now);
  if (created) await notify(env, other, { kind: 'new_conversation', title: `New message from ${clean(account.display_name || 'a member', 40)}`, body: listing ? listing.title : 'Open Chats to read it.', link: `#/chats/${c.public_id}`, key: `conv:${c.public_id}` });
  return { id: c.public_id, messageId: mid };
}

export async function sendMessage(env, account, convId, b) {
  const { c, other } = await loadConv(env, account, convId);
  need(!(await blockedEither(env, account.id, other)), "This person isn't accepting messages right now.", 403);
  need(await rateLimit(env, `msg:${account.id}`, 60, 3600), 'You are sending messages too quickly. Please wait a little.', 429);
  const body = text(b.body); need(body.length <= MAX_BODY, `Messages can be up to ${MAX_BODY} characters.`); const image = await claimImage(env, account, b.image); need(body || image, 'Write a message first.');
  const mid = await insertMessage(env, c, account.id, { kind: 'text', body, image, meta: {} }, nowSec()); return { messageId: mid };
}

async function otherInfo(env, id) {
  const a = await env.DB.prepare(`SELECT a.public_id, a.display_name, a.avatar_url, sp.name AS shop, sp.slug, sp.logo_path FROM accounts a LEFT JOIN seller_profiles sp ON sp.account_id=a.id WHERE a.id=?`).bind(id).first();
  return a ? { name: a.shop || (a.display_name || 'Member').split(' ')[0], avatar: a.logo_path ? '/' + a.logo_path : a.avatar_url || null, shopSlug: a.slug || null } : { name: 'Member', avatar: null, shopSlug: null };
}
const listingBrief = async (env, id) => id ? (await env.DB.prepare(`SELECT l.public_id, l.title, l.listing_type, (SELECT i.storage || '|' || i.path FROM listing_images i WHERE i.listing_id=l.id ORDER BY i.sort_order, i.id LIMIT 1) AS cover FROM listings l WHERE l.id=?`).bind(id).first()) : null;
const briefView = (l) => (l ? { id: l.public_id, title: l.title, type: l.listing_type, image: l.cover ? (([s, p]) => imgUrl({ storage: s, path: p }))(l.cover.split('|')) : null } : null);

export async function listConversations(env, account) {
  const rows = (await env.DB.prepare(`SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id=c.id AND m.sender_id != ? AND m.id > CASE WHEN c.account_a=? THEN c.a_read ELSE c.b_read END) AS unread
    FROM conversations c WHERE c.account_a=? OR c.account_b=? ORDER BY c.last_message_at DESC LIMIT 100`).bind(account.id, account.id, account.id, account.id).all()).results;
  const out = [];
  for (const c of rows) { const other = c.account_a === account.id ? c.account_b : c.account_a;
    out.push({ id: c.public_id, other: await otherInfo(env, other), listing: briefView(await listingBrief(env, c.listing_id)), preview: c.last_preview, lastAt: c.last_message_at, unread: c.unread, blockedByMe: !!(await env.DB.prepare('SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?').bind(account.id, other).first()) }); }
  return out;
}
export async function unreadMessages(env, account) {
  try { return await unreadMessagesRaw(env, account); } catch { return 0; } // messaging tables not created yet (database step still pending): everything else keeps working
}
async function unreadMessagesRaw(env, account) {
  return (await env.DB.prepare(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE (c.account_a=? OR c.account_b=?) AND m.sender_id != ? AND m.id > CASE WHEN c.account_a=? THEN c.a_read ELSE c.b_read END`).bind(account.id, account.id, account.id, account.id).first()).n;
}

export async function getThread(env, account, convId, after) {
  const { c, me, other } = await loadConv(env, account, convId); const a = Number(after) || 0;
  const rows = a ? (await env.DB.prepare('SELECT * FROM messages WHERE conversation_id=? AND id>? ORDER BY id LIMIT 100').bind(c.id, a).all()).results
    : (await env.DB.prepare('SELECT * FROM (SELECT * FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 50) ORDER BY id').bind(c.id).all()).results;
  const maxId = (await env.DB.prepare('SELECT COALESCE(MAX(id),0) AS m FROM messages WHERE conversation_id=?').bind(c.id).first()).m;
  await env.DB.prepare(`UPDATE conversations SET ${me}_read=? WHERE id=? AND ${me}_read < ?`).bind(maxId, c.id, maxId).run(); // opening the thread marks it read
  const otherRead = me === 'a' ? c.b_read : c.a_read; const messages = [];
  for (const m of rows) { const meta = parse(m.meta, {}); let offer = null;
    if (meta.offerListingId) { const l = await env.DB.prepare(`SELECT l.public_id, l.title, l.listing_type, (SELECT i.storage || '|' || i.path FROM listing_images i WHERE i.listing_id=l.id ORDER BY i.sort_order, i.id LIMIT 1) AS cover FROM listings l WHERE l.public_id=?`).bind(meta.offerListingId).first(); offer = briefView(l); }
    messages.push({ id: m.id, mine: m.sender_id === account.id, kind: m.kind, body: m.body, imageUrl: m.image_key ? `/api/me/conversations/${c.public_id}/image/${m.id}` : null, meta, offer, createdAt: m.created_at }); }
  const blockedByMe = !!(await env.DB.prepare('SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?').bind(account.id, other).first());
  const canReply = !blockedByMe && !(await env.DB.prepare('SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?').bind(other, account.id).first()); // never says WHO blocked
  let deal = null, canConfirmDeal = false;
  if (c.listing_id) { // reviews are unlocked by a deal the seller confirms; the thread tells each side where they stand
    const l = await env.DB.prepare('SELECT sp.account_id AS owner FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id WHERE l.id=?').bind(c.listing_id).first();
    if (l && (l.owner === account.id || l.owner === other)) { const buyer = l.owner === account.id ? other : account.id;
      const d = await env.DB.prepare('SELECT d.public_id, (SELECT 1 FROM reviews r WHERE r.deal_id=d.id) AS reviewed FROM deals d WHERE d.listing_id=? AND d.buyer_id=?').bind(c.listing_id, buyer).first();
      if (d) deal = { id: d.public_id, reviewed: !!d.reviewed, iAmBuyer: buyer === account.id };
      else if (l.owner === account.id && canReply) canConfirmDeal = (await env.DB.prepare('SELECT COUNT(DISTINCT sender_id) AS n FROM messages WHERE conversation_id=?').bind(c.id).first()).n === 2; } }
  let event = null;
  if (c.listing_id) { const e = await env.DB.prepare(`SELECT l.public_id, l.details, sp.account_id AS owner, cc.slug AS cat FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id JOIN categories cc ON cc.id=l.category_id WHERE l.id=?`).bind(c.listing_id).first();
    if (e && e.cat === 'events-tickets' && e.owner === account.id) event = { id: e.public_id, ticketTypes: (parse(e.details, {}).ticketTypes || []).map((t) => t.name) }; } // only the organiser is offered "issue tickets"
  return { id: c.public_id, other: await otherInfo(env, other), listing: briefView(await listingBrief(env, c.listing_id)), messages, otherRead, canReply, blockedByMe, deal, canConfirmDeal, event };
}

export async function setBlock(env, account, convId, on) {
  const { other } = await loadConv(env, account, convId);
  if (on) await env.DB.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?,?,?)').bind(account.id, other, nowSec()).run();
  else await env.DB.prepare('DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?').bind(account.id, other).run();
  return { blocked: !!on };
}
export async function reportUser(env, account, convId, b) {
  const { c, other } = await loadConv(env, account, convId);
  const reason = ['spam', 'scam', 'harassment', 'inappropriate', 'fake', 'other'].includes(b.reason) ? b.reason : null; need(reason, 'Choose a reason for your report.');
  need(await rateLimit(env, `urep:${account.id}`, 10, 86400), "You have reached today's report limit.", 429);
  if (await env.DB.prepare(`SELECT 1 FROM user_reports WHERE reporter_id=? AND reported_id=? AND status='open'`).bind(account.id, other).first()) return { duplicate: true };
  await env.DB.prepare('INSERT INTO user_reports (reporter_id, reported_id, conversation_id, message_id, reason, details, created_at) VALUES (?,?,?,?,?,?,?)').bind(account.id, other, c.id, Number(b.messageId) || null, reason, clean(b.details, 500), nowSec()).run();
  return { reported: true };
}

/* ── staff: user reports and account suspension ── */
export async function userReportQueue(env) {
  return (await env.DB.prepare(`SELECT r.id, r.reason, r.details, r.created_at, r.conversation_id, a.public_id AS reported, a.display_name AS reported_name, a.status AS reported_status,
      (SELECT COUNT(*) FROM user_reports x WHERE x.reported_id=r.reported_id AND x.status='open') AS open_against FROM user_reports r JOIN accounts a ON a.id=r.reported_id WHERE r.status='open' ORDER BY r.created_at LIMIT 100`).all()).results
    .map((r) => ({ id: r.id, reason: r.reason, details: r.details, at: r.created_at, reportedId: r.reported, reportedName: (r.reported_name || 'Member').split(' ')[0], reportedStatus: r.reported_status, openAgainst: r.open_against }));
}
export async function resolveUserReport(env, staff, id, b) {
  const action = ['dismiss', 'suspend'].includes(b.action) ? b.action : null; need(action, 'Unknown action.'); const note = clean(b.note, 300); if (action === 'suspend') need(note.length >= 3, 'Add a short note explaining the suspension.');
  const r = await env.DB.prepare(`SELECT r.id, r.reported_id, a.role FROM user_reports r JOIN accounts a ON a.id=r.reported_id WHERE r.id=? AND r.status='open'`).bind(id).first(); need(r, 'Report not found.', 404);
  const now = nowSec(); const s = [];
  if (action === 'suspend') { need(!['admin', 'moderator', 'system'].includes(r.role) && r.reported_id !== staff.id, 'Staff accounts cannot be suspended here.', 403);
    s.push(env.DB.prepare(`UPDATE accounts SET status='suspended' WHERE id=?`).bind(r.reported_id), env.DB.prepare('DELETE FROM auth_sessions WHERE account_id=?').bind(r.reported_id)); } // suspended = signed out everywhere, immediately
  s.push(env.DB.prepare(`UPDATE user_reports SET status=?, note=?, resolved_by=?, resolved_at=? WHERE reported_id=? AND status='open'`).bind(action === 'suspend' ? 'actioned' : 'dismissed', note, staff.id, now, r.reported_id));
  await env.DB.batch(s); return { ok: true };
}
export async function suspendedAccounts(env) {
  return (await env.DB.prepare(`SELECT public_id, display_name FROM accounts WHERE status='suspended' ORDER BY id DESC LIMIT 50`).all()).results.map((a) => ({ id: a.public_id, name: (a.display_name || 'Member').split(' ')[0] }));
}
export async function restoreAccount(env, staff, publicId) {
  const r = await env.DB.prepare(`UPDATE accounts SET status='active' WHERE public_id=? AND status='suspended'`).bind(publicId).run(); need(r.meta.changes, 'Account not found or not suspended.', 404); return { ok: true };
}
