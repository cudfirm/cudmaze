# CUDMAZE — Project Recovery Audit

**Audit date:** 20 December 2026
**Scope:** Read-only audit of the uploaded `cudmaze.zip`, a local re-run of the tests, and read-only SELECT queries against the live D1 database `cudmaze-db`.
**No application code, database content, bindings, secrets or Git history were changed.** Test dependencies (wrangler, Playwright/Chromium) were installed in a scratch folder outside the project, and the local test database lived in `/tmp`.

---

## 0. Headline findings

1. **The workspace is the correct CUDMAZE project.** The remote is `github.com/cudfirm/cudmaze`, and local `main` equals `origin/main` at `d8b4c8b`. It is the Phase 1 rebuild (Pages Functions + D1), not another project.
2. **Development has reached the end of Phase 1 and nothing beyond it.** The read side of the listing engine is complete and verified. Nothing in Phases 2–6 is implemented. Several of those features exist only as "coming in Phase N" pages or as unused database columns.
3. **The production database matches the code exactly.** I queried the live D1: 14 tables, 52 listings, 13 sellers, 52 images, 17 categories, 63 subcategories, 6 packages. These are the same counts I got from applying the migrations locally.
4. **Nobody has ever signed in on production.** The live database has 0 accounts and 0 sessions. Google and phone sign-in have never been exercised against real providers, and I could not see whether the credentials are configured.
5. **The previous report's API claim reproduces.** Running the repo's own test suite gave 67 passed, 0 failed. Its browser claim (24/24) cannot be reproduced because no browser test code is in the repo.
6. **There are real risks to fix before Phase 2:**
   - the repository root is probably published as the website;
   - phone OTP is open to SMS-pumping abuse;
   - all 52 catalogue listings expire on 20 Dec 2027 with no renewal path;
   - three working-tree changes need a decision.

   Details are in sections 12 and 5.

---

## 1. Confirmed project identity

| Check | Result |
|---|---|
| Git root | `/cudmaze` (inside the zip) |
| Remote | `origin` → `https://github.com/cudfirm/cudmaze.git` ✅ matches expected |
| Branch | `main`, tracking `origin/main`, 0 ahead / 0 behind |
| Latest commit | `d8b4c8b` "Modified v1", 2026-12-20 08:02 (+01:00), David Charles |
| Architecture | Static HTML/CSS/JS (vanilla ES modules, hash router) + Cloudflare Pages Functions + D1 ✅ |
| Other platform config | No `wrangler.toml`/`wrangler.jsonc` in the repo (deliberate). `wrangler.migrations.toml` is for local/CLI migrations only, and its database ID is still a placeholder |
| Unrelated-project contamination | None in code. One stray notes file (`audit.txt`) is unrelated, see §5 |

**Other remote branches:** `cloudflare/workers-autoconfig`, `update_worker_name_to_cudmaze` and `v0/cudfirm-94fd6339`. They share **no common history** with `main`. They are older scaffolds from May–June 2026 (Workers autoconfig and a v0 branch). I did not examine them in depth and did not touch them.

---

## 2. Git state

**History on `main` (8 commits):**

| Commit | Date | Message | What it did |
|---|---|---|---|
| `13a0ae5` | 2026-11-02 | Replace website with new CUDMAZE version | Original static site |
| `6daefb2` / `61c4c33` / `f07848c` | 2026-11-03 | Version 3 / Updated Year / Light theme first and grid layout | Original site iterations |
| `c460b89` | 2026-11-21 | Version reorganized and cleaned | |
| `d850c62` | 2026-11-24 | Migrate to Cloudflare Pages Functions | `worker.js` → `functions/api/[[path]].js`; removed `wrangler.jsonc`, `.assetsignore` |
| `d455a85` | 2026-12-20 07:25 | Update CUDMAZE project files | **The entire Phase 1 rebuild (59 files, +9,489 / −2,534)** |
| `d8b4c8b` | 2026-12-20 08:02 | Modified v1 | One `<noscript>` wording change in `index.html` |

So **only two commits sit on top of the Phase 1 report's baseline**, and the second changes a single sentence.

**Uncommitted working tree (4 entries, no untracked files):**

| File | What it really is | Intentional? | Recommendation |
|---|---|---|---|
| `.vscode/settings.json` (deleted) | Editor settings: a spell-check word list from the old catalogue and word-wrap. Not used by the site | Probably accidental or editor cleanup | Harmless. Restore it or commit the deletion; decide with you |
| `js/script.js`, `legacy/js/script.js`, `legacy/index.html` (modified) | **Line-ending changes only (LF → CRLF).** `git diff -w --ignore-cr-at-eol` shows zero content difference | Accidental, from Windows `core.autocrlf` or the editor | Do not commit them as "changes". Fix with a `.gitattributes` file in a later step, and discard only with your approval |

