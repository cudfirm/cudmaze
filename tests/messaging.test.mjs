// Phase 3A: messaging, structured requests, private chat photos, blocking, user reports, suspension.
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
let n = 0, phones = {}; async function user(phone) {
  const j = { c: '' }; phone = phone || `0803${String(7000000 + ++n * 29)}`;
  await call('/api/auth/phone/start', { method: 'POST', body: { phone }, j });
  const code = (await (await fetch(MOCK + '/__sent')).json()).at(-1).sms.match(/(\d{6})/)[1];
  const v = await call('/api/auth/phone/verify', { method: 'POST', body: { phone, code }, j }); return { j, id: v.data?.account?.id, phone };
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1)]);
async function publish(u, over = {}) {
  const up = await call('/api/me/uploads', { method: 'POST', raw: png, type: 'image/png', j: u.j });
  const x = await call('/api/me/listings', { method: 'POST', j: u.j, body: { action: 'publish', type: 'sale', title: 'Messaging Test Item', description: 'A perfectly good item for the messaging tests to use.', category: 'electronics-technology', priceNaira: 5000, city: 'Lagos', images: [up.data.key], durationDays: 30, ...over } });
  if (x.r.status !== 201) throw new Error('publish failed ' + JSON.stringify(x.data)); return x.data.id;
}
const shop = (u, name) => call('/api/me/seller', { method: 'POST', body: { name, city: 'Lagos', whatsapp: '08031112222' }, j: u.j });
const S = await user(), Bu = await user(), C = await user(), N = await user(), R = await user(), ADM = await user();
await shop(S, 'Msg Seller'); await shop(Bu, 'Msg Buyer Shop'); sql(`UPDATE accounts SET role='admin' WHERE public_id='${ADM.id}'`);
const LS = await publish(S), LR = await publish(S, { title: 'Camera For Rent', type: 'rent', priceUnit: 'day', details: { returnConditions: 'Return clean and on time' } });
const LW = await publish(Bu, { title: 'Wanted Wedding Photographer', type: 'wanted', category: 'services-skills', images: [], priceNaira: 100000 }); const LX = await publish(Bu, { title: 'Swap My Bike', type: 'exchange', details: { offering: 'Mountain bike', wanting: 'Laptop' } });
const unread = async (u) => (await call('/api/me/saved', { j: u.j })).data.unreadMessages;
const notes = async (u) => (await call('/api/me/notifications', { j: u.j })).data.items;

section('access');
for (const p of ['/api/me/conversations', '/api/me/conversations/abcdef12']) { const x = await call(p); ok(x.r.status === 401, p + ' needs sign-in'); }
let x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LS, body: 'hi' } }); ok(x.r.status === 401, 'guests cannot message');

section('starting a conversation');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LS, body: 'Is this still available?' }, j: S.j }); ok(x.r.status === 400, 'cannot message yourself');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LS, body: '   ' }, j: Bu.j }); ok(x.r.status === 400, 'empty message refused');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LS, body: 'x'.repeat(2001) }, j: Bu.j }); ok(x.r.status === 400, 'over-long message refused');
x = await call('/api/me/conversations', { method: 'POST', body: { body: 'hi' }, j: Bu.j }); ok(x.r.status === 400, 'needs a listing or seller');
const catId = sql("SELECT public_id FROM listings WHERE source != 'user' LIMIT 1").match(/"public_id":\s*"([a-z0-9-]+)"/)[1];
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: catId, body: 'hello' }, j: Bu.j }); ok(x.r.status === 409 && /WhatsApp/.test(x.data.error), 'catalogue sellers (no account) point to WhatsApp');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LS, body: 'Is this still available?' }, j: Bu.j }); ok(x.r.status === 201, 'enquiry sent'); const conv = x.data.id;
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LS, body: 'Second try, same listing' }, j: Bu.j }); ok(x.data.id === conv, 'same buyer + same listing reuses the conversation');
x = await call('/api/me/conversations', { method: 'POST', body: { sellerSlug: 'no-such-shop', body: 'hi' }, j: Bu.j }); ok(x.r.status === 404, 'unknown shop');
ok((await unread(S)) === 2 && (await unread(Bu)) === 0, 'unread counts: seller 2, sender 0');
x = await notes(S); ok(x.filter((i) => i.kind === 'new_conversation').length === 1, 'one notification for the new conversation (not one per message)');

