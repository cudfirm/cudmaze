/* Phase 3C: event tickets (issue, wallet, check-in), responses to Wanted / Swap posts, listing ratings for cards. */
import { nowSec, clean, shortId, HttpError, rateLimit } from './util.js';
import { notify } from './lifecycle.js';

const need = (c, m, code = 400) => { if (!c) throw new HttpError(code, m); };
const parse = (s, f) => { try { return JSON.parse(s); } catch { return f; } };
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no 0/O/1/I/L: easy to read out loud
const newCode = () => { const b = new Uint8Array(16); crypto.getRandomValues(b); return [...b].map((x) => ALPHABET[x % ALPHABET.length]).join(''); };
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Add { rating: {average,count} } to every listing card found in a response. Never fails the request (table may not exist yet). */
export async function addRatings(env, payload) {
  try {
    const cards = []; const seen = new Set();
    const walk = (v, d) => { if (!v || d > 4 || typeof v !== 'object') return; if (Array.isArray(v)) { v.forEach((x) => walk(x, d + 1)); return; }
      if (v.id && v.title && v.type && v.category && !seen.has(v)) { seen.add(v); cards.push(v); return; } Object.values(v).forEach((x) => walk(x, d + 1)); };
    walk(payload, 0); if (!cards.length) return payload;
    const ids = [...new Set(cards.map((c) => c.id))].slice(0, 200);
    const rows = (await env.DB.prepare(`SELECT l.public_id, ROUND(AVG(r.rating),1) AS avg, COUNT(*) AS n FROM reviews r JOIN listings l ON l.id=r.listing_id WHERE r.status='published' AND l.public_id IN (${ids.map(() => '?').join(',')}) GROUP BY l.id`).bind(...ids).all()).results;
    const m = new Map(rows.map((r) => [r.public_id, { average: r.avg, count: r.n }])); cards.forEach((c) => { if (m.has(c.id)) c.rating = m.get(c.id); });
  } catch { /* no reviews table yet: cards simply have no stars */ }
  return payload;
}
/** How many tickets are left per type, for the public event page. */
export async function ticketAvailability(env, listingPublicId, types) {
  try {
    const rows = (await env.DB.prepare(`SELECT ticket_type, COUNT(*) AS n FROM event_tickets WHERE listing_id=(SELECT id FROM listings WHERE public_id=?) AND status != 'cancelled' GROUP BY ticket_type`).bind(listingPublicId).all()).results; const used = new Map(rows.map((r) => [r.ticket_type, r.n]));
    return Object.fromEntries((types || []).map((t) => [t.name, Math.max(0, (t.quantity || 0) - (used.get(t.name) || 0))]));
  } catch { return null; }
}

async function ownedEvent(env, account, listingPublicId) {
  const l = await env.DB.prepare(`SELECT l.id, l.public_id, l.title, l.details, sp.account_id AS owner, c.slug AS cat FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id JOIN categories c ON c.id=l.category_id WHERE l.public_id=?`).bind(listingPublicId).first();
  need(l && l.owner === account.id, 'Event not found.', 404); need(l.cat === 'events-tickets', 'This listing is not an event.'); return { ...l, d: parse(l.details, {}) };
}