I ran no destructive Git command. Nothing was reset, cleaned or deleted.

---

## 3. Current application architecture

```
index.html                  shell (one page, hash-routed SPA, no inline JS/CSS)
js/app/*.js                 ES modules: main (router), shell (nav/search), views-home, views-browse,
                            views-account, state, api, ui, dom, sections   (~620 lines)
css/app.css, icons.css      design system (forest/sage/cream/gold/charcoal, light + dark), self-hosted fonts/icons
functions/api/[[path]].js   single catch-all API route (/api/*)
functions/_lib/             auth.js (sessions, OTP, Google OAuth+PKCE), listings.js (queries/expiry), util.js
migrations/0001-0003        D1 schema, taxonomy seed, catalogue import
sw.js, manifest.webmanifest PWA (network-first HTML, SWR assets, never touches /api)
_headers                    CSP, nosniff, referrer, no-store on /api, cache rules
tests/                      api.test.mjs (67 checks) + mock-providers.mjs
legacy/                     archived original site (not used by the app)
```

**API surface (13 endpoints):**
- **Public:** `GET /api/config`, `/api/categories`, `/api/home`, `/api/listings`, `/api/listings/:id`, `/api/sellers/:slug`, and `POST /api/listings/:id/view`.
- **Auth:** `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/phone/start` and `/verify`, `GET /api/auth/google/start` and `/callback`.
- **Signed-in:** `PUT /api/me/profile`, `POST` and `PUT /api/me/seller`.

There are **no endpoints** to create, edit or delete a listing, upload media, favourite, add to a cart, message, pay or review. `/api/media/*` does not exist (see §12, item 8).

**Security controls verified in code:**
- Sessions are an HttpOnly, SameSite=Lax cookie holding a random token, stored only as a SHA-256 hash.
- Writes require an Origin match and a JSON content type.
- Ownership always comes from the session, and the client can never set `role`.
- All SQL is parameterised, and search is LIKE-escaped.
- Expiry is enforced in SQL on every public read.
- OAuth uses PKCE, state and nonce, and the state is single-use (`DELETE … RETURNING`).
- OTP codes are single-use, HMAC-hashed, attempt-limited and rate-limited.
- The frontend never uses `innerHTML`, `eval` or string `style` attributes, so the CSP holds.

---

## 4. Database architecture

**Production D1 `cudmaze-db`** (id `b7d335b3…`, created 2026-12-20 06:44 UTC, ~232 KB):

- **14 tables, all additive from `0001`:** `accounts`, `auth_identities`, `auth_sessions`, `verification_records`, `oauth_states`, `rate_limits`, `profiles`, `seller_profiles`, `categories`, `subcategories`, `listing_packages`, `listings`, `listing_images`, `settings`.
- **Rows:** 52 listings, 13 sellers, 52 images, 17 categories, 63 subcategories, 6 packages, 2 settings, 0 accounts, 0 sessions. All 52 listings are `active` and unexpired.
- **Indexes:** 7 on `listings`, plus the identity, session, image, email and phone indexes.
- **Prices and money:** integer kobo. Package prices are all 0 (placeholders).

**Observations:**
- **`d1_migrations` table is absent.** The database was built by pasting the `database-setup/STEP-*.sql` files into the console, which are byte-identical to the migrations. The result is correct, but `wrangler d1 migrations apply` has no history to track. A first-time run would re-apply `0001–0003`. These are `IF NOT EXISTS` / `INSERT OR IGNORE`, so it should be safe, but test it on a branch database first.
- **Legacy tables are absent.** `DEPLOY-REFERENCE.md` says the old `users`, `sessions`, `carts` and `login_attempts` tables "stay in place". They do not exist in this database, which looks like a fresh one. The docs are wrong on this point.
- **Schema is ahead of the code.** It already has columns for later phases: `status` values `draft`/`pending_payment`, `package_id`, `payment_reference`, `variations`, `contact_prefs`, `images.storage='r2'`, and `duration_days`. There are no tables yet for carts, favourites, collections, messages, reviews, payments or ads.

**Catalogue expiry cliff:** all 52 imported listings expire at **1829288519 = 20 Dec 2027**, because the import gave them 365 days. Without renewals (Phase 2) the whole marketplace goes empty on that date.

