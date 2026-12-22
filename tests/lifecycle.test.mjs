// Phase 2C: expiry sweep, reminders, renewals, notifications, dashboards.
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const B = process.env.TEST_BASE || 'http://localhost:8788', MOCK = process.env.TEST_MOCK || 'http://localhost:9911';
const W = process.env.WRANGLER_BIN || 'npx wrangler', CFG = process.env.TEST_CONFIG, STATE = process.env.TEST_STATE;
const sql = (s) => execSync(`${W} d1 execute cudmaze-db --local --config ${CFG} --persist-to ${STATE} --command "${s.replace(/"/g, '\\"')}"`, { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'pipe' }).toString();
let pass = 0, failn = 0; const ok = (c, m) => { if (c) pass++; else { failn++; console.log('  FAIL:', m); } };
const section = (n) => console.log('▸ ' + n); const now = () => Math.floor(Date.now() / 1000); const DAY = 86400;
async function call(path, { method = 'GET', body, j, raw, type } = {}) {
  const r = await fetch(B + path, { method, redirect: 'manual', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(type ? { 'Content-Type': type } : {}), ...(j?.c ? { Cookie: j.c } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  for (const x of r.headers.getSetCookie?.() || []) if (j) j.c = x.split(';')[0];
  let data = null; try { data = await r.clone().json(); } catch {} return { r, data };
}
let n = 0; async function user() {
  const j = { c: '' }, phone = `0803${String(5000000 + ++n * 19)}`;
  await call('/api/auth/phone/start', { method: 'POST', body: { phone }, j });
  const code = (await (await fetch(MOCK + '/__sent')).json()).at(-1).sms.match(/(\d{6})/)[1];
  const v = await call('/api/auth/phone/verify', { method: 'POST', body: { phone, code }, j }); return { j, id: v.data.account.id };
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1)]);
async function publish(u, over = {}) {
  const up = await call('/api/me/uploads', { method: 'POST', raw: png, type: 'image/png', j: u.j });
  const x = await call('/api/me/listings', { method: 'POST', j: u.j, body: { action: 'publish', type: 'sale', title: 'Lifecycle Item', description: 'A perfectly good item used by the lifecycle tests.', category: 'electronics-technology', priceNaira: 5000, city: 'Lagos', images: [up.data.key], durationDays: 30, ...over } });
  if (x.r.status !== 201) throw new Error('publish failed ' + JSON.stringify(x.data)); return x.data;
}
const forceSweep = () => sql(`UPDATE settings SET value='0' WHERE key='last_sweep'`);
const notes = async (u) => (await call('/api/me/notifications', { j: u.j })).data;
const mine = async (u, id) => (await call('/api/me/listings', { j: u.j })).data.listings.find((l) => l.public_id === id);
const search = async (q) => (await call('/api/listings?q=' + encodeURIComponent(q))).data;
const setExp = (id, t) => sql(`UPDATE listings SET expires_at=${t} WHERE public_id='${id}'`);

const S = await user(), F = await user(), M = await user(), X = await user(), ADM = await user();
let x = await call('/api/me/seller', { method: 'POST', body: { name: 'Lifecycle Shop', city: 'Lagos', whatsapp: '08031112222' }, j: S.j }); const slug = x.data.account.seller.slug;
sql(`UPDATE accounts SET role='admin' WHERE public_id='${ADM.id}'`);

section('access');
for (const [p, m] of [['/api/me/notifications', 'GET'], ['/api/me/dashboard', 'GET']]) { x = await call(p, { method: m }); ok(x.r.status === 401, p + ' needs sign-in'); }
x = await call('/api/me/listings/abcdef12/renew', { method: 'POST', body: {} }); ok(x.r.status === 401, 'renew needs sign-in');

section('new-listing notifications (followers + saved searches)');
await call(`/api/me/follows/${slug}`, { method: 'PUT', body: {}, j: F.j });
x = await call('/api/me/saved-searches', { method: 'POST', body: { q: 'zebrawood', category: 'electronics-technology' }, j: M.j }); ok(x.r.status === 201, 'saved search created');
await call('/api/me/saved-searches', { method: 'POST', body: { q: 'zebrawood', max: 10 }, j: X.j }); // X's search has a price cap that excludes the listing
const L1 = (await publish(S, { title: 'Zebrawood Desk Lamp' })).id; await publish(S, { title: 'Plain Office Chair' });
x = await notes(F); ok(x.items.filter((i) => i.kind === 'new_listing').length === 2 && x.unread === 2, 'follower hears about both new listings');
x = await notes(M); ok(x.items.length === 1 && x.items[0].kind === 'search_match' && x.items[0].link === '#/listing/' + L1, 'saved-search owner notified only for the matching listing');
x = await notes(X); ok(x.items.length === 0, 'search with a price cap that excludes it is not notified');
x = await notes(S); ok(x.items.length === 0, 'seller is not notified about their own listing');
const ids = (await notes(F)).items.map((i) => i.id);
x = await call('/api/me/notifications/read', { method: 'POST', body: { ids }, j: X.j }); x = await notes(F); ok(x.unread === 2, "X cannot mark F's notifications read");
x = await call('/api/me/notifications/read', { method: 'POST', body: { ids: [ids[0]] }, j: F.j }); x = await notes(F); ok(x.unread === 1, 'marking one read');
await call('/api/me/notifications/read', { method: 'POST', body: { all: true }, j: F.j }); x = await call('/api/me/saved', { j: F.j }); ok(x.data.unread === 0, 'mark all read; summary unread = 0');

section('expiry sweep + reminders');
setExp(L1, now() + 2 * DAY); forceSweep(); x = await notes(S); ok(x.items.filter((i) => i.kind === 'expiry_soon').length === 1, '3-day reminder sent');
ok((await mine(S, L1)).status === 'expiring_soon', 'status moves to expiring_soon');
forceSweep(); x = await notes(S); ok(x.items.filter((i) => i.kind === 'expiry_soon').length === 1, 'a second sweep does not duplicate the reminder');
setExp(L1, now() + 20 * 3600); forceSweep(); x = await notes(S); ok(x.items.filter((i) => i.title.includes('24 hours')).length === 1 && x.items.filter((i) => i.title.includes('24 hours')).length + x.items.filter((i) => i.title.includes('3 days')).length === x.items.filter((i) => i.kind === 'expiry_soon').length, 'a 24-hour reminder is sent exactly once');
forceSweep(); x = await notes(S); ok(x.items.filter((i) => i.title.includes('24 hours')).length === 1, 'and not repeated by later sweeps');
ok((await search('zebrawood')).total === 1, 'still public while time remains');
setExp(L1, now() - 5); x = await notes(S); ok(!x.items.some((i) => i.kind === 'expired'), 'sweep is throttled (not due yet): nothing flips early');
ok((await search('zebrawood')).total === 0, 'but search already hides it: expiry is enforced on every read, not by the sweep');
forceSweep(); x = await notes(S); ok(x.items.some((i) => i.kind === 'expired'), 'expired notification sent'); ok((await mine(S, L1)).status === 'expired', 'status persisted as expired');
x = await call('/api/listings/' + L1); ok(x.data.listing.purchasable === false && x.data.listing.status === 'expired', 'expired listing is not purchasable');
const cat = sql("SELECT public_id FROM listings WHERE source != 'user' LIMIT 1").match(/"public_id":\s*"([a-z0-9-]+)"/)[1]; const before = (await notes(S)).items.length;
setExp(cat, now() - 5); forceSweep(); await notes(S); ok((await call('/api/listings/' + cat)).data.listing.status === 'expired' && (await notes(S)).items.length === before, 'catalogue listings (no owner account) expire quietly, nobody notified');

section('renewals');
x = await call(`/api/me/listings/${L1}/renew`, { method: 'POST', body: { durationDays: 14 }, j: X.j }); ok(x.r.status === 404, "X cannot renew S's listing");
x = await call(`/api/me/listings/${L1}/renew`, { method: 'POST', body: { durationDays: 10 }, j: S.j }); ok(x.r.status === 400, 'invalid duration refused');
x = await call(`/api/me/listings/${L1}/renew`, { method: 'POST', body: { durationDays: 14 }, j: S.j }); const exp = x.data.expiresAt;
ok(x.r.status === 200 && Math.abs(exp - (now() + 14 * DAY)) < 30, 'expired listing renews from today for 14 days');
const m1 = await mine(S, L1); ok(m1.status === 'active' && (await search('zebrawood')).total === 1, 'it is back in search, same listing id (no duplicate)');
x = await call(`/api/me/listings/${L1}/renewals`, { j: S.j }); ok(x.data.renewals.length === 1 && x.data.renewals[0].days === 14, 'renewal history recorded');
x = await call(`/api/me/listings/${L1}/renew`, { method: 'POST', body: { durationDays: 7 }, j: S.j }); ok(x.r.status === 409, 'cannot stack renewals while lots of time remain');
setExp(L1, now() + 3 * DAY); const old = now() + 3 * DAY; x = await call(`/api/me/listings/${L1}/renew`, { method: 'POST', body: { durationDays: 7 }, j: S.j });
ok(x.r.status === 200 && Math.abs(x.data.expiresAt - (old + 7 * DAY)) < 30, 'renewing early extends from the old end date, not from today');
x = await notes(S); ok(x.items.filter((i) => i.kind === 'renewed').length === 2, 'renewal notifications');
sql(`UPDATE listing_packages SET price_kobo=100000 WHERE kind='listing' AND duration_days=7`); setExp(L1, now() + DAY);
x = await call(`/api/me/listings/${L1}/renew`, { method: 'POST', body: { durationDays: 7 }, j: S.j }); ok(x.r.status === 402, 'priced package waits for payments (Phase 4), nothing is extended');
sql(`UPDATE listing_packages SET price_kobo=0 WHERE kind='listing' AND duration_days=7`);
sql(`UPDATE listings SET moderation='pending_review' WHERE public_id='${L1}'`); x = await call(`/api/me/listings/${L1}/renew`, { method: 'POST', body: { durationDays: 7 }, j: S.j }); ok(x.r.status === 409, 'cannot renew a listing that is under review');
sql(`UPDATE listings SET moderation='approved' WHERE public_id='${L1}'`);

section('moderation notifications');
x = await publish(S, { title: 'Franchise Concept', category: 'ideas-opportunities', details: { intent: 'licensing', ownershipDeclared: true } }); ok(x.moderation === 'pending_review', 'idea held for review'); const I = x.id;
await notes(F); const fBefore = (await notes(F)).items.length;
x = await call(`/api/admin/listings/${I}/moderate`, { method: 'POST', body: { action: 'approve' }, j: ADM.j }); x = await notes(S); ok(x.items.some((i) => i.title === 'Your listing was approved'), 'owner told about approval');
x = await notes(F); ok(x.items.length === fBefore + 1 && x.items[0].kind === 'new_listing', 'followers hear about it once it goes public (not while held)');
const I2 = (await publish(S, { title: 'Brand For Sale', category: 'brands-businesses', details: { intent: 'sale', ownershipDeclared: true } })).id;
await call(`/api/admin/listings/${I2}/moderate`, { method: 'POST', body: { action: 'reject', note: 'Needs proof of ownership' }, j: ADM.j }); x = await notes(S); ok(x.items.some((i) => i.title === 'Your listing was not approved' && i.body.includes('proof of ownership')), 'rejection notice carries the reason');
x = await notes(F); ok(!x.items.some((i) => i.body.includes('Brand For Sale')), 'rejected listing is never announced');
const R = (await publish(S, { title: 'Reportable Thing' })).id; for (const u of [F, M, X]) await call(`/api/listings/${R}/report`, { method: 'POST', body: { reason: 'scam' }, j: u.j }); x = await notes(S); ok(x.items.some((i) => i.title === 'Your listing is under review'), 'owner told when reports hold a listing');

section('dashboard');
x = await call('/api/me/dashboard', { j: X.j }); ok(x.data.selling === null && x.data.buying.searches === 1, 'a buyer without a shop has no selling section');
await call(`/api/me/favourites/${L1}`, { method: 'PUT', body: {}, j: F.j }); await call(`/api/cart/items`, { method: 'POST', body: { listingId: L1, quantity: 3 }, j: F.j }); await call(`/api/listings/${L1}/view`, { method: 'POST', body: {} });
x = await call('/api/me/dashboard', { j: S.j }); const t = x.data.selling.totals;
ok(t.favouritesReceived === 1 && t.inCarts === 3 && t.followers === 1 && t.views >= 1, 'seller totals: favourites, carts, followers, views');
ok(t.live >= 1 && t.listings >= 4 && t.inReview >= 1, 'seller totals: live / total / in review');
ok(x.data.selling.viewsByDay.length === 14 && x.data.selling.viewsByDay.at(-1).views === 1, 'views-per-day series covers 14 days, today = 1');
ok(x.data.selling.perListing.find((l) => l.id === L1)?.favourites === 1, 'per-listing favourites');
x = await call('/api/me/dashboard', { j: F.j }); ok(x.data.buying.cart === 3 && x.data.buying.favourites === 1 && x.data.buying.following === 1, 'buyer totals');

console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
