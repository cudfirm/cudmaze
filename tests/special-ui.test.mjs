// Special sections in Chromium: event page, ticket request, issue, wallet with QR, check-in, Make It Happen project, responses.
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
let pw; try { pw = await import('playwright'); } catch { pw = await import('playwright-core'); }
const B = process.env.TEST_BASE || 'http://localhost:8788', MOCK = process.env.TEST_MOCK || 'http://localhost:9911';
const W = process.env.WRANGLER_BIN || 'npx wrangler', CFG = process.env.TEST_CONFIG, STATE = process.env.TEST_STATE;
const sql = (s) => execSync(`${W} d1 execute cudmaze-db --local --config ${CFG} --persist-to ${STATE} --command "${s.replace(/"/g, '\\"')}"`, { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'pipe' }).toString();
let pass = 0, failn = 0; const ok = (c, m, x = '') => { if (c) pass++; else { failn++; console.log('  FAIL:', m, x); } };
const post = (p, b, c) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(c ? { Cookie: 'cm_sid=' + c } : {}) }, body: JSON.stringify(b) });
async function login(n) { const phone = `0803${4400000 + n * 53}`; await post('/api/auth/phone/start', { phone }); const code = (await (await fetch(MOCK + '/__sent')).json()).at(-1).sms.match(/(\d{6})/)[1]; const r = await post('/api/auth/phone/verify', { phone, code }); return { tok: r.headers.getSetCookie()[0].split(';')[0].split('=')[1], id: (await r.json()).account.id }; }
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1)]);
const O = await login(1), Bu = await login(2), ADM = await login(3); sql(`UPDATE accounts SET role='admin' WHERE public_id='${ADM.id}'`);
await post('/api/me/seller', { name: 'Stage Co', city: 'Lagos', whatsapp: '08031112222' }, O.tok);
const img = async () => (await (await fetch(B + '/api/me/uploads', { method: 'POST', headers: { 'Content-Type': 'image/png', Cookie: 'cm_sid=' + O.tok }, body: png })).json()).key;
const EV = (await (await post('/api/me/listings', { action: 'publish', type: 'sale', category: 'events-tickets', title: 'Lagos Maker Night', description: 'An evening for makers to show and share what they are building.', priceNaira: 2000, city: 'Lagos', images: [await img()], details: { venue: 'Yaba Hub', eventDate: '2031-05-01', ticketTypes: [{ name: 'Regular', priceNaira: 2000, quantity: 5 }, { name: 'VIP', priceNaira: 10000, quantity: 2 }] } }, O.tok)).json()).id;
const PJ = (await (await post('/api/me/listings', { action: 'publish', type: 'wanted', category: 'ideas-opportunities', title: 'Community Solar Kiosks', description: 'We are building solar charging kiosks for open-air markets in Lagos.', city: 'Lagos', images: [], details: { intent: 'collaboration', ownershipDeclared: true, needs: ['partners', 'volunteers'], roles: ['Electrical engineer', 'Market liaison'], stage: 'prototype' } }, O.tok)).json()).id;
await post(`/api/admin/listings/${PJ}/moderate`, { action: 'approve' }, ADM.tok);
const br = await pw.chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
async function ctx(token, w = 390, h = 844) { const c = await br.newContext({ viewport: { width: w, height: h } }); if (token) await c.addCookies([{ name: 'cm_sid', value: token, url: B }]); const p = await c.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && !/40[134]/.test(m.text()) && p.errs.push(m.text())); return p; }
const gp = await ctx(null, 1360, 860), bp = await ctx(Bu.tok), op = await ctx(O.tok, 1360, 860);

console.log('▸ event page');
await gp.goto(B + '/#/listing/' + EV); await gp.waitForSelector('.dblock:has-text("Tickets")'); const evt = await gp.locator('.dblocks').innerText();
ok(evt.includes('Yaba Hub') && evt.includes('Regular') && evt.includes('5 left') && evt.includes('VIP') && evt.includes('2 left'), 'event details and tickets-left shown to guests');