/* ── organiser: issue tickets to the person they are chatting with ── */
export async function issueTickets(env, account, convPublicId, b) {
  const c = await env.DB.prepare('SELECT * FROM conversations WHERE public_id=? AND (account_a=? OR account_b=?)').bind(convPublicId, account.id, account.id).first(); need(c, 'Conversation not found.', 404); need(c.listing_id, 'Tickets are issued from a chat about an event.');
  const l = await env.DB.prepare('SELECT public_id FROM listings WHERE id=?').bind(c.listing_id).first(); need(l, 'Event not found.', 404);
  const ev = await ownedEvent(env, account, l.public_id); const holder = c.account_a === account.id ? c.account_b : c.account_a;
  need(!(await env.DB.prepare('SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)').bind(account.id, holder, holder, account.id).first()), "This person isn't available.", 403);
  const type = (ev.d.ticketTypes || []).find((t) => t.name === String(b.ticketType || '')); need(type, 'Choose one of the ticket types for this event.');
  const qty = Number(b.quantity); need(Number.isInteger(qty) && qty >= 1 && qty <= 10, 'Issue between 1 and 10 tickets at a time.');
  need(await rateLimit(env, `tix:${account.id}`, 200, 86400), 'You have issued a lot of tickets today. Please try again tomorrow.', 429);
  const taken = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM event_tickets WHERE listing_id=? AND ticket_type=? AND status != 'cancelled'`).bind(ev.id, type.name).first()).n;
  need(taken + qty <= type.quantity, `Only ${Math.max(0, type.quantity - taken)} “${type.name}” ticket${type.quantity - taken === 1 ? ' is' : 's are'} left. Nothing was issued.`, 409); // refuse up front: nothing is created
  const now = nowSec(); const date = ev.d.eventDate || ''; const venue = ev.d.venue || ''; const made = [];
  const stmts = []; for (let i = 0; i < qty; i++) { const pid = shortId(10), code = newCode(); made.push({ id: pid, code });
    stmts.push(env.DB.prepare(`INSERT INTO event_tickets (public_id, code, listing_id, ticket_type, holder_id, issued_by, event_title, event_date, venue, created_at)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM event_tickets WHERE listing_id=? AND ticket_type=? AND status != 'cancelled') < ?`).bind(pid, code, ev.id, type.name, holder, account.id, ev.title, date, venue, now, ev.id, type.name, type.quantity)); }
  const res = await env.DB.batch(stmts); const ok = res.filter((r) => r.meta.changes === 1).length;
  if (ok < qty) { await env.DB.prepare(`DELETE FROM event_tickets WHERE public_id IN (${made.map(() => '?').join(',')})`).bind(...made.map((t) => t.id)).run(); /* lost a race with another issue: undone, never delivered */ throw new HttpError(409, `Only ${ok} “${type.name}” ticket${ok === 1 ? ' is' : 's are'} left. Nothing was issued.`); }
  await notify(env, holder, { kind: 'ticket_issued', title: `Your ticket${qty === 1 ? ' is' : 's are'} ready`, body: `${ev.title}: ${qty} × ${type.name}`, link: '#/tickets', key: `tix:${made[0].id}` });
  return { issued: qty };
}
export async function cancelTicket(env, account, ticketPublicId) {
  const t = await env.DB.prepare('SELECT t.id, t.status, t.holder_id, t.event_title, l.public_id AS lid FROM event_tickets t JOIN listings l ON l.id=t.listing_id WHERE t.public_id=?').bind(ticketPublicId).first(); need(t, 'Ticket not found.', 404);
  await ownedEvent(env, account, t.lid); need(t.status === 'valid', 'Only unused tickets can be cancelled.', 409);
  await env.DB.prepare(`UPDATE event_tickets SET status='cancelled' WHERE id=? AND status='valid'`).bind(t.id).run();
  await notify(env, t.holder_id, { kind: 'ticket_cancelled', title: 'A ticket was cancelled', body: t.event_title, link: '#/tickets', key: `tixc:${ticketPublicId}` }); return { ok: true };
}
export async function eventDesk(env, account, listingPublicId) {
  const ev = await ownedEvent(env, account, listingPublicId);
  const rows = (await env.DB.prepare('SELECT ticket_type, status, COUNT(*) AS n FROM event_tickets WHERE listing_id=? GROUP BY ticket_type, status').bind(ev.id).all()).results;
  const types = (ev.d.ticketTypes || []).map((t) => { const g = (s) => rows.find((r) => r.ticket_type === t.name && r.status === s)?.n || 0; const issued = g('valid') + g('used'); return { name: t.name, capacity: t.quantity, issued, checkedIn: g('used'), cancelled: g('cancelled'), left: Math.max(0, t.quantity - issued) }; });
  const recent = (await env.DB.prepare(`SELECT t.public_id, t.code, t.ticket_type, t.status, t.checked_in_at, t.created_at, a.display_name FROM event_tickets t JOIN accounts a ON a.id=t.holder_id WHERE t.listing_id=? ORDER BY t.id DESC LIMIT 100`).bind(ev.id).all()).results
    .map((t) => ({ id: t.public_id, codeEnd: t.code.slice(-4), type: t.ticket_type, status: t.status, holder: (t.display_name || 'Member').split(' ')[0], at: t.created_at, checkedInAt: t.checked_in_at }));
  return { event: { id: ev.public_id, title: ev.title, date: ev.d.eventDate || '', venue: ev.d.venue || '' }, types, recent };
}
export async function checkIn(env, account, listingPublicId, rawCode) {
  const ev = await ownedEvent(env, account, listingPublicId);
  need(await rateLimit(env, `chk:${account.id}`, 600, 3600), 'Too many check-ins. Please wait a moment.', 429);
  const code = normCode(rawCode); if (code.length !== 16) return { result: 'invalid' };
  const t = await env.DB.prepare('SELECT t.id, t.status, t.ticket_type, t.checked_in_at, a.display_name FROM event_tickets t JOIN accounts a ON a.id=t.holder_id WHERE t.code=? AND t.listing_id=?').bind(code, ev.id).first();
  if (!t) return { result: 'invalid' }; // wrong code or a ticket for another event: same answer
  const who = (t.display_name || 'Member').split(' ')[0];
  if (t.status === 'cancelled') return { result: 'cancelled', type: t.ticket_type, holder: who };
  if (t.status === 'used') return { result: 'used', type: t.ticket_type, holder: who, at: t.checked_in_at };
  const r = await env.DB.prepare(`UPDATE event_tickets SET status='used', checked_in_at=? WHERE id=? AND status='valid'`).bind(nowSec(), t.id).run(); // atomic: two phones scanning the same code cannot both succeed
  return r.meta.changes ? { result: 'ok', type: t.ticket_type, holder: who } : { result: 'used', type: t.ticket_type, holder: who };
}
export async function myTickets(env, account) {
  return (await env.DB.prepare(`SELECT public_id, code, ticket_type, status, event_title, event_date, venue, checked_in_at, (SELECT l.public_id FROM listings l WHERE l.id=event_tickets.listing_id) AS lid FROM event_tickets WHERE holder_id=? ORDER BY CASE status WHEN 'valid' THEN 0 ELSE 1 END, id DESC LIMIT 100`).bind(account.id).all()).results
    .map((t) => ({ id: t.public_id, code: t.code, type: t.ticket_type, status: t.status, title: t.event_title, date: t.event_date, venue: t.venue, listingId: t.lid, checkedInAt: t.checked_in_at }));
}

/* ── responses to a Wanted / Swap / project post ── */
export async function responsesFor(env, account, listingPublicId) {
  const l = await env.DB.prepare('SELECT l.id, sp.account_id AS owner FROM listings l JOIN seller_profiles sp ON sp.id=l.seller_id WHERE l.public_id=?').bind(listingPublicId).first(); need(l && l.owner === account.id, 'Listing not found.', 404);
  const rows = (await env.DB.prepare(`SELECT c.public_id, c.last_message_at, c.last_preview, (SELECT m.kind FROM messages m WHERE m.conversation_id=c.id ORDER BY m.id LIMIT 1) AS first_kind, (SELECT m.meta FROM messages m WHERE m.conversation_id=c.id ORDER BY m.id LIMIT 1) AS first_meta,
      COALESCE(sp.name, a.display_name) AS who, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id=c.id AND m.sender_id != ? AND m.id > CASE WHEN c.account_a=? THEN c.a_read ELSE c.b_read END) AS unread
    FROM conversations c JOIN accounts a ON a.id = CASE WHEN c.account_a=? THEN c.account_b ELSE c.account_a END LEFT JOIN seller_profiles sp ON sp.account_id=a.id WHERE c.listing_id=? AND (c.account_a=? OR c.account_b=?) ORDER BY c.last_message_at DESC LIMIT 100`).bind(account.id, account.id, account.id, l.id, account.id, account.id).all()).results;
  return rows.map((r) => ({ conversationId: r.public_id, from: (r.who || 'Member').split(' ')[0], kind: r.first_kind, role: parse(r.first_meta, {}).role || null, preview: r.last_preview, at: r.last_message_at, unread: r.unread }));
}
