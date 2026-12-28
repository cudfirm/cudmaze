# CUDMAZE — deployment & configuration (Phase 1)

Hosting stays **Cloudflare Pages + Pages Functions + D1**. No Supabase, no Firebase, no standalone Worker app.

## 1. Database (D1) — one time
Your database `cudmaze-db` and its `DB` binding already exist. The migrations are additive (`IF NOT EXISTS` / `INSERT OR IGNORE`).
(The production database was built from the `database-setup/` files and contains no legacy tables; if you ever have one with
`users`/`sessions`/`carts`/`login_attempts`, they are left untouched and unused.)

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
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` (secret) | Bot check on phone sign-in | Cloudflare Turnstile widget keys. **Set both or neither.** When set, a valid token is mandatory for `/api/auth/phone/start` |
| `OTP_DAILY_CAP` | Spend ceiling | Max SMS codes per UTC day across the whole site (default 300). Hard stop against SMS-pumping |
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

## 8. Public files protection (Stage 1.5)
`functions/_middleware.js` + `_routes.json` return 404 for repository/internal paths (`.git`, `legacy/`, `migrations/`, `tests/`, `DEPLOY*.md`, `audit.txt`, …) **whatever the Pages build-output directory is**.
Trade-off: `_routes.json` sends every request through Functions, so static hits count toward the Pages Functions request quota (free plan: 100,000/day).
Cleaner long-term fix (one-time dashboard change): move the website files into a `public/` folder, set *Build output directory* to `public`, then delete `functions/_middleware.js` and `_routes.json`.
Do not make that change without re-testing; `functions/` must stay at the project root.

## 9. Tests
`npm install` then `npm test` (API 67 checks, hardening 38+, browser 58). `npx playwright install chromium` once for the browser profile. See `tests/README.md`.

## 10. Phase 2A setup (listings, uploads, moderation)
**a) Database — one new migration, additive only.** Apply `migrations/0004_listing_management.sql` (console users: paste `database-setup/STEP-4-listing-management.sql` **once**).
It adds `moderation` columns to `listings` (every existing listing becomes `approved`, so nothing disappears) and the `uploads`, `reports` and `moderation_actions` tables.
It was rehearsed on a database built from the STEP files: 52 listings stayed active. Running it twice fails safely with "duplicate column name" and changes nothing.
Back up first if you like: `wrangler d1 export cudmaze-db --remote --output backup.sql`.

**b) Photo uploads — create an R2 bucket and bind it.** Without this, everything works except photo upload (the wizard shows a clear message).
Dashboard → R2 → *Create bucket* (e.g. `cudmaze-media`, keep it **private**) → Pages project → Settings → Functions → *R2 bucket bindings* → variable name **`MEDIA`** → that bucket (add to Production and Preview).
Images are served only through `/api/media/…`, which allows vetted image types under `listings/` and nothing else. Limits: JPEG/PNG/WebP, 5 MB, 8 per listing, 40 uploads/hour.

**c) First administrator.** Roles are never settable from the site. After you have signed in once, run (replace the email or phone):
`wrangler d1 execute cudmaze-db --remote --command "UPDATE accounts SET role='admin' WHERE email='you@example.com'"`
Then open `#/admin` (also linked from your profile). Non-staff get a plain "page not found".

**d) What happens to listings**
- Publishing is free for now (all packages cost 0). A package with a price waits as `pending_payment` until Phase 4.
- Ideas, brands/businesses, and anything matching the starter content filter are held for review; others go live at once.
- Three independent reports hold a listing for review, but never one an admin has already approved.
- Expired listings leave search the moment time is up (checked on every read). Renewals and reminders are Phase 2C.

## 11. Phase 2B setup (buyer tools)
**Database:** apply `migrations/0005_buyer_tools.sql` (console: `database-setup/STEP-5-buyer-tools.sql`). It only adds six tables (`favourites`, `collections`, `collection_items`, `cart_items`, `follows`, `saved_searches`) and is safe to run twice.
**No new secrets, bindings or Cloudflare settings are needed.**
**Behaviour to know:** favourites and the cart work without an account (kept in the browser) and move into the account at first sign-in. Only items *for sale* with a fixed price can go in the cart; rentals, services and swaps are contacted directly. Checkout and payment are Phase 4: until then the cart gives each seller a ready-written WhatsApp order message.

