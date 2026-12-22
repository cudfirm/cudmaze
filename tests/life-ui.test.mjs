// Seller lifecycle in Chromium: bell badge -> notification centre -> renew an expiring listing -> dashboards.
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
let pw; try { pw = await import('playwright'); } catch { pw = await import('playwright-core'); }
const B = process.env.TEST_BASE || 'http://localhost:8788', MOCK = process.env.TEST_MOCK || 'http://localhost:9911';
const W = process.env.WRANGLER_BIN || 'npx wrangler', CFG = process.env.TEST_CONFIG, STATE = process.env.TEST_STATE;
const sql = (s) => execSync(`${W} d1 execute cudmaze-db --local --config ${CFG} --persist-to ${STATE} --command "${s.replace(/"/g, '\\"')}"`, { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'pipe' }).toString();
let pass = 0, failn = 0; const ok = (c, m, x = '') => { if (c) pass++; else { failn++; console.log('  FAIL:', m, x); } };
const post = (p, b, c) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(c ? { Cookie: 'cm_sid=' + c } : {}) }, body: JSON.stringify(b) });
async function login(n) { const phone = `0803${6000000 + n * 23}`; await post('/api/auth/phone/start', { phone }); const code = (await (await fetch(MOCK + '/__sent')).json()).at(-1).sms.match(/(\d{6})/)[1]; return (await post('/api/auth/phone/verify', { phone, code })).headers.getSetCookie()[0].split(';')[0].split('=')[1]; }
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1)]);
const tok = await login(1); await post('/api/me/seller', { name: 'Life UI Shop', city: 'Lagos', whatsapp: '08031112222' }, tok);
const up = await fetch(B + '/api/me/uploads', { method: 'POST', headers: { 'Content-Type': 'image/png', Cookie: 'cm_sid=' + tok }, body: png }); const key = (await up.json()).key;
const pub = await (await post('/api/me/listings', { action: 'publish', type: 'sale', title: 'Renewal Test Lamp', description: 'A lamp that is about to expire, for the renewal test.', category: 'home-living', priceNaira: 9000, city: 'Lagos', images: [key], durationDays: 7 }, tok)).json(); const id = pub.id;
const now = Math.floor(Date.now() / 1000); sql(`UPDATE listings SET expires_at=${now + 2 * 86400} WHERE public_id='${id}'`); sql(`UPDATE settings SET value='0' WHERE key='last_sweep'`);
const br = await pw.chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const ctx = await br.newContext({ viewport: { width: 390, height: 844 } }); await ctx.addCookies([{ name: 'cm_sid', value: tok, url: B }]); const pg = await ctx.newPage(); const errs = [];
pg.on('pageerror', (e) => errs.push(String(e))); pg.on('console', (m) => m.type() === 'error' && !/40[134]/.test(m.text()) && errs.push(m.text()));

console.log('▸ notifications');
await pg.goto(B + '/#/my-listings'); await pg.waitForSelector('.mine'); // this request runs the lazy sweep
ok((await pg.locator('.mine').first().innerText()).includes('Live'), 'listing shows as live with time left');
await pg.reload(); await pg.waitForSelector('.icon-btn[aria-label^="Notifications"] .cnt', { timeout: 10000 }); ok((await pg.locator('.icon-btn[aria-label^="Notifications"] .cnt').innerText()) === '1', 'bell shows 1 unread (3-day reminder)');
await pg.goto(B + '/#/notifications'); await pg.waitForSelector('.note-row.unread'); ok((await pg.locator('.note-row').first().innerText()).includes('ends in 3 days'), 'reminder text shown');
await pg.waitForFunction(() => !document.querySelector('.icon-btn[aria-label^="Notifications"] .cnt'), null, { timeout: 8000 }); ok(true, 'opening the page marks everything read (badge disappears)');

console.log('▸ renew');
await pg.goto(B + '/#/my-listings'); await pg.waitForSelector('.mine button:has-text("Renew")'); await pg.click('.mine button:has-text("Renew")'); await pg.waitForSelector('.sheet.on button:has-text("Renew now")');
await pg.click('.sheet.on button:has-text("14 days")'); await pg.click('.sheet.on button:has-text("Renew now")'); await pg.waitForSelector('.toast:has-text("Renewed until")');
ok(true, 'renewed from the sheet'); await pg.waitForFunction(() => !document.querySelector('.mine button.gold'), null, { timeout: 8000 }); ok(true, 'Renew button gone now that the listing has plenty of time');
const left = await (await fetch(B + '/api/listings/' + id)).json(); ok(Math.abs(left.listing.expiresAt - (now + 2 * 86400 + 14 * 86400)) < 60, 'new end date = old end date + 14 days');

console.log('▸ dashboards');
await pg.goto(B + '/#/dashboard'); await pg.waitForSelector('.stats'); ok((await pg.locator('.stat').first().innerText()).includes('1'), 'seller dashboard shows 1 live listing'); ok(await pg.locator('.bar').count() === 14, '14-day views chart');
ok((await pg.locator('.perl-row').first().innerText()).includes('Renewal Test Lamp'), 'per-listing performance row');
await pg.click('a.savedtab:has-text("Buying")'); await pg.waitForSelector('a.stat.link'); ok(await pg.locator('a.stat.link').count() === 6, 'buying dashboard tiles');
const tok2 = await login(2); const c2 = await br.newContext({ viewport: { width: 1360, height: 860 } }); await c2.addCookies([{ name: 'cm_sid', value: tok2, url: B }]); const p2 = await c2.newPage();
await p2.goto(B + '/#/dashboard'); await p2.waitForSelector('a.stat.link'); ok(true, 'member without a shop lands on Buying'); await p2.click('a.savedtab:has-text("Selling")'); await p2.waitForSelector('text=Start selling'); ok(true, 'Selling tab invites them to start selling');
for (const r of ['#/dashboard', '#/notifications', '#/my-listings', '#/create/sale']) { await pg.goto(B + '/' + r); await pg.waitForTimeout(700); const t = await pg.evaluate(() => document.body.innerText); ok(!/(^|\s)(null|undefined|false)(\s|$)/.test(t), 'no stray null/undefined/false text on ' + r); }
ok(!errs.length, 'no console errors', errs.slice(0, 3));
await br.close(); console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