---

## 5. Items found in the repository that need attention

| Item | Finding |
|---|---|
| `audit.txt` | A personal to-do/notes file about a **different website** (Netlify forum, Google-Sheet contact form, "Explore tab (Portfolios)"). It is tracked in Git and, per §12, probably public. It looks like the cross-project mix-up you described. Not deleted, awaiting your decision |
| `js/script.js`, `js/market.js`, `js/sw.js`, `css/styles.css`, `css/success.css` (repo root) | Unreferenced leftovers of the old site. All but `market.js` are identical to their `legacy/` copies. **`js/market.js` is an older, stale version.** `legacy/js/market.js` has newer WhatsApp hand-off fixes. Nothing in the live app loads any of them |
| `legacy/` | Old site, still served publicly. Its README says it is safe to delete. Not deleted |
| `Terms/` | Only **10 of 15** term files are wired into `#/terms` (sections 11–15, including "Contact Us", never display). The text still describes the old username/password model |
| `DEPLOY.md` vs `DEPLOY-REFERENCE.md` | Contradict each other: console-paste vs `wrangler migrations`. `DEPLOY.md` also refers to "cudmaze-phase1.zip" and an existing legacy DB |
| No `package.json`, lockfile or CI | Tests need wrangler, installed ad hoc. There is no `npm test` |

---

## 6–11. Feature-by-feature status

**Status key:**
1. Complete and verified
2. Implemented but not fully tested
3. Partially implemented
4. Designed but not implemented (schema or stub only)
5. Not implemented
6. Implemented but broken
7. Requires external configuration

"Verified" means I observed it working in this audit: the repo's 67 API checks re-run locally, my own Chromium smoke test, or the live database queries. Chromium was used at 390, 820 and 1360 px. It is emulation only, not real devices.

### Phase 1 — Core transformation

| Feature | Status | Evidence / notes |
|---|---|---|
| Responsive interface | **1** | 3 viewports: no horizontal overflow, no console errors, no failed requests. Bottom nav below 900 px, sidebar at 900 px and up. Chromium only |
| Homepage redesign | **1** | Hero, categories, bento, 25 listing links render. Sections de-duplicate |
| Universal search | **1** | `?q=charger` returns results in the UI. API search, filters, pagination and injection safety pass. LIKE-based, fine at this size; plan FTS5 later |
| Discovery feed (`/api/home`) | **1** | Passes API tests. Rentals, ideas, events and wanted rows are empty (0 listings) |
| Navigation | **1** | All 14 routes tested, including 404 and guest-gated routes. Create sheet opens with 8 actions, closes on Esc, and navigates (all 3 viewports) |
| Light/dark themes | **1** | Toggle and persistence verified on desktop. On phone/tablet the toggle lives on the profile page, not re-tested |
| Listing categories | **1** | 17 categories and 63 subcategories live; counts correct |
| Database-driven listings | **1** | Live DB equals migrations; detail pages work, including similar and more-from-seller |
| Existing catalogue migration | **1** | 52 listings, 13 sellers and 52 images, confirmed live and locally. Content is placeholder data (unverified sellers, shared WhatsApp number) |
| User registration & authentication | **7** | Logic passes 67 checks against **mock** Google/SMS providers. Never run against real providers. 0 accounts in production. Needs Google OAuth credentials, a Termii/Twilio account and `AUTH_SECRET` |
| User profiles | **2** | Server rules (uniqueness, ownership, reserved handles) pass API tests. UI form not re-driven by me. Cannot be used on production until sign-in is configured |
| Seller profiles | **2** | Same as above |

### Phase 2 — Marketplace engine

| Feature | Status | Notes |
|---|---|---|
| Listing creation wizard | **4** | `#/create/:type` shows a "Phase 2" placeholder. No endpoint |
| Edit/delete listings | **5** | |
| All transaction types | **3** | 8 types can be read, filtered and displayed. None can be created |
| Product images & uploads | **4** | 52 static images display. Upload path and `/api/media` not implemented |
| Cloudflare R2 | **4** | Schema supports `storage='r2'`. No `MEDIA` binding and no route (§12, item 8) |
| Shopping cart | **5** | Only a comment in `state.js` |
| Favourites | **5** | |
| Collections | **5** | Marketing tile only |
| Buyer dashboard / Seller dashboard | **5** | Profile page only |
| Listing duration | **3** | Columns, 6 packages and the 3-day-length constraint exist. No way to choose one |
| Expiry enforcement | **1 / 5** | **Read-side: verified** (hidden from search, feeds and counts; detail is read-only with no contact). **Status-flip job and reminders: not implemented** |
| Renewals | **5** | Required before 20 Dec 2027 |
| Notifications | **5** | |

