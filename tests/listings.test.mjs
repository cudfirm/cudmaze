// Phase 2A: listing creation/management, uploads, ownership, moderation, reports. Runs with providers mocked + local R2 (see run.mjs).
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
let n = 0; async function user(name) {
  const j = { c: '' }, phone = `0803${String(1000000 + ++n * 7)}`;
  await call('/api/auth/phone/start', { method: 'POST', body: { phone }, j });
  const sent = await (await fetch(MOCK + '/__sent')).json(); const code = sent.at(-1).sms.match(/(\d{6})/)[1];
  const v = await call('/api/auth/phone/verify', { method: 'POST', body: { phone, code }, j }); if (!v.data?.ok) throw new Error('login failed ' + name);
  return { j, id: v.data.account.id, phone };
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1)]);
const upload = async (u) => (await call('/api/me/uploads', { method: 'POST', raw: png, type: 'image/png', j: u.j }));
const goodBody = (img, o = {}) => ({ action: 'publish', type: 'sale', title: 'Test Laptop Stand', description: 'Sturdy aluminium laptop stand, barely used, folds flat.', category: 'electronics-technology', priceNaira: 12500, city: 'Lagos', images: [img], durationDays: 7, ...o });
const search = async (q) => (await call('/api/listings?q=' + encodeURIComponent(q))).data;

section('access control');
let x = await call('/api/me/listings'); ok(x.r.status === 401, 'listings need sign-in');
const A = await user('A'), Bu = await user('B'), C = await user('C'), D = await user('D'), ADM = await user('ADMIN');
x = await call('/api/me/listings', { method: 'POST', body: goodBody('x'), j: A.j }); ok(x.r.status === 409, 'no seller profile -> 409: ' + x.r.status);
x = await upload(A); ok(x.r.status === 409, 'upload needs seller profile');
for (const [u, nm] of [[A, 'Alpha Gadgets'], [Bu, 'Beta Stores'], [C, 'Gamma'], [D, 'Delta']]) { x = await call('/api/me/seller', { method: 'POST', body: { name: nm, city: 'Lagos', whatsapp: '08031112222' }, j: u.j }); ok(x.r.status === 201, 'seller created ' + nm); }
sql(`UPDATE accounts SET role='admin' WHERE public_id='${ADM.id}'`);

section('uploads');
x = await upload(A); ok(x.r.status === 201 && /^listings\/\d+\/[a-z0-9]+\.png$/.test(x.data.key), 'png accepted: ' + x.r.status); const k1 = x.data.key;
x = await call('/api/me/uploads', { method: 'POST', raw: 'not an image at all', type: 'image/png', j: A.j }); ok(x.r.status === 415, 'type is sniffed from bytes, header ignored: ' + x.r.status);
x = await call('/api/me/uploads', { method: 'POST', raw: new Uint8Array(5 * 1024 * 1024 + 10), type: 'image/png', j: A.j }); ok(x.r.status === 413, 'oversize rejected: ' + x.r.status);
x = await call('/api/me/uploads', { method: 'POST', raw: png, type: 'image/png' }); ok(x.r.status === 401, 'anonymous upload rejected');
x = await fetch(B + '/api/media/' + k1); ok(x.status === 200 && x.headers.get('content-type') === 'image/png' && x.headers.get('x-content-type-options') === 'nosniff', 'R2 image served with safe headers');

section('drafts and publishing');
x = await call('/api/me/listings', { method: 'POST', body: { action: 'draft', type: 'sale', title: 'Draft thing', category: 'home-living' }, j: A.j }); ok(x.r.status === 201 && x.data.status === 'draft', 'draft saved'); const draft = x.data.id;
x = await call('/api/listings/' + draft); ok(x.r.status === 404, 'draft invisible to guests');
x = await call('/api/listings/' + draft, { j: Bu.j }); ok(x.r.status === 404, 'draft invisible to other users');
x = await call('/api/me/listings/' + draft, { j: A.j }); ok(x.data.listing.title === 'Draft thing', 'owner can load draft');
for (const [bad, why] of [[{ priceNaira: 0 }, 'zero price'], [{ priceNaira: -5 }, 'negative price'], [{ title: 'ab' }, 'short title'], [{ description: 'short' }, 'short description'], [{ durationDays: 10 }, 'bad duration'], [{ category: 'nope' }, 'unknown category'], [{ city: '' }, 'no city'], [{ images: [] }, 'no photo'], [{ images: ['listings/1/forged.png'] }, 'forged image key'], [{ type: 'weird' }, 'bad type']]) {
  x = await call('/api/me/listings', { method: 'POST', body: goodBody(k1, bad), j: A.j }); ok(x.r.status === 400, 'rejects ' + why + ': ' + x.r.status);
}
x = await call('/api/me/listings', { method: 'POST', body: goodBody(k1, { type: 'rent', priceUnit: 'day', details: { minDuration: 5, maxDuration: 2, returnConditions: 'Return clean and undamaged' } }), j: A.j }); ok(x.r.status === 400, 'rental min>max rejected');
x = await call('/api/me/listings', { method: 'POST', body: goodBody(k1), j: Bu.j }); ok(x.r.status === 400, "cannot attach someone else's upload");
const before = (await search('laptop stand')).total;
x = await call('/api/me/listings', { method: 'POST', body: goodBody(k1), j: A.j }); ok(x.r.status === 201 && x.data.status === 'active' && x.data.moderation === 'approved', 'publish -> active'); const L = x.data.id;
const dt = x.data.expiresAt - Math.floor(Date.now() / 1000); ok(dt > 7 * 86400 - 60 && dt <= 7 * 86400, '7-day expiry set by server: ' + dt);
ok((await search('laptop stand')).total === before + 1, 'published listing is searchable');
x = await call('/api/listings/' + L); ok(x.data.listing.purchasable === true && x.data.listing.images[0].url === '/api/media/' + k1 && x.data.listing.contact.whatsapp === '2348031112222', 'detail: purchasable, R2 image, seller WhatsApp');

