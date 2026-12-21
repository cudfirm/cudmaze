// Phase 2B: favourites, collections, cart (guest quote + account cart + merge), follows, saved searches.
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
  const j = { c: '' }, phone = `0803${String(3000000 + ++n * 13)}`;
  await call('/api/auth/phone/start', { method: 'POST', body: { phone }, j });
  const code = (await (await fetch(MOCK + '/__sent')).json()).at(-1).sms.match(/(\d{6})/)[1];
  const v = await call('/api/auth/phone/verify', { method: 'POST', body: { phone, code }, j }); if (!v.data?.ok) throw new Error('login failed'); return { j, id: v.data.account.id };
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1)]);
async function publish(u, over = {}) {
  const up = await call('/api/me/uploads', { method: 'POST', raw: png, type: 'image/png', j: u.j });
  const x = await call('/api/me/listings', { method: 'POST', j: u.j, body: { action: 'publish', type: 'sale', title: 'Buyer Test Item', description: 'A perfectly good item for the buyer tests to use.', category: 'electronics-technology', priceNaira: 5000, city: 'Lagos', images: [up.data.key], durationDays: 30, ...over } });
  if (x.r.status !== 201) throw new Error('publish failed ' + JSON.stringify(x.data)); return x.data.id;
}
const A = (await user()), Bu = await user(), C = await user();
let x = await call('/api/me/seller', { method: 'POST', body: { name: 'Seller One', city: 'Lagos', whatsapp: '08031112222' }, j: A.j }); const slug = x.data.account.seller.slug;
const L1 = await publish(A), L2 = await publish(A, { title: 'Starting Price Item', priceUnit: 'from' }), L3 = await publish(A, { title: 'Bike For Rent', type: 'rent', priceUnit: 'day', details: { returnConditions: 'Return it clean and on time' } }), L4 = await publish(A, { title: 'Sized Shirt' });
sql(`UPDATE listings SET variations='[{"name":"Size","options":["S","M"]}]' WHERE public_id='${L4}'`);

section('favourites');
x = await call('/api/me/favourites'); ok(x.r.status === 401, 'guests have no server favourites');
x = await call(`/api/me/favourites/${L1}`, { method: 'PUT', body: {}, j: Bu.j }); ok(x.data.saved === true, 'favourite added');
await call(`/api/me/favourites/${L1}`, { method: 'PUT', body: {}, j: Bu.j }); x = await call('/api/me/favourites', { j: Bu.j }); ok(x.data.items.length === 1 && x.data.items[0].id === L1, 'adding twice is harmless');
x = await call('/api/me/saved', { j: Bu.j }); ok(x.data.favourites.includes(L1) && x.data.cartCount === 0, 'summary lists favourite ids');
x = await call('/api/me/favourites/nonexistent-id', { method: 'PUT', body: {}, j: Bu.j }); ok(x.r.status === 404, 'unknown listing 404');
x = await call('/api/me/favourites', { j: C.j }); ok(x.data.items.length === 0, "C does not see B's favourites");
x = await call('/api/me/favourites/merge', { method: 'POST', body: { ids: [L2, L3, 'bogus id!', 'x'] }, j: Bu.j }); ok(x.data.merged === 2, 'guest favourites merge (invalid ids skipped): ' + x.data.merged);
sql(`UPDATE listings SET expires_at=1 WHERE public_id='${L2}'`); x = await call('/api/me/favourites', { j: Bu.j }); ok(x.data.items.find((i) => i.id === L2)?.status === 'expired', 'expired favourite stays visible, flagged expired');
x = await call(`/api/me/favourites/${L2}`, { method: 'PUT', body: {}, j: C.j }); ok(x.r.status === 404, 'cannot newly save an expired listing');
sql(`UPDATE listings SET moderation='pending_review' WHERE public_id='${L3}'`); x = await call('/api/me/favourites', { j: Bu.j }); ok(!x.data.items.some((i) => i.id === L3), 'held listings vanish from favourites');
sql(`UPDATE listings SET moderation='approved' WHERE public_id='${L3}'`);
x = await call(`/api/me/favourites/${L1}`, { method: 'DELETE', body: {}, j: Bu.j }); x = await call('/api/me/favourites', { j: Bu.j }); ok(!x.data.items.some((i) => i.id === L1), 'favourite removed');