### Phase 3 — Social and commercial

| Feature | Status | Notes |
|---|---|---|
| Internal messaging | **5** | "Coming in Phase 3" page; no tables |
| Skills & talents | **3** | Section page + 12 catalogue services; cannot post |
| Ideas & opportunities | **3** | Section exists; 0 listings; cannot post |
| Brands & businesses | **3** | As above |
| Events & tickets | **3** | Category only; no ticketing |
| Wanted Board | **3** | `wanted` type supported; 0 listings; cannot post |
| Swap It | **3** | `exchange` type supported; 0 listings |
| Make It Happen | **4** | Placeholder page |
| Reviews & ratings | **5** | |

### Phase 4 — Monetisation

| Feature | Status | Notes |
|---|---|---|
| Payment gateway | **5** | No provider code |
| Listing packages | **4** | Table seeded; prices 0 |
| Renewal payments | **5** | |
| Advertising packages | **4** | `advertising` rows in `listing_packages` only |
| Featured listings / Sponsored placements | **5** | |
| Transaction records / Seller payments & payouts | **5** | |

### Phase 5 — Entertainment

Play Zone, trivia, daily challenges, Guess the Price, points and rewards, leaderboards and competition management are all **5**. Only a Play Zone placeholder page exists.

### Phase 6 — Advanced ecosystem

- Auctions, live discovery, collaboration tools, advanced recommendations and advanced analytics are all **5**.
- Location-based discovery is **3**: a city-text filter and "Nearby" row only, with no geolocation or distance.

---

## 12. Risks (ordered by priority)

1. **Repository root probably served as the website. Needs verification on the live site.**
   - With `wrangler pages dev .`, the following all returned HTTP 200: `/audit.txt`, `/DEPLOY.md`, `/migrations/*.sql`, `/tests/*`, `/wrangler.migrations.toml`, `/.vscode/settings.json` and even `/.git/config`.
   - On Cloudflare this depends on the Pages build-output-directory setting. I could not inspect that setting or fetch the live URL from here.
   - If the output directory is the repo root, these files are public. Check `https://<your-site>/audit.txt` and `/.git/config`. The usual fix is to serve only a `public/` folder, which is a structural change I will not make without approval.
2. **Phone OTP can be abused (SMS pumping and number-lockout).**
   - There is no CAPTCHA or Turnstile. Only per-phone (3 per 15 min) and per-IP limits apply.
   - Anyone can trigger paid SMS to many numbers, or burn a victim's number quota.
   - Add Cloudflare Turnstile and a per-day spend cap before enabling SMS in production.
3. **Catalogue expiry cliff on 20 Dec 2027** (see §4).
4. **Unverified auth in production.** Real Google and SMS delivery has never been run. Account-merge-by-verified-email and the Google ID-token handling (which skips the signature check, as OIDC allows for a direct token-endpoint response) were only tested against mocks.
5. **Operational hygiene.**
   - `rate_limits` rows are never purged.
   - Expired sessions and OAuth states are cleaned only when someone logs in.
   - Listing status never changes from `active` in the database, so any future admin report must use `effectiveStatus` logic.
6. **No admin UI.** Admin rights are granted by SQL only, which is acceptable for now.
7. **Legal copy outdated.** Terms and Privacy describe the old username/password model. Replace them before Phase 4 payments.
8. **`/api/media/*` returns 401**, because the route does not exist and falls through to the sign-in check. Any listing image stored in R2 would be broken until Phase 2 adds the route.
9. **Test portability.** `tests/api.test.mjs` hard-codes `/home/claude/tools/node_modules/.bin/wrangler` and `/tmp/local.toml`. It ran for me only after I recreated those paths. It will not run unchanged on your machine.
10. **Compatibility gaps.** Real iOS/Android devices, Safari and Firefox, and screen readers are untested. The seller page shows only the first 24 listings, with no load-more even though the API reports `hasMore`.

**Not risks, but note:**
- The unused `legacy/` pages and `Terms/` are public.
- The CSP is correctly applied to `/` and `/index.html`, and produced zero console errors.

---

## 13. Previous report (PHASE1_REPORT.md) vs actual code