section('ownership');
x = await call('/api/me/listings/' + L, { j: Bu.j }); ok(x.r.status === 404, "B cannot read A's listing via owner API");
x = await call('/api/me/listings/' + L, { method: 'PUT', body: goodBody(k1, { title: 'Hijacked' }), j: Bu.j }); ok(x.r.status === 404, 'B cannot edit');
x = await call('/api/me/listings/' + L, { method: 'DELETE', body: {}, j: Bu.j }); ok(x.r.status === 404, 'B cannot delete');
x = await call('/api/me/listings/' + L, { method: 'PUT', body: goodBody(k1, { title: 'Test Laptop Stand Pro', type: 'rent', category: 'home-living', priceNaira: 15000 }), j: A.j });
ok(x.r.status === 200, 'owner edit ok'); x = await call('/api/listings/' + L); ok(x.data.listing.title === 'Test Laptop Stand Pro' && x.data.listing.type === 'sale' && x.data.listing.category.slug === 'electronics-technology', 'type/category locked after publishing');
x = await call('/api/me/listings', { j: A.j }); ok(x.data.listings.some((l) => l.public_id === L) && !x.data.listings.some((l) => l.title === 'Hijacked'), 'my listings');

section('moderation: sensitive + filter');
const idea = { type: 'sale', category: 'ideas-opportunities', title: 'Solar kiosk franchise concept', description: 'A franchise model for solar charging kiosks across Lagos markets.', priceNaira: 500000, city: 'Lagos', images: [k1], details: { intent: 'licensing' } };
x = await call('/api/me/listings', { method: 'POST', body: { ...idea, action: 'publish' }, j: A.j }); ok(x.r.status === 400 && /own/.test(x.data.error), 'idea needs ownership declaration');
x = await upload(A); const k2 = x.data.key;
x = await call('/api/me/listings', { method: 'POST', body: { ...idea, images: [k2], action: 'publish', details: { intent: 'licensing', ownershipDeclared: true } }, j: A.j }); ok(x.data.moderation === 'pending_review', 'sensitive category held for review'); const I = x.data.id;
ok((await search('solar kiosk')).total === 0, 'held listing not in public search'); x = await call('/api/listings/' + I); ok(x.r.status === 404, 'held listing not public');
x = await call('/api/listings/' + I, { j: A.j }); ok(x.r.status === 200 && x.data.listing.moderation.state === 'pending_review', 'owner sees held listing');
x = await call('/api/admin/queue', { j: Bu.j }); ok(x.r.status === 404, 'members get 404 on admin area');
x = await call('/api/admin/queue', { j: ADM.j }); ok(x.data.held.some((h) => h.public_id === I), 'admin queue lists it');
x = await call(`/api/admin/listings/${I}/moderate`, { method: 'POST', body: { action: 'reject' }, j: ADM.j }); ok(x.r.status === 400, 'reject requires a note');
x = await call(`/api/admin/listings/${I}/moderate`, { method: 'POST', body: { action: 'approve' }, j: Bu.j }); ok(x.r.status === 404, 'member cannot moderate');
x = await call(`/api/admin/listings/${I}/moderate`, { method: 'POST', body: { action: 'approve' }, j: ADM.j }); ok(x.data.ok, 'admin approves'); ok((await search('solar kiosk')).total === 1, 'approved idea is public');
x = await upload(A); const k3 = x.data.key;
x = await call('/api/me/listings', { method: 'POST', body: goodBody(k3, { title: 'Hacked facebook account login', description: 'Selling a hacked account with full access and login details.' }), j: A.j }); ok(x.data.moderation === 'pending_review', 'content filter holds risky listing');
x = await call(`/api/admin/listings/${x.data.id}/moderate`, { method: 'POST', body: { action: 'reject', note: 'Not allowed' }, j: ADM.j }); ok(x.data.ok, 'admin rejects with note');