section('reading, receipts, privacy');
x = await call('/api/me/conversations', { j: S.j }); ok(x.data.conversations.length === 1 && x.data.conversations[0].unread === 2 && x.data.conversations[0].listing.id === LS && x.data.conversations[0].other.name === 'Msg Buyer Shop', 'seller sees conversation with unread=2, listing and buyer name');
x = await call('/api/me/conversations/' + conv, { j: C.j }); ok(x.r.status === 404, 'stranger cannot read it');
x = await call(`/api/me/conversations/${conv}/messages`, { method: 'POST', body: { body: 'hello' }, j: C.j }); ok(x.r.status === 404, 'stranger cannot post into it');
x = await call('/api/me/conversations/' + conv, { j: Bu.j }); ok(x.data.otherRead < x.data.messages.at(-1).id, 'buyer sees the seller has NOT read yet (no receipt)');
x = await call('/api/me/conversations/' + conv, { j: S.j }); ok(x.data.messages.length === 2 && x.data.messages[0].kind === 'enquiry' && !x.data.messages[0].mine, 'seller opens thread: 2 messages'); ok((await unread(S)) === 0, 'opening the thread marks it read');
x = await call('/api/me/conversations/' + conv, { j: Bu.j }); ok(x.data.otherRead === x.data.messages.at(-1).id, 'buyer now sees the read receipt');
x = await call(`/api/me/conversations/${conv}/messages`, { method: 'POST', body: { body: 'Yes, it is.' }, j: S.j }); const m3 = x.data.messageId; ok(x.r.status === 201, 'seller replies');
ok((await unread(Bu)) === 1, 'buyer has 1 unread'); x = await call(`/api/me/conversations/${conv}?after=${m3 - 1}`, { j: Bu.j }); ok(x.data.messages.length === 1 && x.data.messages[0].id === m3, 'polling with ?after returns only new messages');
x = await call('/api/me/conversations', { j: Bu.j }); ok(x.data.conversations[0].preview === 'Yes, it is.' && x.data.conversations[0].unread === 0, 'list shows latest preview (thread already opened)');

section('structured requests');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LR, kind: 'booking_request', meta: { date: '2020-01-01', note: 'x' } }, j: Bu.j }); ok(x.r.status === 400, 'past booking date refused');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LR, kind: 'booking_request', meta: {} }, j: Bu.j }); ok(x.r.status === 400, 'booking needs a date or note');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LS, kind: 'booking_request', meta: { date: '2031-06-01' } }, j: Bu.j }); ok(x.r.status === 400, 'cannot book an item that is for sale');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LR, kind: 'booking_request', meta: { date: '2031-06-01', time: '10:00', duration: '2 days', note: 'For a wedding shoot' }, body: 'Is it free then?' }, j: Bu.j }); ok(x.r.status === 201, 'booking request sent'); const bconv = x.data.id;
x = await call('/api/me/conversations/' + bconv, { j: S.j }); ok(x.data.messages[0].kind === 'booking_request' && x.data.messages[0].meta.date === '2031-06-01' && x.data.messages[0].meta.duration === '2 days', 'seller receives structured booking details');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LW, kind: 'offer', meta: { offerListingId: LS, priceNaira: 90000 }, body: 'I can do this.' }, j: S.j }); ok(x.r.status === 201, 'offer in reply to a Wanted request'); const oconv = x.data.id;
x = await call('/api/me/conversations/' + oconv, { j: Bu.j }); ok(x.data.messages[0].offer?.id === LS && x.data.messages[0].meta.priceKobo === 9_000_000, 'requester sees the offered listing and price');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LW, kind: 'offer', meta: { offerListingId: LX } }, j: S.j }); ok(x.r.status === 400, "cannot offer someone else's listing");
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LS, kind: 'offer', meta: {} }, j: Bu.j }); ok(x.r.status === 400, 'offers only work on Wanted listings');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LX, kind: 'swap_offer', meta: {} }, j: S.j }); ok(x.r.status === 400, 'swap offer must attach a listing');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LX, kind: 'swap_offer', meta: { offerListingId: LR }, body: 'Swap for my camera?' }, j: S.j }); ok(x.r.status === 201, 'swap offer sent');