section('collections');
x = await call('/api/me/collections', { method: 'POST', body: { name: ' ' }, j: Bu.j }); ok(x.r.status === 400, 'name required');
x = await call('/api/me/collections', { method: 'POST', body: { name: 'Gift ideas', description: 'For December' }, j: Bu.j }); ok(x.r.status === 201, 'collection created'); const col = x.data.id;
x = await call(`/api/me/collections/${col}/items/${L1}`, { method: 'PUT', body: {}, j: Bu.j }); ok(x.data.added, 'listing added');
x = await call(`/api/me/collections/${col}/items/nonexistent-id`, { method: 'PUT', body: {}, j: Bu.j }); ok(x.r.status === 404, 'unknown listing 404');
x = await call(`/api/me/collections/${col}/items/${L1}`, { method: 'PUT', body: {}, j: C.j }); ok(x.r.status === 404, "C cannot add to B's collection");
x = await call(`/api/me/collections/${col}`, { method: 'PUT', body: { name: 'Hijack' }, j: C.j }); ok(x.r.status === 404, "C cannot rename B's collection");
x = await call(`/api/me/collections/${col}`, { method: 'DELETE', body: {}, j: C.j }); ok(x.r.status === 404, "C cannot delete B's collection");
x = await call(`/api/collections/${col}`); ok(x.r.status === 404, 'private collection looks missing to guests');
x = await call(`/api/collections/${col}`, { j: C.j }); ok(x.r.status === 404, 'private collection looks missing to other users');
x = await call(`/api/collections/${col}`, { j: Bu.j }); ok(x.data.collection.isOwner && x.data.collection.items.length === 1, 'owner sees it');
x = await call(`/api/me/collections/${col}`, { method: 'PUT', body: { name: 'Gift ideas', isPublic: true }, j: Bu.j }); ok(x.r.status === 200, 'made public');
x = await call(`/api/collections/${col}`); ok(x.r.status === 200 && x.data.collection.items[0].id === L1 && !x.data.collection.isOwner && !JSON.stringify(x.data).includes('@'), 'public collection readable by guests, no email leaked');
x = await call(`/api/me/collections/for/${L1}`, { j: Bu.j }); ok(x.data.collections.find((c) => c.id === col)?.has === true, 'picker knows which collections hold the listing');
sql(`UPDATE listings SET status='archived' WHERE public_id='${L1}'`); x = await call(`/api/collections/${col}`); ok(x.data.collection.items.length === 0, 'archived listing disappears from public collection');
sql(`UPDATE listings SET status='active' WHERE public_id='${L1}'`);
x = await call(`/api/me/collections/${col}/items/${L1}`, { method: 'DELETE', body: {}, j: Bu.j }); x = await call('/api/me/collections', { j: Bu.j }); ok(x.data.collections[0].count === 0, 'listing removed');
for (let i = 0; i < 19; i++) await call('/api/me/collections', { method: 'POST', body: { name: 'C' + i }, j: Bu.j }); x = await call('/api/me/collections', { method: 'POST', body: { name: 'One too many' }, j: Bu.j }); ok(x.r.status === 429, '20 collection limit');
x = await call(`/api/me/collections/${col}`, { method: 'DELETE', body: {}, j: Bu.j }); x = await call(`/api/collections/${col}`); ok(x.r.status === 404, 'deleted collection is gone');

section('cart: guest quote');
x = await call('/api/cart/quote', { method: 'POST', body: { items: [{ listingId: L1, quantity: 2 }] } }); ok(x.data.totalKobo === 1_000_000 && x.data.itemCount === 2 && x.data.groups[0].seller.whatsapp === '2348031112222', 'priced by the server: 2 x ₦5,000');
x = await call('/api/cart/quote', { method: 'POST', body: { items: [{ listingId: L1, quantity: 1, price: 1, unitKobo: 1 }] } }); ok(x.data.totalKobo === 500_000, 'client-supplied prices are ignored');
x = await call('/api/cart/quote', { method: 'POST', body: { items: [{ listingId: L3, quantity: 1 }, { listingId: L2, quantity: 1 }, { listingId: 'does-not-exist', quantity: 1 }, { listingId: L1, quantity: 0 }, { listingId: L1, quantity: 100 }] } });
const states = x.data.groups.flatMap((g) => g.lines.map((l) => l.state)).sort(); ok(JSON.stringify(states) === JSON.stringify(['expired', 'not_for_cart', 'unavailable']) && x.data.totalKobo === 0, 'rental/expired/unknown flagged, bad quantities dropped, none counted: ' + states);

