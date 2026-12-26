// Phase 3B: confirmed deals, reviews, seller replies, reports, staff moderation, public ratings.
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
  const j = { c: '' }, phone = `0803${String(1100000 + ++n * 37)}`;
  await call('/api/auth/phone/start', { method: 'POST', body: { phone }, j });
  const code = (await (await fetch(MOCK + '/__sent')).json()).at(-1).sms.match(/(\d{6})/)[1];
  const v = await call('/api/auth/phone/verify', { method: 'POST', body: { phone, code }, j }); return { j, id: v.data.account.id };
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1)]);
async function publish(u, over = {}) {
  const up = await call('/api/me/uploads', { method: 'POST', raw: png, type: 'image/png', j: u.j });
  const x = await call('/api/me/listings', { method: 'POST', j: u.j, body: { action: 'publish', type: 'sale', title: 'Review Test Item', description: 'A perfectly good item for the review tests to use.', category: 'electronics-technology', priceNaira: 5000, city: 'Lagos', images: [up.data.key], durationDays: 30, ...over } });
  if (x.r.status !== 201) throw new Error('publish failed ' + JSON.stringify(x.data)); return x.data.id;
}
const S = await user(), Bu = await user(), D = await user(), C = await user(), ADM = await user();
let x = await call('/api/me/seller', { method: 'POST', body: { name: 'Review Shop', city: 'Lagos', whatsapp: '08031112222' }, j: S.j }); const slug = x.data.account.seller.slug;
sql(`UPDATE accounts SET role='admin' WHERE public_id='${ADM.id}'`);
const L = await publish(S), L2 = await publish(S, { title: 'Second Review Item' });
const talk = async (buyer, listing, withReply = true) => { const c = (await call('/api/me/conversations', { method: 'POST', body: { listingId: listing, body: 'Is it available?' }, j: buyer.j })).data.id; if (withReply) await call(`/api/me/conversations/${c}/messages`, { method: 'POST', body: { body: 'Yes it is' }, j: S.j }); return c; };

section('confirming a deal');
x = await call('/api/me/deals', { method: 'POST', body: { conversationId: 'abcdef12' } }); ok(x.r.status === 401, 'guests cannot');
const c1 = await talk(Bu, L, false);
x = await call('/api/me/deals', { method: 'POST', body: { conversationId: c1 }, j: S.j }); ok(x.r.status === 400, 'cannot confirm before both people have written');
x = await call('/api/me/conversations/' + c1, { j: S.j }); ok(x.data.canConfirmDeal === false, 'thread does not offer the button yet');
await call(`/api/me/conversations/${c1}/messages`, { method: 'POST', body: { body: 'Yes it is' }, j: S.j });
x = await call('/api/me/conversations/' + c1, { j: S.j }); ok(x.data.canConfirmDeal === true && x.data.deal === null, 'seller is offered "mark as completed" once both spoke');
x = await call('/api/me/conversations/' + c1, { j: Bu.j }); ok(x.data.canConfirmDeal === false, 'buyer is never offered it');
x = await call('/api/me/deals', { method: 'POST', body: { conversationId: c1 }, j: Bu.j }); ok(x.r.status === 403, 'the buyer cannot confirm their own deal');
x = await call('/api/me/deals', { method: 'POST', body: { conversationId: c1 }, j: C.j }); ok(x.r.status === 404, 'a stranger cannot');
const sc = (await call('/api/me/conversations', { method: 'POST', body: { sellerSlug: slug, kind: 'text', body: 'hello shop' }, j: D.j })).data.id; await call(`/api/me/conversations/${sc}/messages`, { method: 'POST', body: { body: 'hi' }, j: S.j });
x = await call('/api/me/deals', { method: 'POST', body: { conversationId: sc }, j: S.j }); ok(x.r.status === 400, 'a chat that is not about a listing cannot be a deal');
x = await call('/api/me/deals', { method: 'POST', body: { conversationId: c1 }, j: S.j }); ok(x.r.status === 201, 'seller confirms'); const deal = x.data.id;
x = await call('/api/me/deals', { method: 'POST', body: { conversationId: c1 }, j: S.j }); ok(x.data.existing && x.data.id === deal, 'confirming twice returns the same deal');
x = await call('/api/me/notifications', { j: Bu.j }); ok(x.data.items.some((i) => i.kind === 'deal_confirmed' && i.link === '#/review/' + deal), 'buyer is invited to review');
x = await call('/api/me/conversations/' + c1, { j: Bu.j }); ok(x.data.deal?.id === deal && x.data.deal.iAmBuyer && !x.data.deal.reviewed, 'buyer thread shows the deal, not yet reviewed');
x = await call('/api/me/deals/' + deal, { j: Bu.j }); ok(x.data.deal.title === 'Review Test Item' && x.data.deal.review === null, 'buyer can open the review form');
x = await call('/api/me/deals/' + deal, { j: S.j }); ok(x.r.status === 404, 'the seller cannot open the buyer review form');
x = await call('/api/me/deals/' + deal, { j: C.j }); ok(x.r.status === 404, 'nor can a stranger');

