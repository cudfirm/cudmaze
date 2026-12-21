// Stage 1.5 checks. TEST_PROFILE=hardening (Turnstile on, OTP_DAILY_CAP=2) or TEST_PROFILE=unconfigured (no providers).
const B = process.env.TEST_BASE || 'http://localhost:8788', profile = process.env.TEST_PROFILE;
let pass = 0, failn = 0; const ok = (c, m) => { if (c) pass++; else { failn++; console.log('  FAIL:', m); } };
const call = async (p, o = {}) => { const r = await fetch(B + p, { method: o.method || 'GET', redirect: 'manual', headers: o.body ? { 'Content-Type': 'application/json' } : {}, body: o.body ? JSON.stringify(o.body) : undefined }); let d = null; try { d = await r.clone().json(); } catch {} return { r, d }; };

console.log('▸ files that must not be public');
for (const p of ['/audit.txt', '/DEPLOY.md', '/PHASE1_REPORT.md', '/migrations/0001_foundation.sql', '/database-setup/STEP-1-create-tables.sql', '/wrangler.migrations.toml', '/tests/api.test.mjs',
  '/scripts/build_migrations.py', '/.git/config', '/.git/HEAD', '/%2egit/config', '/css/..%2f.git/config', '/img/%2e%2e%2f.git/config', '/css/..%2faudit.txt', '/.vscode/settings.json', '/legacy/index.html', '/legacy/users/login.html', '/js/script.js', '/js/market.js', '/Terms/terms.txt', '/package.json', '/functions/api/%5B%5Bpath%5D%5D.js'])
  ok((await call(p)).r.status === 404, p + ' should be 404');
console.log('▸ files that must stay public');
for (const [p, t] of [['/', 'text/html'], ['/index.html', 'text/html'], ['/sw.js', 'javascript'], ['/manifest.webmanifest', ''], ['/js/app/main.js', 'javascript'], ['/css/app.css', 'css'], ['/img/logo.webp', 'image'],
  ['/Terms/' + encodeURIComponent('15) Contact Us') + '.txt', 'text'], ['/Terms/' + encodeURIComponent('01) Our Website and Services') + '.txt', 'text']]) {
  const r = (await call(p)).r; ok((r.status === 200 && r.headers.get('content-type').includes(t)) || (p === '/index.html' && r.status === 308), `${p} public (${r.status})`);
}
console.log('▸ media route');
ok((await call('/api/media/listings/x.webp')).r.status === 404, 'no MEDIA binding -> 404 (not 401)');
ok((await call('/api/media/..%2f..%2fsecret')).r.status === 404, 'traversal -> 404');
ok((await call('/api/media/other/x.webp')).r.status === 404, 'outside listings/ -> 404');

if (profile === 'hardening') {
  console.log('▸ Turnstile + daily OTP cap');
  let { d } = await call('/api/config'); ok(d.auth.turnstileSiteKey === 'ts-site', 'config exposes site key only');
  ok(!JSON.stringify(d).includes('ts-secret'), 'secret never exposed');
  let x = await call('/api/auth/phone/start', { method: 'POST', body: { phone: '+2348011110001' } }); ok(x.r.status === 400, 'no token rejected: ' + x.r.status);
  x = await call('/api/auth/phone/start', { method: 'POST', body: { phone: '+2348011110001', turnstileToken: 'bad' } }); ok(x.r.status === 400, 'bad token rejected: ' + x.r.status);
  const s = []; for (const n of [2, 3, 4]) s.push((await call('/api/auth/phone/start', { method: 'POST', body: { phone: '+234801111000' + n, turnstileToken: 'good' } })).r.status);
  ok(s[0] === 200 && s[1] === 200 && s[2] === 503, 'daily cap (2) then 503: ' + s);
}
if (profile === 'unconfigured') {
  console.log('▸ unconfigured providers');
  let { d } = await call('/api/config'); ok(d.auth.google === false && d.auth.phone === false && d.auth.turnstileSiteKey === null, 'config shows nothing configured');
  ok((await call('/api/auth/phone/start', { method: 'POST', body: { phone: '+2348011110001' } })).r.status === 503, 'phone start 503');
  ok((await call('/api/auth/google/start')).r.status === 503, 'google start 503');
  ok((await call('/api/listings')).r.status === 200 && (await call('/api/listings')).d.total === 52, 'browsing still works');
}
console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