section('cart: account');
x = await call('/api/cart'); ok(x.r.status === 401, 'cart needs sign-in');
x = await call('/api/cart/items', { method: 'POST', body: { listingId: L1, quantity: 1 }, j: A.j }); ok(x.r.status === 400, 'cannot buy your own listing');
x = await call('/api/cart/items', { method: 'POST', body: { listingId: L1, quantity: 2 }, j: Bu.j }); ok(x.r.status === 201 && x.data.count === 2, 'added 2');
x = await call('/api/cart/items', { method: 'POST', body: { listingId: L1, quantity: 1 }, j: Bu.j }); ok(x.data.count === 3, 'same line accumulates');
x = await call('/api/cart/items', { method: 'POST', body: { listingId: L3, quantity: 1 }, j: Bu.j }); ok(x.r.status === 400, 'rentals cannot go in the cart');
x = await call('/api/cart/items', { method: 'POST', body: { listingId: L2, quantity: 1 }, j: Bu.j }); ok(x.r.status === 404, 'expired listing cannot be added');
const L5 = await publish(A, { title: 'Quote Only Item', priceUnit: 'from' }); x = await call('/api/cart/items', { method: 'POST', body: { listingId: L5, quantity: 1 }, j: Bu.j }); ok(x.r.status === 400, 'non-fixed price refused');
for (const [q, why] of [[0, 'zero'], [100, '100'], [1.5, 'fraction'], ['abc', 'text']]) { x = await call('/api/cart/items', { method: 'POST', body: { listingId: L1, quantity: q }, j: Bu.j }); ok(x.r.status === 400, 'bad quantity ' + why); }
x = await call('/api/cart/items', { method: 'POST', body: { listingId: L4, quantity: 1 }, j: Bu.j }); ok(x.r.status === 400 && /Size/.test(x.data.error), 'variation required');
x = await call('/api/cart/items', { method: 'POST', body: { listingId: L4, quantity: 1, options: { Size: 'XXL' } }, j: Bu.j }); ok(x.r.status === 400, 'invalid variation refused');
await call('/api/cart/items', { method: 'POST', body: { listingId: L4, quantity: 1, options: { Size: 'M' } }, j: Bu.j }); await call('/api/cart/items', { method: 'POST', body: { listingId: L4, quantity: 1, options: { Size: 'S' } }, j: Bu.j });
x = await call('/api/cart', { j: Bu.j }); const lines = x.data.groups.flatMap((g) => g.lines); ok(lines.length === 3 && x.data.totalKobo === 3 * 500_000 + 2 * 500_000 && x.data.itemCount === 5 && x.data.groups.length === 1, 'cart totals: 3 lines, one seller group, ₦25,000');
ok(lines.some((l) => l.variation === 'Size: M') && lines.some((l) => l.variation === 'Size: S'), 'variations kept as separate lines');
x = await call('/api/cart', { j: C.j }); ok(x.data.itemCount === 0, "C's cart is separate");
const line1 = lines.find((l) => l.listingId === L1).lineId;
x = await call(`/api/cart/items/${line1}`, { method: 'PUT', body: { quantity: 5 }, j: C.j }); ok(x.r.status === 404, "C cannot edit B's line");
x = await call(`/api/cart/items/${line1}`, { method: 'DELETE', body: {}, j: C.j }); x = await call('/api/cart', { j: Bu.j }); ok(x.data.itemCount === 5, "C cannot delete B's line");
x = await call(`/api/cart/items/${line1}`, { method: 'PUT', body: { quantity: 99 }, j: Bu.j }); await call('/api/cart/items', { method: 'POST', body: { listingId: L1, quantity: 5 }, j: Bu.j }); x = await call('/api/cart', { j: Bu.j }); ok(x.data.groups[0].lines.find((l) => l.listingId === L1).quantity === 99, 'quantity capped at 99');
sql(`UPDATE listings SET expires_at=1 WHERE public_id='${L1}'`); x = await call('/api/cart', { j: Bu.j }); const el = x.data.groups.flatMap((g) => g.lines).find((l) => l.listingId === L1); ok(el.state === 'expired' && el.lineKobo === 0 && x.data.totalKobo === 2 * 500_000, 'expired line flagged and excluded from total');
sql(`UPDATE listings SET expires_at=4102444800 WHERE public_id='${L1}'`);
x = await call(`/api/cart/items/${line1}`, { method: 'PUT', body: { quantity: 0 }, j: Bu.j }); x = await call('/api/cart', { j: Bu.j }); ok(!x.data.groups.flatMap((g) => g.lines).some((l) => l.listingId === L1), 'quantity 0 removes');
x = await call('/api/cart/merge', { method: 'POST', body: { items: [{ listingId: L1, quantity: 2 }, { listingId: L3, quantity: 1 }, { listingId: 'nope', quantity: 1 }, { listingId: L4, quantity: 1, options: { Size: 'M' } }] }, j: C.j }); ok(x.data.merged === 2, 'guest cart merge keeps only valid lines: ' + x.data.merged);