section('writing a review');
x = await call('/api/me/reviews', { method: 'POST', body: { dealId: deal, rating: 5 } }); ok(x.r.status === 401, 'guests cannot review');
x = await call('/api/me/reviews', { method: 'POST', body: { dealId: deal, rating: 5 }, j: S.j }); ok(x.r.status === 404, 'the seller cannot review their own deal');
x = await call('/api/me/reviews', { method: 'POST', body: { dealId: deal, rating: 5 }, j: C.j }); ok(x.r.status === 404, 'a stranger cannot review it');
x = await call('/api/me/reviews', { method: 'POST', body: { dealId: 'nonexistent1', rating: 5 }, j: Bu.j }); ok(x.r.status === 404, 'unknown deal');
for (const [b, why] of [[{ rating: 0 }, 'zero'], [{ rating: 6 }, 'six'], [{ rating: 4.5 }, 'fraction'], [{ rating: 'five' }, 'text'], [{ rating: 5, body: 'x'.repeat(1001) }, 'over-long'], [{ rating: 1 }, '1 star with no explanation'], [{ rating: 2, body: 'bad' }, '2 stars with a tiny explanation']]) { x = await call('/api/me/reviews', { method: 'POST', body: { dealId: deal, ...b }, j: Bu.j }); ok(x.r.status === 400, 'rejects ' + why); }
x = await call('/api/me/reviews', { method: 'POST', body: { dealId: deal, rating: 5, body: 'Fast reply and the item was exactly as described.' }, j: Bu.j }); ok(x.r.status === 201, 'review posted'); const rev = x.data.id;
x = await call('/api/me/reviews', { method: 'POST', body: { dealId: deal, rating: 4 }, j: Bu.j }); ok(x.r.status === 409, 'one review per deal');
x = await call('/api/me/notifications', { j: S.j }); ok(x.data.items.some((i) => i.kind === 'review' && i.title.includes('5-star')), 'seller is told about the review');
x = await call('/api/me/conversations/' + c1, { j: Bu.j }); ok(x.data.deal.reviewed === true, 'thread now shows it as reviewed');

section('public ratings');
x = await call(`/api/sellers/${slug}/reviews`); ok(x.r.status === 200 && x.data.summary.count === 1 && x.data.summary.average === 5 && x.data.reviews[0].body.includes('exactly as described'), 'shop page data (no sign-in needed)');
ok(x.data.reviews[0].by.length > 0 && !JSON.stringify(x.data).includes('@') && x.data.reviews[0].verified, 'shows first name only, marked as a verified deal, no email');
x = await call(`/api/listings/${L}/reviews`); ok(x.data.summary.count === 1 && x.data.seller.count === 1, 'listing reviews with seller totals');
x = await call(`/api/listings/${L2}/reviews`); ok(x.data.summary.count === 0 && x.data.summary.average === null && x.data.seller.count === 1, 'another listing has none, the seller total still counts');
x = await call('/api/sellers/no-such-shop/reviews'); ok(x.r.status === 404, 'unknown shop 404');
const c2 = await talk(D, L2); x = await call('/api/me/deals', { method: 'POST', body: { conversationId: c2 }, j: S.j }); const deal2 = x.data.id;
x = await call('/api/me/reviews', { method: 'POST', body: { dealId: deal2, rating: 3, body: 'Okay overall, delivery was slow.' }, j: D.j }); const rev2 = x.data.id;
x = await call(`/api/sellers/${slug}/reviews`); ok(x.data.summary.count === 2 && x.data.summary.average === 4 && x.data.summary.distribution[3] === 1 && x.data.summary.distribution[5] === 1, 'average of 5 and 3 = 4.0, with distribution');
x = await call(`/api/listings/${L}/reviews`); ok(x.data.summary.count === 1 && x.data.summary.average === 5 && x.data.seller.average === 4, 'listing average is separate from the seller average');

section('editing');
x = await call('/api/me/reviews/' + rev, { method: 'PUT', body: { rating: 4, body: 'Still good, changed my rating a little.' }, j: Bu.j }); ok(x.r.status === 200, 'reviewer edits');
x = await call('/api/me/reviews/' + rev, { method: 'PUT', body: { rating: 1, body: 'Hijack attempt by someone else' }, j: D.j }); ok(x.r.status === 404, "others cannot edit someone's review");
x = await call('/api/me/reviews/' + rev, { method: 'PUT', body: { rating: 1, body: 'Hijack attempt by the seller' }, j: S.j }); ok(x.r.status === 404, 'neither can the seller');
x = await call(`/api/sellers/${slug}/reviews`); ok(x.data.reviews.find((r) => r.id === rev).rating === 4, 'edited rating is shown'); ok(x.data.summary.average === 3.5, 'average follows the edit (4 and 3 = 3.5)');
sql(`UPDATE reviews SET created_at=created_at-${15 * 86400} WHERE public_id='${rev2}'`); x = await call('/api/me/reviews/' + rev2, { method: 'PUT', body: { rating: 5, body: 'Too late to change this one' }, j: D.j }); ok(x.r.status === 409, 'cannot edit after 14 days');