## 12. Phase 2C setup (notifications, renewals, dashboards)
**Database:** apply `migrations/0006_lifecycle.sql` (console: `database-setup/STEP-6-lifecycle.sql`). Three new tables, safe to run twice. Apply it **before** deploying this version.
**No new secrets, bindings or Cloudflare settings are needed.**
**How expiry works without a timer:** Cloudflare Pages has no scheduler, so the site runs its housekeeping itself. At most once every 10 minutes, a normal page load (or opening notifications / My listings) marks listings "ending soon" or "expired" and creates the 3-day and 24-hour reminders and the "expired" notice. Expired listings are *always* hidden from search and cannot be bought, even if no housekeeping has run yet, because that is checked on every read.
**Limitation:** if nobody visits the site for a while, reminders are created late (when the next visitor arrives). If you ever need exact timing, a small scheduled Cloudflare Worker can call the same housekeeping; it is optional.
**Reminders are in-app only** (bell icon). Emailing or texting reminders needs an email/SMS service, which is not configured.
**Renewals** are free for now, allowed when 7 days or fewer are left or after expiry, and add time after the current end date (never create a duplicate listing). Paid renewals wait for Phase 4.

## 13. Phase 3A setup (messaging)
**Database:** apply `migrations/0007_messaging.sql` (console: `database-setup/STEP-7-messaging.sql`): five new tables (`conversations`, `messages`, `blocks`, `user_reports`, plus an index). Safe to run twice. Do it *before or right after* deploying: until it is applied only the Chats screens report an error; the rest of the site is unaffected.
**Photos in chats** use the same private R2 bucket (`MEDIA`) under `chat/…`. They are never served by the public media route; only the two people in the conversation can open them.
**Staff tools:** `#/admin` now also lists reported people (dismiss, or suspend with a note) and suspended accounts (restore). Suspending signs the person out everywhere immediately. Staff accounts cannot be suspended there.
**Safety defaults:** a blocked person is never told they were blocked; 20 new conversations/day and 60 messages/hour per member; photos 5 MB, JPEG/PNG/WebP only.

## 14. Phase 3B setup (reviews)
**Database:** apply `migrations/0008_reviews.sql` (console: `database-setup/STEP-8-reviews.sql`): `deals`, `reviews`, `review_reports`. Safe to run twice. If steps 7 and 8 are both still pending, use the combined file `STEP-7-and-8-console.sql` (comment-free, safe to paste, safe to run twice).
**How reviews stay honest (no payments yet):** a review is only possible on a *deal*. A deal exists only after the **seller** confirms it from a chat about that listing, and only if both people have written in that chat and neither has blocked the other. One deal per buyer per listing; one review per deal; the buyer can edit for 14 days; the seller can reply once; anyone can report a review and staff can hide it (hidden reviews leave the public list and the averages). 1–2 star reviews must say what went wrong.
**Known limit:** a seller could confirm deals with friends. The two-way conversation requirement, rate limits (20 deals/day), reporting and staff hiding reduce this but do not make it impossible. When payments arrive (Phase 4), deals will be created automatically from paid orders instead.

## 15. Phase 3C setup (special sections, tickets)
**Database:** apply `migrations/0009_event_tickets.sql` (console: `database-setup/STEP-9-event-tickets.sql`), one new table. If step 8 is also pending use `STEP-8-and-9-console.sql` (comment-free, safe to paste, safe to run twice). Ratings on cards and ticket counts degrade quietly if the tables are missing.
**Tickets without payments:** an organiser agrees payment with the buyer in chat, then taps **Issue tickets**. The buyer gets a QR code and a 16-character code in *My tickets*. At the door the organiser opens **Event desk** (from My listings) and types or pastes the code. Each code works once (two phones scanning at the same instant cannot both succeed); cancelled tickets free their place; capacity cannot be exceeded. When payments arrive (Phase 4), tickets will be issued automatically on payment.
**QR library:** `js/vendor/qrcode.js` is the MIT-licensed *qrcode-generator* 2.0.4, unmodified (see `js/vendor/README.txt`).
**Camera scanning is not built yet**: check-in is by typing or pasting the code. The codes are plain text, so a scanner can be added later without changing tickets.