section('follows');
x = await call('/api/me/follows'); ok(x.r.status === 401, 'guests cannot follow');
x = await call(`/api/me/follows/${slug}`, { method: 'PUT', body: {}, j: A.j }); ok(x.r.status === 400, 'cannot follow yourself');
x = await call('/api/me/follows/no-such-seller', { method: 'PUT', body: {}, j: Bu.j }); ok(x.r.status === 404, 'unknown seller 404');
x = await call(`/api/me/follows/${slug}`, { method: 'PUT', body: {}, j: Bu.j }); ok(x.data.following, 'followed'); await call(`/api/me/follows/${slug}`, { method: 'PUT', body: {}, j: C.j });
x = await call('/api/me/follows', { j: Bu.j }); ok(x.data.sellers.length === 1 && x.data.sellers[0].slug === slug && x.data.sellers[0].liveListings >= 3, 'following list with live count');
x = await call('/api/sellers/' + slug); ok(x.data.seller.followers === 2, 'follower count on seller page');
x = await call(`/api/me/follows/${slug}`, { method: 'DELETE', body: {}, j: Bu.j }); x = await call('/api/me/saved', { j: Bu.j }); ok(!x.data.follows.includes(slug), 'unfollowed');

section('saved searches');
x = await call('/api/me/saved-searches'); ok(x.r.status === 401, 'needs sign-in');
x = await call('/api/me/saved-searches', { method: 'POST', body: {}, j: Bu.j }); ok(x.r.status === 400, 'empty search refused');
x = await call('/api/me/saved-searches', { method: 'POST', body: { q: 'laptop', category: 'nonsense' }, j: Bu.j }); ok(x.r.status === 400, 'unknown category refused');
x = await call('/api/me/saved-searches', { method: 'POST', body: { q: 'laptop', category: 'electronics-technology', type: 'sale,bogus', min: 1000, sort: 'price_asc', evil: '<script>' }, j: Bu.j }); ok(x.r.status === 201, 'saved'); const ss = x.data.id;
x = await call('/api/me/saved-searches', { method: 'POST', body: { q: 'laptop', category: 'electronics-technology', type: 'sale', min: 1000, sort: 'price_asc' }, j: Bu.j }); ok(x.data.duplicate && x.data.id === ss, 'identical search is not saved twice');
x = await call('/api/me/saved-searches', { j: Bu.j }); ok(x.data.searches.length === 1 && x.data.searches[0].params.type === 'sale' && !('evil' in x.data.searches[0].params), 'only known filters kept');
x = await call(`/api/me/saved-searches/${ss}`, { method: 'DELETE', body: {}, j: C.j }); x = await call('/api/me/saved-searches', { j: Bu.j }); ok(x.data.searches.length === 1, "C cannot delete B's search");
for (let i = 0; i < 19; i++) await call('/api/me/saved-searches', { method: 'POST', body: { q: 'term' + i }, j: Bu.j }); x = await call('/api/me/saved-searches', { method: 'POST', body: { q: 'one too many' }, j: Bu.j }); ok(x.r.status === 429, '20 saved-search limit');
x = await call(`/api/me/saved-searches/${ss}`, { method: 'DELETE', body: {}, j: Bu.j }); x = await call('/api/me/saved-searches', { j: Bu.j }); ok(!x.data.searches.some((s) => s.id === ss), 'owner can delete');

console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