section('seller replies');
x = await call(`/api/me/reviews/${rev}/reply`, { method: 'POST', body: { reply: 'Thanks!' }, j: Bu.j }); ok(x.r.status === 404, 'the reviewer cannot reply to their own review as the seller');
x = await call(`/api/me/reviews/${rev}/reply`, { method: 'POST', body: { reply: 'Thanks!' }, j: C.j }); ok(x.r.status === 404, 'a stranger cannot reply');
x = await call(`/api/me/reviews/${rev}/reply`, { method: 'POST', body: { reply: '' }, j: S.j }); ok(x.r.status === 400, 'empty reply refused');
x = await call(`/api/me/reviews/${rev}/reply`, { method: 'POST', body: { reply: 'Thank you, glad it worked out!' }, j: S.j }); ok(x.r.status === 200, 'seller replies');
x = await call(`/api/me/reviews/${rev}/reply`, { method: 'POST', body: { reply: 'Second reply' }, j: S.j }); ok(x.r.status === 409, 'one reply only');
x = await call(`/api/listings/${L}/reviews`); ok(x.data.reviews[0].reply.body.includes('glad it worked out'), 'reply is public');
x = await call('/api/me/notifications', { j: Bu.j }); ok(x.data.items.some((i) => i.kind === 'review_reply'), 'reviewer is told about the reply');

section('reports + staff');
x = await call(`/api/reviews/${rev2}/report`, { method: 'POST', body: { reason: 'fake' } }); ok(x.r.status === 401, 'guests cannot report');
x = await call(`/api/reviews/${rev2}/report`, { method: 'POST', body: { reason: 'fake' }, j: D.j }); ok(x.r.status === 400, 'cannot report your own review');
x = await call(`/api/reviews/${rev2}/report`, { method: 'POST', body: { reason: 'nonsense' }, j: S.j }); ok(x.r.status === 400, 'bad reason refused');
x = await call(`/api/reviews/${rev2}/report`, { method: 'POST', body: { reason: 'fake', details: 'I never dealt with this person' }, j: S.j }); ok(x.data.reported, 'seller reports a suspicious review');
x = await call(`/api/reviews/${rev2}/report`, { method: 'POST', body: { reason: 'fake' }, j: S.j }); ok(x.data.duplicate, 'duplicate ignored');
x = await call('/api/admin/queue', { j: Bu.j }); ok(x.r.status === 404, 'members cannot see the queue');
x = await call('/api/admin/queue', { j: ADM.j }); const q = x.data.reviewReports.find((r) => r.reviewId === rev2); ok(!!q && q.reason === 'fake' && q.rating === 3, 'review reports appear in the staff queue');
x = await call(`/api/admin/reviews/${rev2}/moderate`, { method: 'POST', body: { action: 'hide' }, j: Bu.j }); ok(x.r.status === 404, 'members cannot moderate');
x = await call(`/api/admin/reviews/${rev2}/moderate`, { method: 'POST', body: { action: 'hide' }, j: ADM.j }); ok(x.data.ok, 'staff hides it');
x = await call(`/api/sellers/${slug}/reviews`); ok(x.data.summary.count === 1 && x.data.summary.average === 4 && !x.data.reviews.some((r) => r.id === rev2), 'hidden review leaves the list and the average');
x = await call('/api/admin/queue', { j: ADM.j }); ok(!x.data.reviewReports.some((r) => r.reviewId === rev2), 'report is resolved');
x = await call(`/api/admin/reviews/${rev2}/moderate`, { method: 'POST', body: { action: 'restore' }, j: ADM.j }); x = await call(`/api/sellers/${slug}/reviews`); ok(x.data.summary.count === 2, 'restore brings it back');

section('my reviews');
x = await call('/api/me/reviews', { j: S.j }); ok(x.data.received.length === 2 && x.data.summary.count === 2 && x.data.given.length === 0, 'seller sees reviews received');
x = await call('/api/me/reviews', { j: Bu.j }); ok(x.data.received.length === 0 && x.data.given.length === 1, 'buyer sees reviews given');
x = await call('/api/me/deals', { j: S.j }); ok(x.data.deals.length === 2 && x.data.deals.every((d) => d.role === 'seller'), 'seller deal list'); x = await call('/api/me/deals', { j: Bu.j }); ok(x.data.deals.length === 1 && x.data.deals[0].reviewed && x.data.deals[0].role === 'buyer', 'buyer deal list');
sql(`UPDATE listings SET status='archived' WHERE public_id='${L}'`); x = await call(`/api/sellers/${slug}/reviews`); ok(x.data.reviews.find((r) => r.id === rev).listing.title === 'Review Test Item', 'reviews survive a listing being archived (title kept)');

console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