| Claim | Verdict |
|---|---|
| API 67/67 | ✅ **Reproduced exactly** (with the sandbox paths recreated) |
| Browser 24/24 | ⚠️ **Not reproducible.** No browser test code in the repo. My independent smoke run passed all checks at 3 viewports. It did not cover infinite scroll, filters, sign-in through the UI, profile/seller creation, session persistence, sidebar collapse or the skip link |
| 52 listings, 13 sellers, 52 images | ✅ Confirmed live and locally |
| 17 categories + subcategories | ✅ 17 / 63 |
| "7/14/30-day packages" | ⚠️ 6 package rows (listing and advertising kinds), all priced 0 |
| Real Google and SMS delivery untested | ✅ Honest. Still true, and 0 accounts exist in production |
| "Catalogue photos are still emoji placeholders" | ⚠️ Not visually reviewed. The 52 images are 600×240 WebP files. Check their content yourself |
| "Terms text served at `#/terms`" | ⚠️ Only 10 of 15 sections are wired |
| "Old tables stay in place" (docs) | ❌ Not true of the live database; no legacy tables exist |
| Changes since the report | One wording change (`d8b4c8b`), plus the uncommitted items in §2 |

---

## 14. Exact development stage reached

**End of Phase 1: complete on the read side.** The following work and are verified: the design system, discovery and search, listing display, catalogue and seller pages, expiry enforcement on reads, and the auth and profile architecture.

**Two caveats keep it from being fully "done":**
- Sign-in has never run against real providers.
- The repo and deployment have the hygiene problems above.

Phases 2–6 have not been started. Only database columns and "coming soon" pages exist for them.

---

## 15. Not inspected in this audit (honest limits)

- **Cloudflare Pages project settings, environment variables and secrets, bindings, deployment list, custom domain.** The connected tooling exposed D1 only. I used read-only SELECTs and changed nothing.
- **The live website itself.** I did not fetch it, so I cannot confirm the deployed code equals commit `d8b4c8b`.
- Real devices and browsers other than Chromium.
- The three unrelated remote branches.

---

## 16. Recommended next steps (in order)

1. **Verify risk 1 on the live site**, checking whether `/audit.txt` and `/.git/config` load. Report back and I will propose the fix.
2. **Decide the three working-tree items and `audit.txt`.** My suggestion: keep the `.vscode` deletion or restore it, add `.gitattributes` to stop the CRLF noise, and move `audit.txt` out of the repo.
3. **Check the Pages settings.** Confirm the build output directory, the `DB` binding, and which of `GOOGLE_*`, `OTP_PROVIDER`/`TERMII_*`/`TWILIO_*`, `AUTH_SECRET` and `SITE_URL` are set.
4. **Run one real sign-in test** with Google and one SMS code, then tell me what happened.
5. **Approve the roadmap below.**

## 17. Revised roadmap and complexity

| Stage | Scope | Complexity | Key dependencies / risks |
|---|---|---|---|
| **1.5 Hardening** | Public-folder fix, Turnstile on OTP, `package.json` + portable test scripts + committed browser tests, finish the Terms wiring, repo cleanup, `/api/media` route | **S–M** | Needs your approval for the structural changes in step 1 |
| **2A Listings core** | Create wizard, edit/delete, drafts, durations, R2 uploads | **L** | New `MEDIA` R2 binding (needs your sign-off); image validation and size limits |
| **2B Buyer tools** | Favourites, collections, guest + synced cart | **M** | New tables and migration |
| **2C Lifecycle** | Dashboards, renewals, notification centre, expiry status job | **L** | **Decision needed:** Pages Functions have no cron, so scheduled expiry needs either a separate scheduled Worker (your original brief said Pages-only) or lazy/opportunistic sweeps |
| **3 Social & commercial** | Messaging, reviews, posting flows for all 7 sections, events/tickets, Make It Happen | **XL** | Largest surface; moderation and abuse controls needed |
| **4 Monetisation** | Paystack/Flutterwave, packages, renewals, ads, payouts | **L** | External provider account, webhooks, legal terms, ledger design. Never go live without real-provider testing |
| **5 Entertainment** | Play Zone, points, leaderboards | **M** | Mostly self-contained; anti-cheat for leaderboards |
| **6 Advanced** | Auctions, live discovery, collaboration, geo discovery, recommendations, analytics | **XL** | Auctions need transactional guarantees that D1 handles poorly; consider Durable Objects (a platform decision) |

Estimates are relative effort, not calendar time.

---

*I have stopped here as instructed. Nothing in the project has been modified. Awaiting your review of this audit before any further work.*
