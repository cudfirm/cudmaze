// One-command test runner:  npm test   (needs Node 20+; installs nothing globally; uses the local wrangler from devDependencies)
// For each profile: fresh local D1 -> migrations -> mock providers + `wrangler pages dev` -> run suite -> shut down.
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const WR = process.env.WRANGLER_BIN || 'npx wrangler'; const UUID = '00000000-0000-0000-0000-000000000000';
const PORT = 8788, MOCK_PORT = 9911, MOCK = `http://localhost:${MOCK_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.argv[2];
const b = (o) => Object.entries(o).flatMap(([k, v]) => ['--binding', `${k}=${v}`]);
const PROVIDERS = { OTP_PROVIDER: 'termii', TERMII_API_KEY: 'k', TERMII_SENDER_ID: 'CUDMAZE', TERMII_BASE_URL: MOCK, AUTH_SECRET: 'testsecret-testsecret', GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 's', GOOGLE_AUTH_URL: MOCK + '/auth', GOOGLE_TOKEN_URL: MOCK + '/token' };
const PROFILES = [
  { name: 'api', script: 'tests/api.test.mjs', env: PROVIDERS },
  { name: 'listings', script: 'tests/listings.test.mjs', env: PROVIDERS },
  { name: 'buyer', script: 'tests/buyer.test.mjs', env: PROVIDERS },
  { name: 'buyer-ui', script: 'tests/buyer-ui.test.mjs', env: PROVIDERS },
  { name: 'lifecycle', script: 'tests/lifecycle.test.mjs', env: PROVIDERS },
  { name: 'life-ui', script: 'tests/life-ui.test.mjs', env: PROVIDERS },
  { name: 'messaging', script: 'tests/messaging.test.mjs', env: PROVIDERS },
  { name: 'chat-ui', script: 'tests/chat-ui.test.mjs', env: PROVIDERS },
  { name: 'reviews', script: 'tests/reviews.test.mjs', env: PROVIDERS },
  { name: 'reviews-ui', script: 'tests/reviews-ui.test.mjs', env: PROVIDERS },
  { name: 'special', script: 'tests/special.test.mjs', env: PROVIDERS },
  { name: 'special-ui', script: 'tests/special-ui.test.mjs', env: PROVIDERS },
  { name: 'hardening', script: 'tests/hardening.test.mjs', env: { ...PROVIDERS, TURNSTILE_SECRET: 'ts-secret', TURNSTILE_SITE_KEY: 'ts-site', TURNSTILE_VERIFY_URL: MOCK + '/siteverify', OTP_DAILY_CAP: '2' } },
  { name: 'unconfigured', script: 'tests/hardening.test.mjs', env: {} },
  { name: 'wizard', script: 'tests/wizard.test.mjs', env: PROVIDERS },
  { name: 'browser', script: 'tests/browser.test.mjs', env: {} },
].filter((p) => !only || p.name === only);

const kill = (c) => { try { process.platform === 'win32' ? execSync(`taskkill /pid ${c.pid} /T /F`, { stdio: 'ignore' }) : process.kill(-c.pid, 'SIGKILL'); } catch { try { c.kill('SIGKILL'); } catch {} } };
let failed = 0;
// Front-end build check first: esbuild parses the browser code the way a browser does (stricter than `node --check`).
try { const out = join(mkdtempSync(join(tmpdir(), 'cudmaze-build-')), 'main.js'); execSync(`${process.env.ESBUILD_BIN || 'npx esbuild'} js/app/main.js --bundle --format=esm --outfile="${out}"`, { cwd: root, stdio: 'pipe' }); console.log('front-end build check: ok'); execSync(`${process.env.ESBUILD_BIN || 'npx esbuild'} "functions/api/[[path]].js" --bundle --format=esm --platform=neutral --outfile="${out}.fn.js"`, { cwd: root, stdio: 'pipe' }); console.log('server build check: ok'); }
catch (e) { console.log('front-end build check FAILED:\n' + (e.stdout || '') + (e.stderr || '')); process.exit(1); }
for (const p of PROFILES) {
  const dir = mkdtempSync(join(tmpdir(), 'cudmaze-test-')), state = join(dir, 'd1'), cfg = join(dir, 'wrangler.test.toml');
  writeFileSync(cfg, `name = "cudmaze-test"\ncompatibility_date = "2024-11-01"\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "cudmaze-db"\ndatabase_id = "${UUID}"\nmigrations_dir = ${JSON.stringify(join(root, 'migrations'))}\n`);
  console.log(`\n=== profile: ${p.name} ===`);
  execSync(`${WR} d1 migrations apply cudmaze-db --local --config "${cfg}" --persist-to "${state}"`, { cwd: root, stdio: 'ignore' });
  const mock = spawn(process.execPath, ['tests/mock-providers.mjs'], { cwd: root, stdio: 'ignore', detached: process.platform !== 'win32', env: { ...process.env, G_EMAIL_FILE: join(dir, 'g_email') } });
  const srv = spawn(`${WR} pages dev . --port ${PORT} --d1 DB=${UUID} --persist-to "${state}" --r2 MEDIA ${b(p.env).join(' ')}`, { cwd: root, shell: true, stdio: 'ignore', detached: process.platform !== 'win32' });
  let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(1500); try { up = (await fetch(`http://localhost:${PORT}/api/config`)).ok; } catch {} }
  if (!up) { console.log('server did not start'); failed++; } else {
    try { execSync(`node ${p.script}`, { cwd: root, stdio: 'inherit', env: { ...process.env, TEST_PROFILE: p.name, TEST_BASE: `http://localhost:${PORT}`, TEST_MOCK: MOCK, TEST_CONFIG: `"${cfg}"`, TEST_STATE: `"${state}"`, WRANGLER_BIN: WR } }); }
    catch { failed++; }
  }
  kill(srv); kill(mock); await sleep(1500); try { rmSync(dir, { recursive: true, force: true }); } catch {}
}
console.log(failed ? `\n${failed} profile(s) FAILED` : '\nAll profiles passed'); process.exit(failed ? 1 : 0);
