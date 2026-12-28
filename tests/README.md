# Tests

```bash
npm install
npx playwright install chromium     # once, for the browser profile
npm test                            # all profiles;  npm run test:api | test:hardening | test:browser
```
`tests/run.mjs` is cross-platform: for each profile it creates a fresh temporary local D1, applies `migrations/`, starts `tests/mock-providers.mjs` (test-only stand-ins for Termii, Google's token endpoint and Turnstile) and `wrangler pages dev`, runs the suite, and cleans up. Nothing touches production.

| Profile | Suite | What it proves |
|---|---|---|
| `api` | `api.test.mjs` | 67 checks: catalogue, search, server-side expiry, OTP, Google flow, sessions, authorisation, rate limits |
| `hardening` | `hardening.test.mjs` | internal files are 404 (incl. encoded/traversal tricks), public files stay public, `/api/media` safety, Turnstile enforcement, OTP daily cap |
| `unconfigured` | `hardening.test.mjs` | with no secrets set: sign-in endpoints answer 503, browsing still works |
| `listings` | `listings.test.mjs` | 72 checks: wizard validation, drafts, R2 uploads (type sniffing, size), publishing + server-set expiry, ownership isolation, moderation, reports, brigading protection, archive/delete |
| `buyer` | `buyer.test.mjs` | 69 checks: favourites, collections (privacy + sharing), cart (server-side prices, expiry, variations, 99 cap, merge), follows, saved searches, cross-user isolation, limits |
| `buyer-ui` | `buyer-ui.test.mjs` | Chromium: card hearts, guest cart + reload, sign-in merge, collections, follow, saved search |
| `lifecycle` | `lifecycle.test.mjs` | 45 checks: reminders (once each), status changes, throttled sweep, renewals (from today vs. extend), payment-gated renewals, notification privacy, follower and saved-search alerts, moderation notices, dashboard numbers |
| `life-ui` | `life-ui.test.mjs` | Chromium: bell badge, notification centre, renew from My listings, dashboards, no stray text |
| `messaging` | `messaging.test.mjs` | 70 checks: conversations, unread/read receipts, polling, privacy between members, booking/offer/swap messages, private chat photos, blocking, reports, staff suspension and restore, rate limits |
| `chat-ui` | `chat-ui.test.mjs` | Chromium with two people: enquiry, live updates, Seen receipts, photo, booking card, block, report |
| `reviews` | `reviews.test.mjs` | 67 checks: who can confirm a deal, who can review, validation, averages and distribution, edit window, replies, reports, staff hide/restore, privacy |
| `reviews-ui` | `reviews-ui.test.mjs` | Chromium: confirm in chat, post review, public ratings, seller reply, report, staff hides it |
| `special` | `special.test.mjs` | 57 checks: ticket requests, issuing and capacity, wallet privacy, check-in (single use, concurrency), cancelling, Make It Happen details, responses list, ratings on cards |
| `special-ui` | `special-ui.test.mjs` | Chromium: event page, request, issue, wallet with QR, check-in, project section, offer to help, responses |
| `wizard` | `wizard.test.mjs` | Chromium end-to-end: seller profile -> wizard -> photo upload -> publish -> edit -> guest finds it -> another user reports it |
| `browser` | `browser.test.mjs` | Chromium at 390/820/1360 px: routes, search, detail, create sheet, theme, no console/network errors |

The runner also does a front-end build check (esbuild) before any test, because `node --check` misses some browser-only syntax errors. Set `ESBUILD_BIN`, `WRANGLER_BIN` or `CHROMIUM_PATH` to use existing binaries. `GOOGLE_AUTH_URL`, `GOOGLE_TOKEN_URL`, `TERMII_BASE_URL`, `TURNSTILE_VERIFY_URL` are test overrides: leave them unset in production.
