# CUDMAZE — Phase 2A Report: Listing Creation & Management (21 Dec 2026)

Branch `stage-2a-listings` (on top of `stage-1.5-hardening`). Production data, secrets and bindings untouched.

## Delivered
- **Listing wizard** (`#/create/:type`, `#/edit/:id`): 4 steps, all 8 transaction types, type-specific fields (rental terms, services, swap, wanted, events with ticket types, ideas/business ownership + confidentiality), drafts, 7/14/30-day duration, inline seller-profile setup (with WhatsApp number).
- **Server-side everything:** validation, expiry dates, ownership (other people's listings answer 404), price in kobo, type/category locked after publishing.
- **Photo uploads to R2:** type sniffed from bytes, 5 MB cap, rate limits, ownership of keys, client-side resize. Needs the `MEDIA` binding (not created by me).
- **My listings:** status, expiry, views, edit, archive (history kept), delete (drafts only).
- **Trust & safety v1:** Report button, brigading-resistant auto-hold, sensitive-category review, starter content filter, staff moderation queue (`#/admin`) with notes and an action log.
- **No destructive migration needed:** moderation is a separate column, so the `status` CHECK was never rebuilt (this resolves the open question from the addendum).

## Tests (local, fresh D1 each)
api 67 · hardening 39 · unconfigured 38 · listings 72 · browser 58 · wizard 16 — all pass. Migration 0004 rehearsed on a DB built from the STEP files.

## Not done / honest limits
- Real R2 (Cloudflare) not exercised: tested against wrangler's local R2 emulation only.
- Paid packages, renewals, expiry reminders, notifications: Phases 2C/4. Cart, favourites, collections, dashboards: 2B/2C.
- Content filter is a short starter list, not a real classifier. Admin cannot yet edit categories/prices in a UI.
- Seller WhatsApp is the only contact route until messaging (Phase 3).
- Event ticket sales and QR validation are not built; events store ticket types only.
- Idea "confidentiality" is recorded but nothing yet gates disclosure beyond the public description.
- Real-device and non-Chromium browsers untested.
