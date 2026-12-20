# CUDMAZE — Phase 1 report

## What I found in the original project
* Static single-page site (182 KB `index.html`, 52 hard-coded product/service rows, WhatsApp checkout), a one-file Pages Function with username/password auth + cart sync on D1, a broken service worker (cached files that don't exist), duplicate element IDs, Bootstrap + Font Awesome + GSAP from CDNs.
* Reusable: all `img/` assets, branding, the 52-item catalogue, the D1 database and `DB` binding, the Terms text, the Pages deployment model.
* Obsolete / replaced: username+password auth, `/api/register|login|cart`, the old shell/CSS/JS (archived in `legacy/`), the dead service worker.

## Delivered
**Design system & shell** — new forest/sage/cream/gold/charcoal token system (light + dark), bevelled cards with inner borders and soft shadows, bento + mosaic layouts, skeleton loaders, empty states with actions, bottom sheets/modals, self-hosted fonts and icons (no CDNs). Desktop: collapsible sidebar + always-visible search. Mobile: floating bottom nav (Home, Explore, Create, Chats, Profile) with the Create action sheet (8 actions).
**Homepage** — header, universal search with debounced suggestions, hero, category strip, experience bento, trending, recently added, services, nearby (city picker), rentals/ideas/events/wanted (rows when data exists, compact prompts when not), advertising + collections prompts, recently viewed. Sections never duplicate items.
**Discovery** — Explore with category / type / sort filters and infinite scroll; section pages for Skills, Rentals, Ideas, Brands, Events, Wanted, Swap (all driven by the same listing API); Make It Happen / Promote / Play Zone show honest "Phase N" pages.
**Listing engine (read side)** — all 8 transaction types, 17 categories + subcategories (data, not code), 7/14/30-day packages (prices 0 — set yours), status model, expiry fields, images table (static or R2), JSON `details`/`variations`/`contact_prefs` for type-specific fields. Listing detail, seller pages, similar and more-from-seller.
**Catalogue migrated** — 52 listings, 13 seller profiles, 52 images, via a re-runnable generator (`scripts/build_migrations.py`).
**Auth architecture (real, not simulated)** — Google OAuth code flow + PKCE + state + nonce; phone OTP via Termii or Twilio Verify; HttpOnly SameSite=Lax sessions stored hashed; OTP and OAuth rate limits; attempt lockout; single-use codes/state; account linking (Google ↔ phone) as the recovery path; suspended accounts are signed out; verification records kept.
**Profiles** — profile (name, unique username, bio, city/area), seller profile (one per account, same account can buy and sell), public seller page.
**Security** — server-side expiry in every public query; CSRF/Origin + JSON-only writes; ownership always taken from the session; roles never settable from the client; CSP, nosniff, referrer policy; `/api/*` never cached (headers and service worker).

## Testing done
* **API: 67/67** (local Pages runtime + D1): search/filters/pagination/injection-safe search, expiry (expired hidden from search, feeds, by-id, category counts; expired detail is read-only with no contact; suspended listing/seller hidden), OTP (wrong code, reuse, lockout, rate limits, E.164 handling), Google flow (PKCE/state, single-use, forged state, open-redirect blocked, linking, cross-account link blocked), sessions/logout/suspension, profile/seller authorisation and uniqueness.
* **Browser: 24/24** (Chromium, phone 390px, tablet 820px, desktop 1360px): create sheet, search → results, infinite scroll, filters, sign-in through the real UI against a mock SMS provider, profile + seller creation, session persistence, sign-out, dark mode persistence, sidebar collapse, skip-link. **No console errors** except the intentional 400 for a wrong OTP.
* Unconfigured deployment: tested — sign-in shows "not configured", endpoints return 503/redirect with message; browsing works.

## Not verified / honest limits
* **Real Google and SMS delivery are untested** — they need your credentials. The code paths were tested against stand-ins that mimic the provider APIs. Test each once after deploying (DEPLOY.md Parts 5–6). Termii's base URL and sender-ID approval vary by account.
* Catalogue photos are still the emoji placeholders; sellers/prices are the original placeholder data you flagged earlier, now stored as real rows (marked `source=catalogue`, unverified).
* Cart, favourites, listing creation, uploads, renewals, notifications, chat, payments, ads, games are **not** in Phase 1 (by your plan). Expiry is enforced on read; the scheduled job to flip status and send reminders is Phase 2 and needs a separate scheduled Worker.
* Search is `LIKE`-based (fine at this size); move to D1 FTS5 when listings reach the thousands. Seller page shows the first 24 listings.
* Terms text still describes the old username/password model.
* Not tested on real iOS/Android devices or Safari/Firefox — only Chromium emulation.

## Phase 2 (awaiting your go-ahead)
Listing creation wizard + R2 image uploads, all transaction workflows, cart (guest + synced), favourites/collections, buyer & seller dashboards, expiry job + renewals + notification centre.
