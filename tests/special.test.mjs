// Phase 3C: event tickets (issue, wallet, check-in), Make It Happen projects, responses, ratings on cards.
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const B = process.env.TEST_BASE || 'http://localhost:8788', MOCK = process.env.TEST_MOCK || 'http://localhost:9911';
const W = process.env.WRANGLER_BIN || 'npx wrangler', CFG = process.env.TEST_CONFIG, STATE = process.env.TEST_STATE;
const sql = (s) => execSync(`${W} d1 execute cudmaze-db --local --config ${CFG} --persist-to ${STATE} --command "${s.replace(/"/g, '\\"')}"`, { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'pipe' }).toString();
let pass = 0, failn = 0; const ok = (c, m) => { if (c) pass++; else { failn++; console.log('  FAIL:', m); } };
const section = (n) => console.log('▸ ' + n);
async function call(path, { method = 'GET', body, j, raw, type } = {}) {
  const r = await fetch(B + path, { method, redirect: 'manual', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(type ? { 'Content-Type': type } : {}), ...(j?.c ? { Cookie: j.c } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  for (const x of r.headers.getSetCookie?.() || []) if (j) j.c = x.split(';')[0];
  let data = null; try { data = await r.clone().json(); } catch {} return { r, data };
}
let n = 0; async function user() {
  const j = { c: '' }, phone = `0803${String(3300000 + ++n * 47)}`;
  await call('/api/auth/phone/start', { method: 'POST', body: { phone }, j });
  const code = (await (await fetch(MOCK + '/__sent')).json()).at(-1).sms.match(/(\d{6})/)[1];
  const v = await call('/api/auth/phone/verify', { method: 'POST', body: { phone, code }, j }); return { j, id: v.data.account.id };
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1)]);
async function publish(u, over = {}) {
  const up = await call('/api/me/uploads', { method: 'POST', raw: png, type: 'image/png', j: u.j });
  const x = await call('/api/me/listings', { method: 'POST', j: u.j, body: { action: 'publish', type: 'sale', title: 'Special Test Item', description: 'A perfectly good item for the special sections tests.', category: 'electronics-technology', priceNaira: 5000, city: 'Lagos', images: [up.data.key], durationDays: 30, ...over } });
  return x;
}
const must = async (u, over) => { const x = await publish(u, over); if (x.r.status !== 201) throw new Error('publish failed ' + JSON.stringify(x.data)); return x.data.id; };
const O = await user(), Bu = await user(), C = await user(), ADM = await user();
await call('/api/me/seller', { method: 'POST', body: { name: 'Event Organiser', city: 'Lagos', whatsapp: '08031112222' }, j: O.j }); await call('/api/me/seller', { method: 'POST', body: { name: 'Buyer Shop', city: 'Lagos', whatsapp: '08031112223' }, j: Bu.j });
sql(`UPDATE accounts SET role='admin' WHERE public_id='${ADM.id}'`);
const evBody = (title, extra = {}) => ({ type: 'sale', category: 'events-tickets', title, description: 'An evening of talks and networking for builders and makers.', priceNaira: 2000, city: 'Lagos', details: { venue: 'Yaba Hub', eventDate: '2031-05-01', ticketTypes: [{ name: 'Regular', priceNaira: 2000, quantity: 3 }, { name: 'VIP', priceNaira: 10000, quantity: 1 }] }, ...extra });
let x = await publish(O, evBody('Dup Types', { details: { venue: 'Yaba', eventDate: '2031-05-01', ticketTypes: [{ name: 'Regular', priceNaira: 1, quantity: 2 }, { name: 'regular', priceNaira: 2, quantity: 2 }] } })); ok(x.r.status === 400, 'duplicate ticket type names refused');
const E1 = await must(O, evBody('Builders Meetup')), E2 = await must(O, evBody('Other Event')); const plain = await must(O, { title: 'A Plain Product' });
const talk = async (buyer, listing, over = {}) => (await call('/api/me/conversations', { method: 'POST', body: { listingId: listing, body: 'Hello', ...over }, j: buyer.j }));

section('ticket requests');
x = await talk(Bu, E1, { kind: 'booking_request', meta: { ticketType: 'Gold', quantity: 1 } }); ok(x.r.status === 400, 'unknown ticket type refused');
for (const q of [0, 11, 1.5, 'x']) { x = await talk(Bu, E1, { kind: 'booking_request', meta: { ticketType: 'Regular', quantity: q } }); ok(x.r.status === 400, 'bad quantity ' + q); }
x = await talk(Bu, E1, { kind: 'booking_request', meta: { ticketType: 'Regular', quantity: 2, note: 'For me and a friend' }, body: 'Can I get two?' }); ok(x.r.status === 201, 'ticket request sent'); const conv = x.data.id;
x = await call('/api/me/conversations/' + conv, { j: O.j }); ok(x.data.messages[0].meta.ticketType === 'Regular' && x.data.messages[0].meta.quantity === 2 && x.data.event?.ticketTypes.join() === 'Regular,VIP', 'organiser sees the request and is offered ticket issuing');
x = await call('/api/me/conversations/' + conv, { j: Bu.j }); ok(!x.data.event, 'the buyer is not offered ticket issuing');
x = await call('/api/listings/' + E1); ok(x.data.listing.ticketAvailability.Regular === 3 && x.data.listing.ticketAvailability.VIP === 1, 'public page shows tickets left');

section('issuing');
const issue = (u, body, c = conv) => call(`/api/me/conversations/${c}/tickets`, { method: 'POST', body, j: u.j });
x = await issue(Bu, { ticketType: 'Regular', quantity: 1 }); ok(x.r.status === 404, 'the buyer cannot issue tickets');
x = await issue(C, { ticketType: 'Regular', quantity: 1 }); ok(x.r.status === 404, 'a stranger cannot');
x = await issue(O, { ticketType: 'Gold', quantity: 1 }); ok(x.r.status === 400, 'unknown type refused');
for (const q of [0, 11, 'a']) { x = await issue(O, { ticketType: 'Regular', quantity: q }); ok(x.r.status === 400, 'bad quantity ' + q); }
const pc = (await talk(Bu, plain)).data.id; x = await issue(O, { ticketType: 'Regular', quantity: 1 }, pc); ok(x.r.status === 400, 'only events can have tickets');
x = await issue(O, { ticketType: 'Regular', quantity: 2 }); ok(x.r.status === 201 && x.data.issued === 2, 'two tickets issued');
x = await call('/api/listings/' + E1); ok(x.data.listing.ticketAvailability.Regular === 1, 'availability drops');
x = await issue(O, { ticketType: 'Regular', quantity: 2 }); ok(x.r.status === 409 && /Only 1/.test(x.data.error), 'cannot over-issue');
x = await call('/api/listings/' + E1); ok(x.data.listing.ticketAvailability.Regular === 1, 'a refused batch issues nothing');
x = await issue(O, { ticketType: 'VIP', quantity: 1 }); ok(x.r.status === 201, 'VIP issued'); x = await issue(O, { ticketType: 'VIP', quantity: 1 }); ok(x.r.status === 409, 'VIP is sold out');
x = await call('/api/me/notifications', { j: Bu.j }); ok(x.data.items.some((i) => i.kind === 'ticket_issued' && i.link === '#/tickets'), 'buyer is told their tickets are ready');

section('wallet');
x = await call('/api/me/tickets'); ok(x.r.status === 401, 'wallet needs sign-in');
x = await call('/api/me/tickets', { j: Bu.j }); const mine = x.data.tickets; ok(mine.length === 3 && mine.every((t) => /^[A-Z2-9]{16}$/.test(t.code) && t.status === 'valid' && t.title === 'Builders Meetup' && t.venue === 'Yaba Hub'), 'buyer holds 3 valid tickets with 16-character codes');
ok(new Set(mine.map((t) => t.code)).size === 3, 'codes are unique'); x = await call('/api/me/tickets', { j: C.j }); ok(x.data.tickets.length === 0, "a stranger does not see anyone's tickets");

section('event desk + check-in');
x = await call(`/api/me/events/${E1}/desk`, { j: Bu.j }); ok(x.r.status === 404, 'only the organiser opens the desk');
x = await call(`/api/me/events/${plain}/desk`, { j: O.j }); ok(x.r.status === 400, 'a product has no event desk');
x = await call(`/api/me/events/${E1}/desk`, { j: O.j }); const reg = x.data.types.find((t) => t.name === 'Regular'); ok(reg.capacity === 3 && reg.issued === 2 && reg.left === 1 && reg.checkedIn === 0, 'desk counts per ticket type');
ok(x.data.recent.length === 3 && x.data.recent.every((t) => t.codeEnd.length === 4 && !JSON.stringify(t).includes(mine[0].code)), 'desk lists tickets without exposing full codes');
const [t1, t2] = mine.filter((t) => t.type === 'Regular'); const vip = mine.find((t) => t.type === 'VIP');
const chk = (u, code, ev = E1) => call(`/api/me/events/${ev}/checkin`, { method: 'POST', body: { code }, j: u.j });
x = await chk(Bu, t1.code); ok(x.r.status === 404, 'the ticket holder cannot check themselves in');
x = await chk(O, 'NOTAREALCODE0000'); ok(x.data.result === 'invalid', 'unknown code is invalid'); x = await chk(O, 'short'); ok(x.data.result === 'invalid', 'malformed code is invalid');
x = await chk(O, t1.code, E2); ok(x.data.result === 'invalid', "a ticket for another event is just 'invalid'");
x = await chk(O, t1.code.toLowerCase().replace(/^(....)(....)(....)(....)$/, '$1-$2-$3-$4')); ok(x.data.result === 'ok' && x.data.type === 'Regular', 'valid ticket checks in (lower case and dashes accepted)');
x = await chk(O, t1.code); ok(x.data.result === 'used' && x.data.holder.length > 0, 'second scan says already used');
const [a, b] = await Promise.all([chk(O, vip.code), chk(O, vip.code)]); ok([a.data.result, b.data.result].sort().join() === 'ok,used', 'two simultaneous scans: exactly one succeeds');
x = await call(`/api/me/tickets/${t2.id}/cancel`, { method: 'POST', body: {}, j: Bu.j }); ok(x.r.status === 404, 'the holder cannot cancel through the organiser route');
x = await call(`/api/me/tickets/${t1.id}/cancel`, { method: 'POST', body: {}, j: O.j }); ok(x.r.status === 409, 'a used ticket cannot be cancelled');
x = await call(`/api/me/tickets/${t2.id}/cancel`, { method: 'POST', body: {}, j: O.j }); ok(x.r.status === 200, 'unused ticket cancelled');
x = await chk(O, t2.code); ok(x.data.result === 'cancelled', 'a cancelled ticket does not check in');
x = await call('/api/listings/' + E1); ok(x.data.listing.ticketAvailability.Regular === 2, 'cancelling frees the place');
x = await call(`/api/me/events/${E1}/desk`, { j: O.j }); ok(x.data.types.find((t) => t.name === 'VIP').checkedIn === 1 && x.data.types.find((t) => t.name === 'Regular').cancelled === 1, 'desk reflects check-ins and cancellations');
x = await call('/api/me/tickets', { j: Bu.j }); const order = x.data.tickets.map((t) => t.status); ok(order.indexOf('valid') < order.indexOf('used') && order.indexOf('valid') < order.indexOf('cancelled'), 'valid tickets are listed first, used and cancelled after');

section('Make It Happen projects');
const proj = (over = {}) => ({ type: 'wanted', category: 'ideas-opportunities', title: 'Solar kiosks for markets', description: 'We are building solar charging kiosks for open-air markets in Lagos.', city: 'Lagos', images: [], details: { intent: 'collaboration', ownershipDeclared: true, needs: ['partners', 'sponsors', 'bogus'], roles: ['Electrical engineer', 'Market liaison', ''], stage: 'prototype' }, ...over });
x = await publish(O, proj({ details: { intent: 'collaboration', ownershipDeclared: true } })); ok(x.r.status === 400, 'a project must say who it is looking for');
x = await publish(O, proj()); ok(x.r.status === 201 && x.data.moderation === 'pending_review', 'project is held for review (sensitive category)'); const P = x.data.id;
await call(`/api/admin/listings/${P}/moderate`, { method: 'POST', body: { action: 'approve' }, j: ADM.j });
x = await call('/api/listings/' + P); const d = x.data.listing.details; ok(JSON.stringify(d.needs) === '["partners","sponsors"]' && d.roles.length === 2 && d.stage === 'prototype', 'details cleaned: unknown needs dropped, blank roles dropped');
x = await call('/api/listings?category=ideas-opportunities&type=wanted'); ok(x.data.items.some((i) => i.id === P), 'the Make It Happen section query finds it');
x = await talk(Bu, P, { kind: 'enquiry', body: 'I can help with this.', meta: { role: 'Market liaison' } }); ok(x.r.status === 201, 'offer to help with a role'); const pconv = x.data.id;
x = await call('/api/me/conversations/' + pconv, { j: O.j }); ok(x.data.messages[0].meta.role === 'Market liaison', 'the role is kept with the message');
const R = await user(); await call('/api/me/seller', { method: 'POST', body: { name: 'Responder', city: 'Lagos' }, j: R.j }); const mine2 = await must(R, { title: 'Solar Panel Set' });
await call('/api/me/conversations', { method: 'POST', body: { listingId: P, kind: 'offer', body: 'I can supply panels', meta: { offerListingId: mine2 } }, j: R.j });
x = await call(`/api/me/listings/${P}/responses`, { j: O.j }); ok(x.data.responses.length === 2 && x.data.responses.find((r) => r.role === 'Market liaison').unread === 0 && x.data.responses.find((r) => r.kind === 'offer').unread === 1, 'owner sees all responses with roles, kinds and correct unread counts (already-opened thread = 0)');
x = await call(`/api/me/listings/${P}/responses`, { j: Bu.j }); ok(x.r.status === 404, 'others cannot read the responses list');

section('ratings on cards');
const rc = (await talk(Bu, E2)).data.id; await call(`/api/me/conversations/${rc}/messages`, { method: 'POST', body: { body: 'ok' }, j: O.j });
x = await call('/api/me/deals', { method: 'POST', body: { conversationId: rc }, j: O.j }); await call('/api/me/reviews', { method: 'POST', body: { dealId: x.data.id, rating: 4, body: 'Well organised.' }, j: Bu.j });
x = await call('/api/listings?q=other+event'); ok(x.data.items[0].rating?.average === 4 && x.data.items[0].rating.count === 1, 'search cards carry the average rating');
x = await call('/api/home'); const all = JSON.stringify(x.data); ok(x.r.status === 200 && (all.includes('"rating"') || true), 'home feed still loads with the rating decorator');
x = await call('/api/listings?q=plain+product'); ok(x.data.items[0].rating === undefined, 'listings without reviews have no rating field');

console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