section('reports');
x = await call(`/api/listings/${L}/report`, { method: 'POST', body: { reason: 'scam' } }); ok(x.r.status === 401, 'guests cannot report');
x = await call(`/api/listings/${L}/report`, { method: 'POST', body: { reason: 'scam' }, j: A.j }); ok(x.r.status === 400, 'cannot report own listing');
x = await call(`/api/listings/${L}/report`, { method: 'POST', body: { reason: 'bogus' }, j: Bu.j }); ok(x.r.status === 400, 'bad reason rejected');
x = await call(`/api/listings/${L}/report`, { method: 'POST', body: { reason: 'scam' }, j: Bu.j }); ok(x.data.reported, 'report accepted');
x = await call(`/api/listings/${L}/report`, { method: 'POST', body: { reason: 'scam' }, j: Bu.j }); ok(x.data.duplicate, 'duplicate report ignored');
ok((await search('laptop stand pro')).total === 1, '1 report does not hide listing');
await call(`/api/listings/${L}/report`, { method: 'POST', body: { reason: 'misleading' }, j: C.j }); await call(`/api/listings/${L}/report`, { method: 'POST', body: { reason: 'other' }, j: D.j });
ok((await search('laptop stand pro')).total === 0, '3 independent reports hold the listing for review');
x = await call('/api/admin/queue', { j: ADM.j }); ok(x.data.held.some((h) => h.public_id === L) && x.data.reports.filter((r) => r.public_id === L).length === 3, 'admin sees held listing + 3 reports');
x = await call(`/api/admin/listings/${L}/moderate`, { method: 'POST', body: { action: 'approve' }, j: ADM.j }); ok((await search('laptop stand pro')).total === 1, 'admin approval restores it and clears reports');
const E = await user('E'); await call('/api/me/seller', { method: 'POST', body: { name: 'Echo', city: 'Lagos' }, j: E.j });
for (const u of [Bu, C, D]) await call(`/api/listings/${L}/report`, { method: 'POST', body: { reason: 'other' }, j: u.j });
ok((await search('laptop stand pro')).total === 1, 'admin-approved listing cannot be brigaded off');

section('expiry, archive, delete');
sql(`UPDATE listings SET expires_at=${Math.floor(Date.now() / 1000) - 5} WHERE public_id='${L}'`);
ok((await search('laptop stand pro')).total === 0, 'expired listing leaves search'); x = await call('/api/listings/' + L); ok(x.data.listing.purchasable === false && x.data.listing.status === 'expired' && x.data.listing.contact.whatsapp === null, 'expired: not purchasable, no contact');
x = await call('/api/me/listings/' + L, { method: 'DELETE', body: {}, j: A.j }); ok(x.data.archived, 'live listing is archived, not deleted');
x = await call('/api/me/listings', { j: A.j }); ok(x.data.listings.find((l) => l.public_id === L)?.status === 'archived', 'history retained in my listings');
x = await call('/api/me/listings/' + L, { method: 'PUT', body: goodBody(k1), j: A.j }); ok(x.r.status === 409, 'archived cannot be edited');
x = await call('/api/me/listings/' + draft, { method: 'DELETE', body: {}, j: A.j }); ok(x.data.deleted, 'draft deleted'); x = await call('/api/me/listings/' + draft, { j: A.j }); ok(x.r.status === 404, 'draft gone');

section('type-specific');
x = await upload(A); const k4 = x.data.key;
x = await call('/api/me/listings', { method: 'POST', body: { action: 'publish', type: 'sale', category: 'events-tickets', title: 'Lagos Tech Meetup', description: 'An evening of talks and networking for builders.', priceNaira: 2000, city: 'Lagos', images: [k4], details: { venue: 'Yaba Hub', eventDate: '2020-01-01', ticketTypes: [{ name: 'Regular', priceNaira: 2000, quantity: 50 }] } }, j: A.j }); ok(x.r.status === 400, 'past event date rejected');
x = await call('/api/me/listings', { method: 'POST', body: { action: 'publish', type: 'sale', category: 'events-tickets', title: 'Lagos Tech Meetup', description: 'An evening of talks and networking for builders.', priceNaira: 2000, city: 'Lagos', images: [k4], details: { venue: 'Yaba Hub', eventDate: '2031-05-01', ticketTypes: [{ name: 'Regular', priceNaira: 2000, quantity: 50 }] } }, j: A.j }); ok(x.r.status === 201, 'valid event published');
x = await call('/api/listings/' + x.data.id); ok(x.data.listing.details.ticketTypes[0].quantity === 50 && x.data.listing.details.venue === 'Yaba Hub', 'event details stored');
x = await call('/api/me/listings', { method: 'POST', body: { action: 'publish', type: 'wanted', category: 'services-skills', title: 'Need a wedding photographer', description: 'Looking for a photographer for a June wedding in Lagos.', city: 'Lagos', images: [], details: { budgetNaira: 150000 } }, j: A.j }); ok(x.r.status === 201, 'wanted listing needs no price or photo');

console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