section('private chat photos');
x = await call('/api/me/chat-uploads', { method: 'POST', raw: png, type: 'image/png', j: N.j }); ok(x.r.status === 201 && /^chat\/\d+\//.test(x.data.key), 'any member (no shop needed) can upload a chat photo'); const key = x.data.key;
x = await call('/api/me/chat-uploads', { method: 'POST', raw: 'not an image', type: 'image/png', j: N.j }); ok(x.r.status === 415, 'type sniffed from bytes');
x = await call('/api/me/chat-uploads', { method: 'POST', raw: new Uint8Array(5 * 1024 * 1024 + 10), type: 'image/png', j: N.j }); ok(x.r.status === 413, 'oversize refused');
x = await call('/api/me/chat-uploads', { method: 'POST', raw: png, type: 'image/png' }); ok(x.r.status === 401, 'anonymous upload refused');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LS, body: 'Here is my photo', image: key }, j: N.j }); ok(x.r.status === 201, 'message with a photo'); const nconv = x.data.id;
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LR, body: 'again', image: key }, j: N.j }); ok(x.r.status === 400, 'a photo can only be sent once');
const up2 = await call('/api/me/chat-uploads', { method: 'POST', raw: png, type: 'image/png', j: S.j }); x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LX, body: 'steal', image: up2.data.key }, j: N.j }); ok(x.r.status === 400, "cannot send another member's upload");
x = await call('/api/me/conversations/' + nconv, { j: S.j }); const mid = x.data.messages[0].id; const url = x.data.messages[0].imageUrl;
ok(!!url && url.includes(`/api/me/conversations/${nconv}/image/${mid}`), 'thread gives a private image URL');
let r = await fetch(B + url, { headers: { Cookie: S.j.c } }); ok(r.status === 200 && r.headers.get('content-type') === 'image/png' && r.headers.get('cache-control').includes('private'), 'participant can view (private cache)');
r = await fetch(B + url, { headers: { Cookie: C.j.c } }); ok(r.status === 404, 'stranger cannot view the photo'); r = await fetch(B + url); ok(r.status === 401, 'guest cannot view the photo');
r = await fetch(B + '/api/media/' + key); ok(r.status === 404, 'chat photos are not reachable through the public media route');

section('blocking');
x = await call(`/api/me/conversations/${conv}/block`, { method: 'PUT', body: {}, j: S.j }); ok(x.data.blocked, 'seller blocks buyer');
x = await call(`/api/me/conversations/${conv}/messages`, { method: 'POST', body: { body: 'still there?' }, j: Bu.j }); ok(x.r.status === 403 && !/block/i.test(x.data.error), "blocked person cannot send, and is not told they are blocked");
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LR, body: 'new thread attempt' }, j: Bu.j }); ok(x.r.status === 403, 'blocked person cannot start a new conversation either');
x = await call(`/api/me/conversations/${conv}/messages`, { method: 'POST', body: { body: 'sorry' }, j: S.j }); ok(x.r.status === 403, 'blocker must unblock before writing');
x = await call('/api/me/conversations/' + conv, { j: Bu.j }); ok(x.data.canReply === false && x.data.blockedByMe === false, 'blocked side sees "cannot reply" but never who blocked');
x = await call('/api/me/conversations/' + conv, { j: S.j }); ok(x.data.canReply === false && x.data.blockedByMe === true, 'blocker sees they blocked');
x = await call(`/api/me/conversations/${conv}/block`, { method: 'DELETE', body: {}, j: S.j }); x = await call(`/api/me/conversations/${conv}/messages`, { method: 'POST', body: { body: 'back again' }, j: Bu.j }); ok(x.r.status === 201, 'after unblocking, messages flow again');

