// Reviews in Chromium: seller confirms a deal in chat -> buyer reviews -> public ratings -> seller replies -> report -> staff hides.
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
let pw; try { pw = await import('playwright'); } catch { pw = await import('playwright-core'); }
const B = process.env.TEST_BASE || 'http://localhost:8788', MOCK = process.env.TEST_MOCK || 'http://localhost:9911';
const W = process.env.WRANGLER_BIN || 'npx wrangler', CFG = process.env.TEST_CONFIG, STATE = process.env.TEST_STATE;
const sql = (s) => execSync(`${W} d1 execute cudmaze-db --local --config ${CFG} --persist-to ${STATE} --command "${s.replace(/"/g, '\\"')}"`, { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'pipe' }).toString();
let pass = 0, failn = 0; const ok = (c, m, x = '') => { if (c) pass++; else { failn++; console.log('  FAIL:', m, x); } };
const post = (p, b, c) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(c ? { Cookie: 'cm_sid=' + c } : {}) }, body: JSON.stringify(b) });
async function login(n) { const phone = `0803${2200000 + n * 41}`; await post('/api/auth/phone/start', { phone }); const code = (await (await fetch(MOCK + '/__sent')).json()).at(-1).sms.match(/(\d{6})/)[1]; const r = await post('/api/auth/phone/verify', { phone, code }); return { tok: r.headers.getSetCookie()[0].split(';')[0].split('=')[1], id: (await r.json()).account.id }; }
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1)]);
const S = await login(1), Bu = await login(2), G = await login(3), ADM = await login(4); sql(`UPDATE accounts SET role='admin' WHERE public_id='${ADM.id}'`);
const shop = await (await post('/api/me/seller', { name: 'Stars Shop', city: 'Lagos', whatsapp: '08031112222' }, S.tok)).json(); const slug = shop.account.seller.slug;
const up = await fetch(B + '/api/me/uploads', { method: 'POST', headers: { 'Content-Type': 'image/png', Cookie: 'cm_sid=' + S.tok }, body: png }); const key = (await up.json()).key;
const L = (await (await post('/api/me/listings', { action: 'publish', type: 'sale', title: 'Reviewed Test Kettle', description: 'An electric kettle used for the reviews interface test.', category: 'home-living', priceNaira: 12000, city: 'Lagos', images: [key], durationDays: 30 }, S.tok)).json()).id;
const conv = (await (await post('/api/me/conversations', { listingId: L, body: 'Is the kettle available?' }, Bu.tok)).json()).id; await post(`/api/me/conversations/${conv}/messages`, { body: 'Yes, come pick it up.' }, S.tok);
const br = await pw.chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
async function ctx(token, w = 390, h = 844) { const c = await br.newContext({ viewport: { width: w, height: h } }); if (token) await c.addCookies([{ name: 'cm_sid', value: token, url: B }]); const p = await c.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && !/40[134]/.test(m.text()) && p.errs.push(m.text())); return p; }
const sp = await ctx(S.tok, 1360, 860), bp = await ctx(Bu.tok), gp = await ctx(null, 1360, 860), ap = await ctx(ADM.tok, 1360, 860);

console.log('▸ seller confirms the deal');
await sp.goto(B + '/#/chats/' + conv); await sp.waitForSelector('button:has-text("Mark completed")'); await sp.click('button:has-text("Mark completed")'); await sp.waitForSelector('text=Deal completed'); ok(true, 'seller marks the deal completed from the chat');

console.log('▸ buyer reviews');
await bp.goto(B + '/#/chats/' + conv); await bp.waitForSelector('a:has-text("Leave a review")'); await bp.click('a:has-text("Leave a review")'); await bp.waitForSelector('.star-pick');
await bp.click('.star-pick button[aria-label="5 stars"]'); await bp.fill('textarea[aria-label="Your review"]', 'Lovely seller, the kettle works perfectly.'); await bp.click('button:has-text("Post review")'); await bp.waitForSelector('.review-card');
ok((await bp.locator('.reviews').innerText()).includes('Lovely seller') && (await bp.locator('.reviews').innerText()).includes('Verified deal'), 'review appears on the listing, marked as a verified deal');
ok((await bp.locator('.rv-big b').innerText()) === '5.0', 'average shown as 5.0');
await bp.goto(B + '/#/chats/' + conv); await bp.waitForSelector('text=You reviewed this deal'); ok(true, 'chat shows it as reviewed');

console.log('▸ public views');
await gp.goto(B + '/#/seller/' + slug); await gp.waitForSelector('.rating-line'); ok((await gp.locator('.rating-line').first().innerText()).includes('5.0'), 'shop header shows the rating');
await gp.waitForSelector('.review-card'); ok((await gp.locator('.review-card').first().innerText()).includes('Lovely seller'), 'shop page lists the review for guests');

console.log('▸ seller replies from the dashboard');
await sp.goto(B + '/#/dashboard'); await sp.waitForSelector('.review-card input[aria-label="Reply"]'); await sp.fill('.review-card input[aria-label="Reply"]', 'Thank you so much!'); await sp.click('.review-card button:has-text("Reply")'); await sp.waitForSelector('.seller-reply');
await gp.goto(B + '/#/listing/' + L); await gp.waitForSelector('.seller-reply'); ok((await gp.locator('.seller-reply').innerText()).includes('Thank you so much'), 'reply shows publicly');

console.log('▸ report and staff');
const rp = await ctx(S.tok, 390, 844); await rp.goto(B + '/#/listing/' + L); await rp.waitForSelector('.review-card button:has-text("Report")');
await rp.locator('.review-card button:has-text("Report")').first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await rp.click('.review-card button:has-text("Report")'); await rp.waitForSelector('.sheet.on button:has-text("Fake")'); await rp.click('.sheet.on button:has-text("Fake")'); await rp.click('.sheet.on button:has-text("Send report")'); await rp.waitForSelector('.toast:has-text("we will look into it")'); ok(true, 'report sent');
await ap.goto(B + '/#/admin'); await ap.waitForSelector('text=Reported reviews'); await ap.click('button:has-text("Hide review")'); await ap.waitForSelector('.toast:has-text("Done")');
await gp.goto(B + '/#/seller/' + slug); await gp.waitForSelector('.reviews:has-text("No reviews yet")', { timeout: 8000 }).then(() => ok(true, 'hidden review disappears from the public page'), () => ok(false, 'hidden review disappears from the public page'));
for (const [p, r] of [[gp, '#/seller/' + slug], [bp, '#/review/xyz'], [sp, '#/dashboard']]) { await p.goto(B + '/' + r); await p.waitForTimeout(700); const t = await p.evaluate(() => document.body.innerText); ok(!/(^|\s)(null|undefined|false)(\s|$)/.test(t), 'no stray null/undefined/false on ' + r); }
ok(![sp, bp, gp, ap, rp].some((p) => p.errs.length), 'no console errors', [sp, bp, gp, ap, rp].flatMap((p) => p.errs).slice(0, 3));
await br.close(); console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
