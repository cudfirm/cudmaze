# CUDMAZE — deployment & configuration (Phase 1)

Hosting stays **Cloudflare Pages + Pages Functions + D1**. No Supabase, no Firebase, no standalone Worker app.

## 1. Database (D1) — one time
Your database `cudmaze-db` and its `DB` binding already exist. Phase 1 adds tables **without touching the old ones**
(`users`, `sessions`, `carts`, `login_attempts` stay in place, unused).

```bash
# from the project folder, after `npm i -g wrangler` (or use npx)
# 1) put your real D1 database id into wrangler.migrations.toml  (Dashboard > D1 > cudmaze-db > id)
npx wrangler d1 migrations apply cudmaze-db --remote --config wrangler.migrations.toml
```
This applies, in order: `0001_foundation.sql` (accounts, auth, profiles, sellers, categories, listings, images, packages),
`0002_seed_taxonomy.sql` (17 categories + subcategories, 7/14/30-day packages), `0003_import_catalogue.sql`
(your original 52 products/services + 13 sellers become real listings). Migrations are tracked and safe to re-run.

`wrangler.migrations.toml` is deliberately **not** called `wrangler.toml`, so Pages keeps managing bindings from the dashboard.
Do **not** add a `wrangler.toml`/`wrangler.jsonc` unless it lists the D1 binding with the real id.

No console-pasting is needed any more. (If you prefer the dashboard console, paste the three files in order.)

## 2. Environment variables / secrets
Pages project → **Settings → Variables and Secrets** (add as **Secret** where marked). Redeploy after changing them.
The site works without any of these (browse, search, listings); sign-in methods simply show as "not configured".

| Name | Needed for | Notes |
|---|---|---|
| `GOOGLE_CLIENT_ID` | Google sign-in | OAuth 2.0 Web client |
| `GOOGLE_CLIENT_SECRET` (secret) | Google sign-in | |
| `SITE_URL` | optional | e.g. `https://cudmaze.pages.dev` — only if the redirect URL must differ from the request origin |
| `AUTH_SECRET` (secret) | Phone OTP via Termii | any long random string; used to key-hash codes |
| `OTP_PROVIDER` | Phone sign-in | `termii` or `twilio` |
| `TERMII_API_KEY` (secret), `TERMII_SENDER_ID` | Termii | sender ID must be approved by Termii/NCC; optional `TERMII_BASE_URL` (your account's base URL), `TERMII_CHANNEL` (`generic` default, or `dnd`) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (secret), `TWILIO_VERIFY_SERVICE_SID` | Twilio Verify | alternative to Termii |

**Google setup:** Google Cloud Console → APIs & Services → Credentials → *Create OAuth client ID* → *Web application*.
Authorised redirect URI: `https://<your-domain>/api/auth/google/callback` (add one per domain: `*.pages.dev`, custom domain).
Configure the consent screen (app name CUDMAZE, scopes `openid email profile`) and publish it.

**Phone OTP setup:** create a Termii (or Twilio Verify) account, get the credentials above. Codes are 6 digits, valid 10 minutes,
max 5 attempts, 3 requests per phone per 15 min, 10 per IP per hour. Termii codes are stored only as an HMAC; Twilio Verify keeps the code itself.

## 3. Making yourself an administrator
Admin rights are set **only on the server**. After you sign in once, run in the D1 console (replace the phone/email):
```sql
UPDATE accounts SET role='admin' WHERE phone='+2348012345678';   -- or WHERE email='you@gmail.com'
```
(The admin dashboard itself is a later phase; `role` is already enforced server-side.)

## 4. Other bindings (later phases)
`MEDIA` (R2 bucket) for user-uploaded images — Phase 2. Nothing to configure in Phase 1.

## 5. Listing expiry — what is and isn't automatic
* **Enforced on every request, on the server:** public search, feeds, categories and detail pages only return listings whose
  `expires_at` is in the future and whose status is live; expired ones show as read-only history with no contact/purchase actions.
  API responses are `Cache-Control: no-store` and the service worker never touches `/api/*`, so a cached page can never keep an expired listing purchasable.
* **Not automatic yet (Phase 2):** flipping the stored status to `expired`, owner notifications and the 72h/24h reminders need a
  scheduled job. Pages Functions have no cron triggers, so this will be a **separate scheduled Worker** (documented then) — not a change of hosting.
* Imported catalogue listings are set to expire 365 days after the migration so they don't vanish before renewals exist.

## 6. Local testing
```bash
npx wrangler d1 migrations apply cudmaze-db --local --config wrangler.migrations.toml
npx wrangler pages dev . --d1 DB=<any-uuid> [--binding NAME=value ...]
```
See `tests/README.md` for the automated API and browser tests.

## 7. Notes
* Old app archived in `legacy/` (safe to delete). Terms text files in `Terms/` are served at `#/terms` and still describe the old model — review them with counsel before payments go live.
* Catalogue product photos are the original emoji-style placeholders; replace them when real photos exist (Phase 2 uploads).
* Sellers imported from the original catalogue are marked **unverified** and contact via the platform WhatsApp number stored in the `settings` table (`catalogue_whatsapp`).
