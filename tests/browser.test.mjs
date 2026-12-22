// Browser smoke test (Chromium): phone 390px, tablet 820px, desktop 1360px. Run via `npm run test:browser`.
// First time: `npx playwright install chromium`. Or set CHROMIUM_PATH to an existing Chrome/Chromium binary.
let pw; try { pw = await import('playwright'); } catch { pw = await import('playwright-core'); }
const B = process.env.TEST_BASE || 'http://localhost:8788';
let pass = 0, failn = 0; const ok = (c, m, x = '') => { if (c) pass++; else { failn++; console.log('  FAIL:', m, x); } };
const br = await pw.chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const VIEWS = { phone: [390, 844], tablet: [820, 1180], desktop: [1360, 860] };
for (const [label, [w, h]] of Object.entries(VIEWS)) {
  console.log('▸ ' + label);
  const pg = await (await br.newContext({ viewport: { width: w, height: h } })).newPage(); const errs = [], bad = [];
  pg.on('console', (m) => m.type() === 'error' && errs.push(m.text())); pg.on('pageerror', (e) => errs.push(String(e)));
  pg.on('response', (r) => r.status() >= 400 && !r.url().includes('/api/auth/me') && bad.push(r.status() + ' ' + r.url()));
  const wide = w >= 900, sel = wide ? '#sidebar button.side-create' : '#bottomnav button.create';
  await pg.goto(B + '/'); await pg.waitForSelector('.hero');
  ok((await pg.locator('.hero h1').innerText()).startsWith('Possibilities'), 'home hero');
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal overflow');
  ok(await pg.locator('a[href^="#/listing/"]').count() >= 5, 'home listing links');
  ok(await pg.locator(wide ? '#sidebar' : '#bottomnav').isVisible() && !(await pg.locator(wide ? '#bottomnav' : '#sidebar').isVisible()), 'nav layout');
  await pg.goto(B + '/#/explore'); await pg.waitForSelector('#results a[href^="#/listing/"]');
  ok(await pg.locator('#results a[href^="#/listing/"]').count() >= 8, 'explore results');
  await pg.goto(B + '/#/explore?q=charger'); await pg.waitForTimeout(1200);
  ok((await pg.locator('#results').innerText()).toLowerCase().includes('charger'), 'search');
  await pg.goto(B + '/#/listing/fast-charger-33w'); await pg.waitForTimeout(1500);
  ok((await pg.locator('#view').innerText()).toLowerCase().includes('charger'), 'listing detail');
  for (const [r, t] of [['#/signin', 'not configured'], ['#/profile', 'sign in'], ['#/chats', 'sign in'], ['#/create/sale', 'sign in'], ['#/terms', 'terms'], ['#/s/play', 'phase'], ['#/nope', '']]) {
    await pg.goto(B + '/' + r); await pg.waitForTimeout(600); ok((await pg.locator('#view').innerText()).toLowerCase().includes(t), 'route ' + r);
  }
  await pg.goto(B + '/#/terms'); await pg.waitForTimeout(500); ok(await pg.locator('#view details').count() === 15, 'terms shows 15 sections', await pg.locator('#view details').count());
  await pg.goto(B + '/'); await pg.waitForSelector('.hero');
  await pg.locator(sel).click(); await pg.waitForSelector('.sheet.on'); ok(await pg.locator('.sheet .action').count() === 8, 'create sheet 8 actions');
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(500); ok(await pg.locator('.sheet.on').count() === 0, 'Esc closes sheet');
  if (wide) { const t0 = await pg.evaluate(() => document.documentElement.dataset.theme); await pg.locator('button[aria-label="Toggle dark mode"]:visible').first().click(); await pg.reload(); await pg.waitForSelector('.hero'); ok(await pg.evaluate(() => document.documentElement.dataset.theme) !== t0, 'theme persists'); }
  for (const r of ['#/', '#/explore', '#/signin', '#/saved', '#/cart']) { await pg.goto(B + '/' + r); await pg.waitForTimeout(500); const t = await pg.evaluate(() => document.body.innerText); ok(!/(^|\s)(null|undefined|false)(\s|$)/.test(t), 'no stray null/undefined/false text on ' + r); }
  ok(!errs.length, 'no console errors', errs.slice(0, 3)); ok(!bad.length, 'no failed requests', bad.slice(0, 3));
}
await br.close(); console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