console.log('▸ ticket request -> issue -> wallet');
await bp.goto(B + '/#/listing/' + EV); await bp.waitForSelector('button:has-text("Request tickets")'); await bp.click('button:has-text("Request tickets")'); await bp.waitForSelector('.sheet.on select[aria-label="Ticket type"]');
await bp.fill('.sheet.on input[aria-label="How many tickets"]', '2'); await bp.fill('.sheet.on textarea[aria-label="Your message"]', 'Two for me and a friend, please.'); await bp.click('.sheet.on button:has-text("Send")'); await bp.waitForSelector('.req:has-text("Ticket request")'); ok((await bp.locator('.req').first().innerText()).includes('2 × Regular'), 'ticket request appears in the chat');
const convId = bp.url().split('/chats/')[1];
await op.goto(B + '/#/chats/' + convId); await op.waitForSelector('button:has-text("Issue tickets")'); await op.click('button:has-text("Issue tickets")'); await op.waitForSelector('.sheet.on button:has-text("Issue tickets")'); await op.fill('.sheet.on input[aria-label="How many"]', '2'); await op.click('.sheet.on button:has-text("Issue tickets")'); await op.waitForSelector('.toast:has-text("Tickets issued")'); ok(true, 'organiser issues 2 tickets from the chat');
await bp.goto(B + '/#/tickets'); await bp.waitForSelector('.ticket'); ok(await bp.locator('canvas.qr').count() === 2, 'buyer sees 2 tickets, each with a QR code');
const codes = (await bp.locator('.tk-code').allInnerTexts()).map((t) => t.replace(/\s/g, '')); ok(codes.length === 2 && codes.every((c) => /^[A-Z2-9]{16}$/.test(c)), 'and a readable 16-character code');
ok(await bp.locator('canvas.qr').first().evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60) dark++; return dark > 500; }), 'the QR canvas really contains a pattern');

console.log('▸ check-in');
await op.goto(B + '/#/events/' + EV); await op.waitForSelector('input[aria-label="Ticket code"]');
await op.fill('input[aria-label="Ticket code"]', codes[0]); await op.click('button:has-text("Check in")'); await op.waitForSelector('.checkres:has-text("Welcome in")'); ok(true, 'valid ticket checks in');
await op.fill('input[aria-label="Ticket code"]', codes[0].toLowerCase()); await op.click('button:has-text("Check in")'); await op.waitForSelector('.checkres:has-text("Already used")'); ok(true, 'second scan is refused');
await op.fill('input[aria-label="Ticket code"]', 'ZZZZZZZZZZZZZZZZ'); await op.click('button:has-text("Check in")'); await op.waitForSelector('.checkres:has-text("Not a ticket")'); ok(true, 'unknown code is refused');
await op.waitForSelector('.stat:has-text("1/2")'); ok(true, 'desk counts update (1 of 2 checked in)');

console.log('▸ Make It Happen');
await gp.goto(B + '/#/s/make-it-happen'); await gp.waitForSelector('.lcard'); ok((await gp.locator('#view').innerText()).includes('Community Solar Kiosks'), 'the section lists the project');
await gp.goto(B + '/#/listing/' + PJ); await gp.waitForSelector('.dblock:has-text("Make It Happen")'); const pj = await gp.locator('.dblocks').innerText(); ok(pj.includes('Electrical engineer') && pj.includes('Market liaison') && pj.includes('Partners') && pj.includes('Prototype'), 'project card shows stage, needs and roles');
await bp.goto(B + '/#/listing/' + PJ); await bp.waitForSelector('button:has-text("Offer to help")'); await bp.click('button:has-text("Offer to help")'); await bp.waitForSelector('.sheet.on select[aria-label="Role you could help with"]'); await bp.selectOption('.sheet.on select[aria-label="Role you could help with"]', 'Market liaison'); await bp.fill('.sheet.on textarea[aria-label="Your message"]', 'I know the Balogun market traders.'); await bp.click('.sheet.on button:has-text("Send")'); await bp.waitForSelector('.req:has-text("Offering to help")'); ok(true, 'offer to help with a role');
await op.goto(B + '/#/my-listings'); await op.waitForSelector('.mine button:has-text("Responses")'); await op.click('.mine button:has-text("Responses")'); await op.waitForSelector('.sheet.on .conv'); ok((await op.locator('.sheet.on .conv').first().innerText()).includes('Market liaison'), 'owner sees the response and the role in the Responses list');
await op.keyboard.press('Escape'); await op.goto(B + '/#/create/opportunity'); await op.waitForSelector('#w-cat'); await op.fill('#w-title', 'Another project'); await op.click('button:has-text("Next")'); await op.waitForSelector('#pj-roles'); ok(await op.locator('text=Who are you looking for?').count() === 1, 'the wizard asks project questions for a Make It Happen post');

for (const [p, r] of [[gp, '#/s/make-it-happen'], [bp, '#/tickets'], [op, '#/events/' + EV]]) { await p.goto(B + '/' + r); await p.waitForTimeout(800); const t = await p.evaluate(() => document.body.innerText); ok(!/(^|\s)(null|undefined|false)(\s|$)/.test(t), 'no stray null/undefined/false on ' + r); }
ok(![gp, bp, op].some((p) => p.errs.length), 'no console errors', [gp, bp, op].flatMap((p) => p.errs).slice(0, 3));
await br.close(); console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
