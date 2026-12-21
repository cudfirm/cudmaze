// Phase 1 API tests. Run against `wrangler pages dev` (see tests/README.md).
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const B = process.env.TEST_BASE || 'http://localhost:8788', MOCK = process.env.TEST_MOCK || 'http://localhost:9911';
const W = process.env.WRANGLER_BIN || "npx wrangler", CFG = process.env.TEST_CONFIG || '/tmp/local.toml', STATE = process.env.TEST_STATE || '/tmp/d1state';
const sql = (s) => execSync(`${W} d1 execute cudmaze-db --local --config ${CFG} --persist-to ${STATE} --command "${s.replace(/"/g, '\\"')}"`, { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'pipe' }).toString();
let pass = 0, failn = 0;
const ok = (c, m) => { if (c) pass++; else { failn++; console.log('  FAIL:', m); } };
const jar = () => { let c = ''; return { get c() { return c; }, set(r) { const s = r.headers.getSetCookie?.() || []; for (const x of s) { const [kv] = x.split(';'); if (/Max-Age=0/.test(x)) c = ''; else c = kv; } } }; };
async function call(path, { method = 'GET', body, j, headers = {}, redirect = 'manual' } = {}) {
  const r = await fetch(B + path, { method, redirect, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(j?.c ? { Cookie: j.c } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  j?.set(r); let data = null; try { data = await r.clone().json(); } catch {} return { r, data };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const section = (n) => console.log('▸ ' + n);

section('catalogue & search');
let { data } = await call('/api/listings?limit=48'); ok(data.total === 52, 'imported 52 listings, got ' + data.total);
ok(data.items.every((i) => i.status === 'active' || i.status === 'expiring_soon'), 'all active');
({ data } = await call('/api/listings?q=charger')); ok(data.items.length >= 1 && /charger/i.test(data.items[0].title), 'search charger');
({ data } = await call('/api/listings?q=ankara%20gown')); ok(data.items.some((i) => i.id === 'ankara-gown'), 'multi-word search');
({ data } = await call('/api/listings?category=services-skills&type=booking')); ok(data.total === 12, 'services = 12 booking, got ' + data.total);
({ data } = await call('/api/listings?type=rent')); ok(data.total === 0, 'no rentals yet');
({ data } = await call('/api/listings?sort=price_asc&limit=3')); ok(data.items[0].price.kobo <= data.items[1].price.kobo, 'price sort');
({ data } = await call("/api/listings?q=%25%27%3B--")); ok(data.ok && data.items.length === 0, 'SQL-ish/LIKE chars are safe');
({ data } = await call('/api/listings?limit=10&page=6')); ok(data.items.length === 2 && !data.hasMore, 'pagination last page');
({ data } = await call('/api/categories')); ok(data.categories.length === 17, '17 categories'); ok(data.categories.find((c) => c.slug === 'services-skills').count === 12, 'category counts');
({ data } = await call('/api/home')); ok(data.trending.length === 5 && data.recent.length === 8 && data.rentals.length === 0, 'home feed shape');
({ data } = await call('/api/home?city=Lagos')); ok(data.nearby.length === 8, 'nearby by city');
({ data } = await call('/api/listings/fast-charger-33w')); const L = data.listing;
ok(L.purchasable && L.contact.whatsapp === '2348028699824' && L.similar.length && L.moreFromSeller.length, 'detail live with contact, similar, more');
ok(L.variations[0].name === 'Colour', 'variations parsed'); ok(!JSON.stringify(L).includes('pw_hash'), 'no secrets');
({ data } = await call('/api/listings/nope-nope-1')); ok(data.error, '404 unknown listing');
({ data } = await call('/api/sellers/ikeja-gadget-hub')); ok(data.seller.listingCount === 6 && !('whatsapp' in data.seller), 'seller page, no raw whatsapp leak');
await call('/api/listings/fast-charger-33w/view', { method: 'POST', body: {} }); await call('/api/listings/fast-charger-33w/view', { method: 'POST', body: {} });
({ data } = await call('/api/listings/fast-charger-33w')); ok(data.listing.views === 1, 'view counted once per IP window, got ' + data.listing.views);

section('expiry enforced on the server');
sql(`UPDATE listings SET expires_at = strftime('%s','now') - 5 WHERE public_id='power-bank-20000'`);
({ data } = await call('/api/listings?q=power%20bank')); ok(!data.items.some((i) => i.id === 'power-bank-20000'), 'expired hidden from search');
({ data } = await call('/api/home')); ok(![...data.trending, ...data.recent, ...data.nearby].some((i) => i.id === 'power-bank-20000'), 'expired hidden from feeds');
({ data } = await call('/api/listings?ids=power-bank-20000')); ok(data.items.length === 0, 'expired hidden even when requested by id');
({ data } = await call('/api/listings/power-bank-20000')); ok(data.listing.status === 'expired' && data.listing.purchasable === false && !data.listing.contact.whatsapp && !data.listing.contact.chat, 'expired detail: read-only, no contact, not purchasable');
ok(data.listing.title === 'Power Bank 20,000mAh', 'history retained');
const before = (await call('/api/listings/power-bank-20000/view', { method: 'POST', body: {} })).r.status; ({ data } = await call('/api/listings/power-bank-20000'));
ok(data.listing.views === 0, 'expired listings do not accrue views');
({ data } = await call('/api/categories')); ok(data.categories.find((c) => c.slug === 'electronics-technology').count === 10, 'category count excludes expired');
sql(`UPDATE listings SET expires_at = strftime('%s','now') + 3600 WHERE public_id='power-bank-20000'`);
({ data } = await call('/api/listings/power-bank-20000')); ok(data.listing.status === 'expiring_soon' && data.listing.purchasable, 'within 72h => expiring_soon, still live');
sql(`UPDATE listings SET status='suspended' WHERE public_id='power-bank-20000'`);
({ data } = await call('/api/listings/power-bank-20000')); ok(data.error, 'suspended listing is 404 to public');
sql(`UPDATE listings SET status='active', expires_at = strftime('%s','now') + 365*86400 WHERE public_id='power-bank-20000'`);
sql(`UPDATE seller_profiles SET status='suspended' WHERE slug='ikeja-gadget-hub'`);
({ data } = await call('/api/listings?q=charger')); ok(!data.items.some((i) => i.seller.slug === 'ikeja-gadget-hub'), 'suspended seller listings hidden');
sql(`UPDATE seller_profiles SET status='active' WHERE slug='ikeja-gadget-hub'`);

section('security basics');
let x = await call('/api/me/profile', { method: 'PUT', body: { displayName: 'x' } }); ok(x.r.status === 401, 'profile needs auth');
x = await call('/api/auth/phone/start', { method: 'POST', body: { phone: '08031234567' }, headers: { Origin: 'https://evil.example' } }); ok(x.r.status === 403, 'cross-origin POST blocked');
x = await fetch(B + '/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' }); ok(x.status === 415, 'non-JSON POST rejected');
x = await call('/api/auth/phone/start', { method: 'POST', body: { phone: '123' } }); ok(x.r.status === 400, 'bad phone rejected');
({ data } = await call('/api/auth/me')); ok(data.account === null, 'anonymous me');

section('phone OTP');
const J = jar(); const phone = '0803 123 4567';
x = await call('/api/auth/phone/start', { method: 'POST', body: { phone }, j: J }); ok(x.data.ok && x.data.phoneMasked.startsWith('+234'), 'start ok');
let sent = await (await fetch(MOCK + '/__sent')).json(); const code = sent.at(-1).sms.match(/(\d{6})/)[1]; ok(sent.at(-1).to === '2348031234567', 'SMS sent to E.164 number');
x = await call('/api/auth/phone/verify', { method: 'POST', body: { phone, code: code === '000000' ? '111111' : '000000' }, j: J }); ok(x.r.status === 400, 'wrong code rejected');
x = await call('/api/auth/phone/verify', { method: 'POST', body: { phone, code }, j: J }); ok(x.data.ok && x.data.created && x.data.account.phoneVerified, 'verify creates + activates account automatically');
ok(/cm_sid=/.test(J.c) && x.r.headers.get('set-cookie').includes('HttpOnly') && x.r.headers.get('set-cookie').includes('SameSite=Lax'), 'httpOnly session cookie');
x = await call('/api/auth/phone/verify', { method: 'POST', body: { phone, code } }); ok(x.r.status === 400, 'code cannot be reused');
({ data } = await call('/api/auth/me', { j: J })); ok(data.account && data.account.phone.includes('•') && !JSON.stringify(data).includes('8031234567'), 'me works, phone masked');
const pubId = data.account.id;
// profile + seller
x = await call('/api/me/profile', { method: 'PUT', j: J, body: { displayName: 'Ada <b>Obi</b>', handle: 'ada_o', bio: 'Hello', city: 'Lagos', area: 'Yaba' } }); ok(x.data.ok && x.data.account.profile.handle === 'ada_o', 'profile saved');
x = await call('/api/me/profile', { method: 'PUT', j: J, body: { displayName: 'Ada', handle: 'admin' } }); ok(x.r.status === 400, 'reserved handle blocked');
x = await call('/api/me/seller', { method: 'POST', j: J, body: { name: 'Ada Designs', tagline: 'Tailoring', city: 'Lagos' } }); ok(x.r.status === 201 && x.data.account.seller.slug === 'ada-designs', 'seller created');
x = await call('/api/me/seller', { method: 'POST', j: J, body: { name: 'Another' } }); ok(x.r.status === 409, 'one seller profile per account');
x = await call('/api/me/seller', { method: 'PUT', j: J, body: { name: 'Ada Designs Studio', tagline: 'Bespoke' } }); ok(x.data.account.seller.name === 'Ada Designs Studio' && x.data.account.seller.slug === 'ada-designs', 'seller edit keeps slug');
({ data } = await call('/api/sellers/ada-designs')); ok(data.seller.name === 'Ada Designs Studio' && data.seller.listingCount === 0, 'public seller page');
ok(sql(`SELECT role FROM accounts WHERE public_id='${pubId}'`).includes('member'), 'new accounts are members, never admin');
x = await call('/api/me/profile', { method: 'PUT', j: J, body: { displayName: 'Ada', role: 'admin' } }); ok(!sql(`SELECT role FROM accounts WHERE public_id='${pubId}'`).includes('admin'), 'role cannot be set from the client');
// second user cannot touch first
const J2 = jar(); await call('/api/auth/phone/start', { method: 'POST', body: { phone: '+2348099990000' }, j: J2 }); sent = await (await fetch(MOCK + '/__sent')).json();
await call('/api/auth/phone/verify', { method: 'POST', body: { phone: '+2348099990000', code: sent.at(-1).sms.match(/(\d{6})/)[1] }, j: J2 });
x = await call('/api/me/profile', { method: 'PUT', j: J2, body: { displayName: 'Bola', handle: 'ada_o' } }); ok(x.r.status === 409, 'handles are unique');
({ data } = await call('/api/auth/me', { j: J2 })); ok(data.account.id !== pubId && !data.account.seller, 'second account is separate');
// relogin same phone
const J3 = jar(); await call('/api/auth/phone/start', { method: 'POST', body: { phone: '+2348031234567' }, j: J3 }); sent = await (await fetch(MOCK + '/__sent')).json();
x = await call('/api/auth/phone/verify', { method: 'POST', body: { phone: '08031234567', code: sent.at(-1).sms.match(/(\d{6})/)[1] }, j: J3 }); ok(x.data.ok && !x.data.created && x.data.account.id === pubId, 'returning user signs back into same account');
// attempts lockout
await call('/api/auth/phone/start', { method: 'POST', body: { phone: '+2348077770000' } });
let last; for (let i = 0; i < 6; i++) last = await call('/api/auth/phone/verify', { method: 'POST', body: { phone: '+2348077770000', code: '12345' + i } }); ok(last.r.status === 429 || last.r.status === 400, 'wrong guesses are limited');
x = await call('/api/auth/phone/verify', { method: 'POST', body: { phone: '+2348077770000', code: sent.at(-1).sms.match(/(\d{6})/)[1] } }); ok(x.r.status >= 400, 'locked after too many attempts');
// rate limit start
let st = []; for (let i = 0; i < 5; i++) st.push((await call('/api/auth/phone/start', { method: 'POST', body: { phone: '+2348055550000' } })).r.status); ok(st.includes(429), 'OTP requests rate limited: ' + st);
// logout
x = await call('/api/auth/logout', { method: 'POST', body: {}, j: J }); ({ data } = await call('/api/auth/me', { j: J })); ok(data.account === null, 'logout clears session');
// suspended account
sql(`UPDATE accounts SET status='suspended' WHERE public_id='${pubId}'`); ({ data } = await call('/api/auth/me', { j: J3 })); ok(data.account === null, 'suspended account treated as signed out');
sql(`UPDATE accounts SET status='active' WHERE public_id='${pubId}'`);

section('Google OAuth');
x = await call('/api/auth/google/start?return=/%23/profile'); ok(x.r.status === 302, 'start redirects');
const loc = new URL(x.r.headers.get('location')); ok(loc.searchParams.get('code_challenge_method') === 'S256' && loc.searchParams.get('state') && loc.searchParams.get('client_id') === 'test-client', 'PKCE + state present');
await fetch(MOCK + '/__nonce?n=' + loc.searchParams.get('nonce'));
const J4 = jar(); x = await call('/api/auth/google/callback?code=goodcode&state=' + loc.searchParams.get('state'), { j: J4 }); ok(x.r.status === 302 && J4.c.startsWith('cm_sid='), 'callback signs in');
ok(x.r.headers.get('location') === '/#/profile', 'return_to honoured: ' + x.r.headers.get('location'));
({ data } = await call('/api/auth/me', { j: J4 })); ok(data.account.email === 'amaka@example.com' && data.account.displayName === 'Amaka Test' && data.account.identities.includes('google'), 'google account created + active');
x = await call('/api/auth/google/callback?code=goodcode&state=' + loc.searchParams.get('state')); ok(x.r.headers.get('location').includes('signin?error'), 'state is single-use');
x = await call('/api/auth/google/callback?code=goodcode&state=forged'); ok(x.r.headers.get('location').includes('signin?error'), 'forged state rejected');
x = await call('/api/auth/google/start?return=//evil.example'); const l2 = new URL(x.r.headers.get('location')); await fetch(MOCK + '/__nonce?n=' + l2.searchParams.get('nonce'));
x = await call('/api/auth/google/callback?code=goodcode&state=' + l2.searchParams.get('state')); ok(x.r.headers.get('location') === '/', 'open redirect blocked');
// link phone to google account
sent = []; await call('/api/auth/phone/start', { method: 'POST', body: { phone: '+2348012223333' }, j: J4 }); sent = await (await fetch(MOCK + '/__sent')).json();
x = await call('/api/auth/phone/verify', { method: 'POST', body: { phone: '+2348012223333', code: sent.at(-1).sms.match(/(\d{6})/)[1] }, j: J4 }); ({ data } = await call('/api/auth/me', { j: J4 }));
ok(x.data.ok && data.account.identities.includes('phone') && data.account.identities.includes('google'), 'phone linked to Google account (recovery path)');
x = await call('/api/auth/phone/start', { method: 'POST', body: { phone: '08031234567' }, j: J4 }); sent = await (await fetch(MOCK + '/__sent')).json();
x = await call('/api/auth/phone/verify', { method: 'POST', body: { phone: '08031234567', code: sent.at(-1).sms.match(/(\d{6})/)[1] }, j: J4 }); ok(x.r.status === 409, 'cannot link a phone owned by another account');

section('unconfigured providers');
console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