section('reports, staff, suspension');
x = await call(`/api/me/conversations/${conv}/report`, { method: 'POST', body: { reason: 'nonsense' }, j: Bu.j }); ok(x.r.status === 400, 'bad reason refused');
x = await call(`/api/me/conversations/${conv}/report`, { method: 'POST', body: { reason: 'scam', details: 'Asked me to pay outside' }, j: Bu.j }); ok(x.data.reported, 'user report filed');
x = await call(`/api/me/conversations/${conv}/report`, { method: 'POST', body: { reason: 'scam' }, j: Bu.j }); ok(x.data.duplicate, 'duplicate open report ignored');
x = await call(`/api/me/conversations/${nconv}/report`, { method: 'POST', body: { reason: 'spam' }, j: C.j }); ok(x.r.status === 404, 'non-participant cannot report into a conversation');
x = await call('/api/admin/queue', { j: Bu.j }); ok(x.r.status === 404, 'members get 404 on the admin queue');
x = await call('/api/admin/queue', { j: ADM.j }); const rep = x.data.userReports.find((u) => u.reason === 'scam'); ok(!!rep && rep.reportedId === S.id && rep.openAgainst === 1, 'admin queue lists the user report');
x = await call(`/api/admin/user-reports/${rep.id}/resolve`, { method: 'POST', body: { action: 'suspend' }, j: ADM.j }); ok(x.r.status === 400, 'suspension needs a note');
x = await call(`/api/admin/user-reports/${rep.id}/resolve`, { method: 'POST', body: { action: 'suspend', note: 'Asked buyers to pay off-platform' }, j: Bu.j }); ok(x.r.status === 404, 'members cannot resolve');
x = await call(`/api/admin/user-reports/${rep.id}/resolve`, { method: 'POST', body: { action: 'suspend', note: 'Asked buyers to pay off-platform' }, j: ADM.j }); ok(x.data.ok, 'admin suspends the account');
x = await call('/api/me/conversations', { j: S.j }); ok(x.r.status === 401, 'suspended member is signed out immediately');
const re = await user(S.phone); ok(!re.id, 'suspended member cannot sign back in');
x = await call(`/api/admin/accounts/${S.id}/restore`, { method: 'POST', body: {}, j: ADM.j }); ok(x.data.ok, 'admin restores the account');
const re2 = await user(S.phone); ok(re2.id === S.id, 'restored member can sign in again');
x = await call('/api/me/conversations', { method: 'POST', body: { listingId: LX, body: 'hi' }, j: re2.j }); ok(x.r.status === 201 || x.r.status === 200, 'and can message again');

section('rate limit');
let last = 0; for (let i = 0; i < 61; i++) { x = await call(`/api/me/conversations/${oconv}/messages`, { method: 'POST', body: { body: 'msg ' + i }, j: R.j }); last = x.r.status; if (last === 404) break; }
ok(last === 404, 'non-participant spam is simply not found');
const R2 = await user(); await call('/api/me/conversations', { method: 'POST', body: { listingId: LX, body: 'first' }, j: R2.j }); const rc = (await call('/api/me/conversations', { j: R2.j })).data.conversations[0].id; let code = 0, sent = 0;
for (let i = 0; i < 70; i++) { x = await call(`/api/me/conversations/${rc}/messages`, { method: 'POST', body: { body: 'spam ' + i }, j: R2.j }); code = x.r.status; if (code === 429) break; sent++; }
ok(code === 429 && sent >= 55 && sent <= 62, 'about 60 messages per hour then 429: ' + sent);

console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
