// Buyer journey in Chromium: guest hearts + cart -> signs in (merge) -> collections, follow, saved search, cart WhatsApp link, sold-out handling.
let pw; try { pw = await import('playwright'); } catch { pw = await import('playwright-core'); }
const B = process.env.TEST_BASE || 'http://localhost:8788', MOCK = process.env.TEST_MOCK || 'http://localhost:9911';
let pass = 0, failn = 0; const ok = (c, m, x = '') => { if (c) pass++; else { failn++; console.log('  FAIL:', m, x); } };
async function login(n) {
  const phone = `0803${4000000 + n * 17}`; const j = (p, b) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  await j('/api/auth/phone/start', { phone }); const code = (await (await fetch(MOCK + '/__sent')).json()).at(-1).sms.match(/(\d{6})/)[1];
  return (await j('/api/auth/phone/verify', { phone, code })).headers.getSetCookie()[0].split(';')[0].split('=')[1];
}
const br = await pw.chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const errsOf = (p) => { p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && !/40[134]/.test(m.text()) && p.errs.push(m.text())); return p; };
const catalog = await (await fetch(B + '/api/listings?type=sale&limit=24')).json();
const item = catalog.items.find((i) => i.price?.unit === 'fixed' && i.price?.kobo > 0); ok(!!item, 'catalogue has a fixed-price sale item');

console.log('▸ guest (phone viewport)');
const ctx = await br.newContext({ viewport: { width: 390, height: 844 } }); const pg = errsOf(await ctx.newPage());
await pg.goto(B + '/#/explore'); await pg.waitForSelector('#results .lcard');
const heart = pg.locator('#results .lcard .heart').first(); const hid = await heart.getAttribute('data-id');
await heart.evaluate((el) => el.scrollIntoView({ block: 'center' })); await heart.click(); ok(await heart.getAttribute('aria-pressed') === 'true' && pg.url().includes('#/explore'), 'card heart toggles without opening the listing');
await pg.goto(B + '/#/saved'); await pg.waitForSelector('.mosaic .lcard'); ok(await pg.locator(`.mosaic .heart[data-id="${hid}"]`).count() === 1, 'guest favourite shows on Saved (kept in the browser)');
await pg.goto(B + '/#/listing/' + item.id); await pg.waitForSelector('button:has-text("Add to cart")');
await pg.click('.stepper button[aria-label="More"]'); await pg.click('button:has-text("Add to cart")'); await pg.waitForSelector('.toast:has-text("Added to cart")');
ok((await pg.locator('.cartlink .cnt').innerText()) === '2', 'header cart badge shows 2');
await pg.goto(B + '/#/cart'); await pg.waitForSelector('.cart-line'); const total = await pg.locator('.cart-total .big-price').innerText();
ok(total.replace(/\D/g, '') === String(item.price.kobo * 2 / 100), 'guest cart total priced by server: ' + total);
const wa = await pg.locator('a.wa').getAttribute('href'); ok(wa.startsWith('https://wa.me/234') && decodeURIComponent(wa).includes(item.title), 'WhatsApp order link lists the item');
await pg.click('.stepper button[aria-label="Fewer"]'); await pg.waitForFunction(() => document.querySelector('.cart-total .note')?.textContent.startsWith('1 item')); ok(true, 'quantity change updates totals');
await pg.reload(); await pg.waitForSelector('.cart-line'); ok(await pg.locator('.cart-line').count() === 1, 'guest cart survives reload');

console.log('▸ sign in: guest items move into the account');
await ctx.addCookies([{ name: 'cm_sid', value: await login(1), url: B }]); await pg.goto(B + '/#/saved?tab=favourites'); await pg.reload();
await pg.waitForSelector('.toast:has-text("saved items are now in your account")', { timeout: 8000 }); ok(true, 'merge notice shown');
const local = await pg.evaluate(() => [localStorage.getItem('cm_fav'), localStorage.getItem('cm_cart')]); ok(local[0] === null && local[1] === null, 'local copies cleared after merge');
await pg.goto(B + '/#/cart'); await pg.waitForSelector('.cart-line'); ok(await pg.locator('.cart-line').count() === 1, 'cart now comes from the account');

console.log('▸ signed-in tools');
await pg.goto(B + '/#/listing/' + item.id); await pg.waitForSelector('button:has-text("Add to collection")'); await pg.click('button:has-text("Add to collection")'); await pg.waitForSelector('.sheet.on input[aria-label="New collection name"]');
await pg.fill('.sheet.on input[aria-label="New collection name"]', 'Test picks'); await pg.click('.sheet.on button:has-text("Create & save")'); await pg.waitForSelector('.toast:has-text("Saved to collection")');
await pg.goto(B + '/#/saved?tab=collections'); await pg.waitForSelector('.col-card'); ok((await pg.locator('.col-card').first().innerText()).includes('1 listing'), 'collection created with the listing');
await pg.click('.col-card'); await pg.waitForSelector('.page-head h1:has-text("Test picks")'); ok(await pg.locator('.colitem').count() === 1, 'collection page shows the listing');
await pg.click('button:has-text("Make public")'); await pg.waitForSelector('button:has-text("Make private")'); const colUrl = pg.url();
const guest = errsOf(await (await br.newContext({ viewport: { width: 1360, height: 860 } })).newPage()); await guest.goto(colUrl); await guest.waitForSelector('.page-head h1:has-text("Test picks")'); ok(await guest.locator('.colitem .rm').count() === 0, 'public collection viewable by a guest, no owner controls');
await pg.goto(B + '/#/explore?q=' + encodeURIComponent(item.title.split(' ')[0])); await pg.waitForSelector('#results .lcard'); await pg.click('button:has-text("Save search")'); await pg.waitForSelector('.toast:has-text("Search saved")');
await pg.goto(B + '/#/saved?tab=searches'); await pg.waitForSelector('.mine'); ok(await pg.locator('.mine a:has-text("Run search")').count() === 1, 'saved search listed with Run link');
await pg.goto(B + '/#/seller/' + item.seller.slug); await pg.waitForSelector('button.follow'); await pg.click('button.follow'); await pg.waitForSelector('button.follow:has-text("Following")');
await pg.goto(B + '/#/saved?tab=following'); await pg.waitForSelector('.mine'); ok((await pg.locator('.mine').first().innerText()).includes(item.seller.name), 'followed seller listed');
ok(!pg.errs.length, 'no console errors (buyer)', pg.errs.slice(0, 3)); ok(!guest.errs.length, 'no console errors (guest viewer)', guest.errs.slice(0, 3));
await br.close(); console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
