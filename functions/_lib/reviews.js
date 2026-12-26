/* Phase 3B: confirmed deals (the proof of a real transaction) and reviews that hang off them. */
import { nowSec, clean, shortId, HttpError, rateLimit } from './util.js';
import { notify } from './lifecycle.js';

const need = (c, m, code = 400) => { if (!c) throw new HttpError(code, m); };
const EDIT_WINDOW = 14 * 86400, PAGE = 20;
const text = (v) => String(v ?? '').replace(/\r/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();

/* ── deals: the seller confirms a real dealing with a buyer they have actually talked to ── */
export async function confirmDeal(env, account, convPublicId) {
  const c = await env.DB.prepare('SELECT * FROM conversations WHERE public_id=? AND (account_a=? OR account_b=?)').bind(convPublicId, account.id, account.id).first(); need(c, 'Conversation not found.', 404);
  need(c.listing_id, 'Deals are confirmed from a conversation about a listing.');
  const l = await env.DB.prepare('SELECT l.id, l.title, sp.account_id AS owner FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id WHERE l.id=?').bind(c.listing_id).first(); need(l, 'That listing no longer exists.', 404);
  need(l.owner === account.id, 'Only the seller can confirm a deal.', 403);
  const buyer = c.account_a === account.id ? c.account_b : c.account_a; need(buyer !== account.id, 'You cannot confirm a deal with yourself.');
  need((await env.DB.prepare('SELECT COUNT(DISTINCT sender_id) AS n FROM messages WHERE conversation_id=?').bind(c.id).first()).n === 2, 'Both of you need to have written in this conversation first.');
  need(!(await env.DB.prepare('SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)').bind(account.id, buyer, buyer, account.id).first()), "This person isn't available.", 403);
  const existing = await env.DB.prepare('SELECT public_id FROM deals WHERE listing_id=? AND buyer_id=?').bind(l.id, buyer).first(); if (existing) return { id: existing.public_id, existing: true };
  need(await rateLimit(env, `deal:${account.id}`, 20, 86400), 'You have confirmed a lot of deals today. Please try again tomorrow.', 429);
  const pid = shortId(10), now = nowSec();
  await env.DB.prepare('INSERT INTO deals (public_id, listing_id, listing_title, seller_id, buyer_id, conversation_id, created_at) VALUES (?,?,?,?,?,?,?)').bind(pid, l.id, l.title, account.id, buyer, c.id, now).run();
  await notify(env, buyer, { kind: 'deal_confirmed', title: 'How did it go?', body: `The seller confirmed your deal for “${l.title}”. Share your experience.`, link: `#/review/${pid}`, key: `deal:${pid}` });
  return { id: pid };
}
export async function myDeals(env, account) {
  const rows = (await env.DB.prepare(`SELECT d.public_id, d.listing_title, d.created_at, d.seller_id, d.buyer_id, r.public_id AS review_id, r.rating,
      (SELECT l.public_id FROM listings l WHERE l.id=d.listing_id) AS listing_public, (SELECT COALESCE(sp.name, a.display_name) FROM accounts a LEFT JOIN seller_profiles sp ON sp.account_id=a.id WHERE a.id=CASE WHEN d.seller_id=? THEN d.buyer_id ELSE d.seller_id END) AS other_name
    FROM deals d LEFT JOIN reviews r ON r.deal_id=d.id WHERE d.seller_id=? OR d.buyer_id=? ORDER BY d.created_at DESC LIMIT 100`).bind(account.id, account.id, account.id).all()).results;
  return rows.map((r) => ({ id: r.public_id, title: r.listing_title, listingId: r.listing_public, role: r.buyer_id === account.id ? 'buyer' : 'seller', other: (r.other_name || 'Member').split(' ')[0], at: r.created_at, reviewed: !!r.review_id, rating: r.rating || null }));
}
export async function getDeal(env, account, dealPublicId) {
  const d = await env.DB.prepare(`SELECT d.public_id, d.listing_title, d.buyer_id, d.seller_id, r.public_id AS review_id, r.rating, r.body, r.created_at AS review_at,
      (SELECT sp.name FROM seller_profiles sp WHERE sp.account_id=d.seller_id) AS shop, (SELECT l.public_id FROM listings l WHERE l.id=d.listing_id) AS listing_public
    FROM deals d LEFT JOIN reviews r ON r.deal_id=d.id WHERE d.public_id=?`).bind(dealPublicId).first();
  need(d && d.buyer_id === account.id, 'Deal not found.', 404); // only the buyer can open the review form
  return { id: d.public_id, title: d.listing_title, shop: d.shop || 'the seller', listingId: d.listing_public, review: d.review_id ? { id: d.review_id, rating: d.rating, body: d.body, editable: nowSec() - d.review_at < EDIT_WINDOW } : null };
}

/* ── writing reviews ── */
function cleanReview(b) {
  const rating = Number(b.rating); need(Number.isInteger(rating) && rating >= 1 && rating <= 5, 'Choose a rating from 1 to 5 stars.');
  const body = text(b.body); need(body.length <= 1000, 'Reviews can be up to 1000 characters.');
  if (rating <= 2) need(body.length >= 10, 'Please tell us a little about what went wrong (at least 10 characters).');
  return { rating, body };
}
export async function createReview(env, account, b) {
  const d = await env.DB.prepare('SELECT d.id, d.listing_id, d.listing_title, d.seller_id, d.buyer_id, (SELECT sp.id FROM seller_profiles sp WHERE sp.account_id=d.seller_id) AS spid FROM deals d WHERE d.public_id=?').bind(String(b.dealId || '')).first();
  need(d && d.buyer_id === account.id, 'Deal not found.', 404); need(d.spid, 'This seller no longer has a shop.', 409);
  const { rating, body } = cleanReview(b);
  need(!(await env.DB.prepare('SELECT 1 FROM reviews WHERE deal_id=?').bind(d.id).first()), 'You already reviewed this deal. You can edit your review instead.', 409);
  need(await rateLimit(env, `rev:${account.id}`, 20, 86400), 'You have written a lot of reviews today. Please try again tomorrow.', 429);
  const pid = shortId(10), now = nowSec();
  await env.DB.prepare('INSERT INTO reviews (public_id, deal_id, listing_id, seller_profile_id, reviewer_id, rating, body, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(pid, d.id, d.listing_id, d.spid, account.id, rating, body, now, now).run();
  await notify(env, d.seller_id, { kind: 'review', title: `New ${rating}-star review`, body: d.listing_title, link: '#/dashboard?tab=selling', key: `rev:${pid}` });
  return { id: pid };
}
export async function updateReview(env, account, reviewPublicId, b) {
  const r = await env.DB.prepare('SELECT id, reviewer_id, created_at FROM reviews WHERE public_id=?').bind(reviewPublicId).first(); need(r && r.reviewer_id === account.id, 'Review not found.', 404);
  need(nowSec() - r.created_at < EDIT_WINDOW, 'Reviews can only be edited for 14 days after they are written.', 409);
  const { rating, body } = cleanReview(b); await env.DB.prepare('UPDATE reviews SET rating=?, body=?, updated_at=? WHERE id=?').bind(rating, body, nowSec(), r.id).run(); return { ok: true };
}
export async function replyToReview(env, account, reviewPublicId, b) {
  const r = await env.DB.prepare(`SELECT r.id, r.reviewer_id, r.seller_reply, r.status, sp.account_id AS owner, d.listing_title FROM reviews r JOIN seller_profiles sp ON sp.id=r.seller_profile_id JOIN deals d ON d.id=r.deal_id WHERE r.public_id=?`).bind(reviewPublicId).first();
  need(r && r.owner === account.id, 'Review not found.', 404); need(r.status === 'published', 'This review is not public.', 409); need(!r.seller_reply, 'You have already replied to this review.', 409);
  const reply = text(b.reply); need(reply.length >= 2 && reply.length <= 500, 'Write a reply of up to 500 characters.');
  await env.DB.prepare('UPDATE reviews SET seller_reply=?, replied_at=? WHERE id=?').bind(reply, nowSec(), r.id).run();
  await notify(env, r.reviewer_id, { kind: 'review_reply', title: 'The seller replied to your review', body: r.listing_title, link: '#/notifications', key: `reply:${reviewPublicId}` });
  return { ok: true };
}
export async function reportReview(env, account, reviewPublicId, b) {
  const r = await env.DB.prepare(`SELECT r.id, r.reviewer_id, sp.account_id AS owner FROM reviews r JOIN seller_profiles sp ON sp.id=r.seller_profile_id WHERE r.public_id=? AND r.status='published'`).bind(reviewPublicId).first(); need(r, 'Review not found.', 404);
  need(r.reviewer_id !== account.id, 'You cannot report your own review.');
  const reason = ['fake', 'abusive', 'irrelevant', 'personal_info', 'other'].includes(b.reason) ? b.reason : null; need(reason, 'Choose a reason for your report.');
  need(await rateLimit(env, `revrep:${account.id}`, 10, 86400), "You have reached today's report limit.", 429);
  const x = await env.DB.prepare('INSERT OR IGNORE INTO review_reports (review_id, reporter_id, reason, details, created_at) VALUES (?,?,?,?,?)').bind(r.id, account.id, reason, clean(b.details, 500), nowSec()).run();
  return x.meta.changes ? { reported: true } : { duplicate: true };
}

/* ── reading reviews ── */
const view = (r) => ({ id: r.public_id, rating: r.rating, body: r.body, by: (r.reviewer_name || 'Member').split(' ')[0], at: r.created_at, edited: r.updated_at > r.created_at + 60, listing: r.listing_title ? { id: r.listing_public || null, title: r.listing_title } : null, reply: r.seller_reply ? { body: r.seller_reply, at: r.replied_at } : null, verified: true });
async function summary(env, where, arg) {
  const rows = (await env.DB.prepare(`SELECT rating, COUNT(*) AS n FROM reviews WHERE status='published' AND ${where} GROUP BY rating`).bind(arg).all()).results;
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; let sum = 0, count = 0; for (const r of rows) { dist[r.rating] = r.n; sum += r.rating * r.n; count += r.n; }
  return { average: count ? Math.round((sum / count) * 10) / 10 : null, count, distribution: dist };
}
const LIST = `SELECT r.public_id, r.rating, r.body, r.seller_reply, r.replied_at, r.created_at, r.updated_at, a.display_name AS reviewer_name, d.listing_title, (SELECT l.public_id FROM listings l WHERE l.id=r.listing_id) AS listing_public
  FROM reviews r JOIN accounts a ON a.id=r.reviewer_id JOIN deals d ON d.id=r.deal_id`;
export async function sellerReviews(env, slug, page) {
  const s = await env.DB.prepare(`SELECT id FROM seller_profiles WHERE slug=? AND status='active'`).bind(slug).first(); need(s, 'Seller not found.', 404);
  const off = Math.max(0, (Number(page) || 1) - 1) * PAGE;
  const rows = (await env.DB.prepare(`${LIST} WHERE r.seller_profile_id=? AND r.status='published' ORDER BY r.created_at DESC LIMIT ? OFFSET ?`).bind(s.id, PAGE + 1, off).all()).results;
  return { summary: await summary(env, 'seller_profile_id=?', s.id), reviews: rows.slice(0, PAGE).map(view), hasMore: rows.length > PAGE };
}
export async function listingReviews(env, publicId, page) {
  const l = await env.DB.prepare('SELECT l.id, l.seller_id FROM listings l WHERE l.public_id=?').bind(publicId).first(); need(l, 'Listing not found.', 404);
  const off = Math.max(0, (Number(page) || 1) - 1) * PAGE;
  const rows = (await env.DB.prepare(`${LIST} WHERE r.listing_id=? AND r.status='published' ORDER BY r.created_at DESC LIMIT ? OFFSET ?`).bind(l.id, PAGE + 1, off).all()).results;
  return { summary: await summary(env, 'listing_id=?', l.id), seller: await summary(env, 'seller_profile_id=?', l.seller_id), reviews: rows.slice(0, PAGE).map(view), hasMore: rows.length > PAGE };
}
export async function myReviews(env, account) {
  const sp = await env.DB.prepare('SELECT id FROM seller_profiles WHERE account_id=?').bind(account.id).first();
  const received = sp ? (await env.DB.prepare(`${LIST} WHERE r.seller_profile_id=? ORDER BY r.created_at DESC LIMIT 30`).bind(sp.id).all()).results.map((r) => ({ ...view(r), status: undefined })) : [];
  const stats = sp ? await summary(env, 'seller_profile_id=?', sp.id) : null;
  const given = (await env.DB.prepare(`${LIST} WHERE r.reviewer_id=? ORDER BY r.created_at DESC LIMIT 30`).bind(account.id).all()).results.map(view);
  return { received, summary: stats, given };
}

/* ── staff ── */
export async function reviewReportQueue(env) {
  return (await env.DB.prepare(`SELECT rr.id, rr.reason, rr.details, rr.created_at, r.public_id AS review_id, r.rating, r.body, r.status AS review_status, a.display_name AS reviewer_name,
      (SELECT COUNT(*) FROM review_reports x WHERE x.review_id=r.id AND x.status='open') AS open_count
    FROM review_reports rr JOIN reviews r ON r.id=rr.review_id JOIN accounts a ON a.id=r.reviewer_id WHERE rr.status='open' ORDER BY rr.created_at LIMIT 100`).all()).results
    .map((x) => ({ id: x.id, reviewId: x.review_id, reason: x.reason, details: x.details, rating: x.rating, body: x.body, reviewer: (x.reviewer_name || 'Member').split(' ')[0], status: x.review_status, openCount: x.open_count, at: x.created_at }));
}
export async function moderateReview(env, staff, reviewPublicId, b) {
  const action = ['hide', 'restore', 'dismiss'].includes(b.action) ? b.action : null; need(action, 'Unknown action.');
  const r = await env.DB.prepare('SELECT id FROM reviews WHERE public_id=?').bind(reviewPublicId).first(); need(r, 'Review not found.', 404);
  const s = [];
  if (action === 'hide') s.push(env.DB.prepare(`UPDATE reviews SET status='hidden' WHERE id=?`).bind(r.id), env.DB.prepare(`UPDATE review_reports SET status='actioned' WHERE review_id=? AND status='open'`).bind(r.id));
  if (action === 'restore') s.push(env.DB.prepare(`UPDATE reviews SET status='published' WHERE id=?`).bind(r.id));
  if (action === 'dismiss') s.push(env.DB.prepare(`UPDATE review_reports SET status='dismissed' WHERE review_id=? AND status='open'`).bind(r.id));
  await env.DB.batch(s); return { ok: true };
}
