# CUDMAZE — Audit Addendum: Master Brief vs. Code vs. First Audit

**Date:** 20 December 2026
**Inputs:** the *Complete Platform Transformation & Development Brief* (the destination), the *Recovery & Audit Prompt* (the method), the repo at `d8b4c8b`, and `PROJECT_RECOVERY_AUDIT.md`.
**Still true:** nothing in the project has been modified. No work is discarded. My original audit findings stand, except where amended below.

---

## 1. What the master brief changes in my first audit

### 1.1 Verdicts that need amending

| First-audit statement | Amendment |
|---|---|
| "Catalogue expiry cliff on 20 Dec 2027" listed as a risk only | **It is a conflict with the brief.** Part 6 sets a *default maximum of 30 days* and says no listing may stay public beyond its paid duration. The 52 imported listings got 365 days, although the database already holds `default_listing_days = 30`. The 365-day import was a deliberate stop-gap, but it must now be resolved by a decision (§3, item 1) |
| Phase 1 "complete on the read side" | Still correct for the Phase 1 scope. But brief Part 3 also requires **account recovery**. Phase 1 only has identity *linking* (Google ↔ phone) as the recovery path. There is no recovery for someone who lost both. Classify as **3 (partial)** |
| Phase table covered only the six phases | The brief adds cross-cutting requirements that sit in no phase: admin dashboard (Part 16), trust & safety (Part 12), seller verification, saved searches, following, share/report. These are now tracked in §2 |
| "Production database matches the code" | Still true. But the brief's Part 13 lists about 28 entity groups, and only 14 tables exist (§2.2) |

### 1.2 Brief requirements I verified in code just now

| Requirement | Finding |
|---|---|
| Lazy-loaded images (Part 15) | ✅ `loading="lazy"` and `decoding` present on cards and detail images |
| Responsive image sizes (Part 15) | ❌ No `srcset`/`sizes`. All images are single 600×240 WebP files |
| Share on every listing (Part 5) | ✅ Share control exists on the detail page |
| Report / Favourite / Add to Cart / Buy-Book-Rent (Part 5) | ❌ Not present. The detail page only says "Reviews, favourites and report tools arrive in Phases 2–3". Contact is WhatsApp only |
| Pricing configurable without frontend changes (Part 8) | ✅ `listing_packages` rows hold prices (all 0 today) and `settings` holds defaults |
| Advertising placements (Part 8) | ❌ Packages exist for 7/14/30 days, but there are **no placement types** (spotlight, featured, sponsored category, search promotion, trending, location). Needs a schema decision |
| Moderation and "automatic activation must not eliminate moderation" (Part 12) | ❌ Schema has no `pending_review` state, report, block, appeal or moderation-record table. A `moderator` role exists, but no workflow |
| Extra safeguards for sensitive categories (ideas, business transfers, investment, IP) | ❌ No columns for ownership declarations, confidentiality or disclosure. Today these would be free-form JSON in `details` |
| Admin role assigned on the server only (Part 16) | ✅ Role can't be set from the client; set via SQL. No admin UI exists |

---

## 2. Gap register: brief vs. current build

### 2.1 Delivered and consistent with the brief

D1 on Pages (no Supabase/Firebase or Workers-only conversion), catalogue migrated rather than dropped, PWA and light/dark themes preserved, Google + phone sign-in architecture (real code, not simulated), automatic activation, a single account able to buy and sell, server-side expiry on every public read, server-side ownership, brand palette and mobile bottom-nav with Create sheet (8 actions), universal search, 16-item homepage composition (some as prompts), no secrets in code, setup documented.

### 2.2 Database: Part 13 entities still missing

Present (14): accounts, auth_identities, auth_sessions, verification_records, oauth_states, rate_limits, profiles, seller_profiles, categories, subcategories, listing_packages, listings, listing_images, settings.

**Missing (all new tables):**

| Group | Tables needed |
|---|---|
| Listing lifecycle | `listing_renewals` (renewal history is mandatory per Part 6), listing status history |
| Buyer | `favourites`, `collections` + items, `cart_items`, `follows`, `saved_searches` |
| Transactions | `orders`, `order_items`, `rental_bookings`, exchange/swap offers, wanted-board responses |
| Events | `events`, `ticket_types`, `tickets` (QR-ready codes) |
| Messaging | `conversations`, `messages`, attachments, `notifications`, `blocks` |
| Trust | `reviews` (tied to genuine transactions), `reports`, moderation actions, `appeals`, disputes |
| Money | `payments`, `payment_transactions`, seller payout records |
| Ads | `advertisements`, `ad_campaigns` (+ placement types, views/clicks counters) |
| Play Zone | `reward_accounts`, `reward_ledger` (append-only), `game_sessions`, `game_results`, question bank |
| Admin | audit log of admin actions |

**Schema changes to existing tables** (additive only, never destructive):
- `listings.status`: add moderation states (e.g. `pending_review`, `rejected`). SQLite can't alter a CHECK constraint in place, so this needs a table-rebuild migration. **Per your rules, I will not run that against production without explicit approval.**
- Add per-listing `renewal_count` and `last_renewed_at`.
- Dedicated columns, or validated JSON schemas, for rental, event, service and idea-specific fields (Part 4).

### 2.3 Feature requirements by brief part (status snapshot)

| Brief part | Requirement | State |
|---|---|---|
| 3 | Guest cart/favourites in local storage with sync after sign-in | Not started (Phase 2) |
| 3 | Account recovery | Partial (see §1.1) |
| 3 | Rate limits and verification records | ✅ Done (OTP, Google, views) |
| 4 | Dynamic listing wizard, type-specific fields | Not started; schema flexible via JSON |
| 5 | Separate workflows for rental, booking, exchange vs. ordinary purchase | Not started |
| 6 | 7/14/30 packages, status model | Schema ✅, UI/logic ❌ |
| 6 | Expired listing never purchasable, even if cached | ✅ Verified: `/api/*` is no-store, SW skips API, server returns `purchasable:false` |
| 6 | Reminders at about 72h/24h, owner notification | ❌ Needs notifications + scheduler |
| 7 | Seven dedicated discovery sections | Browsing views ✅; posting/response flows ❌ |
| 9 | Points as ledger, server-side answer validation | ❌ Not started |
| 10 | Messaging and notification centre | ❌ Not started (placeholder only) |
| 11 | Seller and buyer dashboards | ❌ Not started |
| 12 | Reviews, reports, blocks, appeals, moderation | ❌ Not started |
| 14 | Visual redesign, homepage composition, navigation | ✅ Delivered in Phase 1 |
| 15 | Lazy loading, debounce, pagination, accessibility | ✅ Mostly. Missing `srcset`. Real-device and screen-reader checks pending |
| 16 | Secure admin dashboard | ❌ Not started |

---

## 3. Decisions the brief requires from you

These are the architectural choices the brief explicitly leaves open or forbids me to make silently:

1. **Catalogue listings and the 30-day rule.** Options: (a) keep them as a permanent, clearly marked "catalogue" class exempt from expiry; (b) expire them at 30 days like everything else (then the site is empty unless sellers renew); (c) keep 365 days until Phase 2 lands renewals, then convert. *My recommendation is (c), and replacing the placeholder data (shared WhatsApp number, unverified sellers) with real sellers before launch.* This changes production data, so I need your approval before any change.
2. **Scheduled expiry/reminders.** Part 6 says: don't assume Cron Triggers on Pages, and document dependencies instead of silently changing hosting. Options: (a) a small separate scheduled Worker that only runs the sweep, with Pages staying the app; (b) a sweep triggered by an external scheduler calling a protected endpoint; (c) rely only on read-time expiry plus opportunistic sweeps, with no reminders. Reminders and status-flip need (a) or (b).
3. **Payment provider (Phase 4).** The brief names none. Nigerian-market candidates are Paystack and Flutterwave. I will need your choice and test credentials.
4. **R2 for uploads (Phase 2).** Needs your approval to create a bucket and bind it as `MEDIA`. The brief already permits this, but it touches production bindings.
5. **Moderation model.** Automatic activation of *accounts* is required. For *listings*, do you want (a) publish immediately plus report-driven takedown, or (b) pre-publication review only for sensitive categories (ideas, business transfers, investment, IP)? I recommend (b).
6. **Public-folder restructure** (from my audit, risk 1), still pending your verification of the live site.

---

## 4. Revised roadmap (merging both documents)

The recovery prompt's six phases still hold. The brief's cross-cutting items are placed where they are first needed:

| Stage | Scope | Complexity |
|---|---|---|
| **1.5 Hardening** | Fix risk 1 (public repo root), Turnstile on OTP, portable tests + committed browser tests, finish Terms wiring, repo cleanup, `/api/media` route, `srcset` images, account-recovery flow | S–M |
| **2A Listings core** | Create wizard (type-specific fields), edit/delete, drafts, durations, R2 uploads, **basic moderation states + report button + admin moderation queue** (listings can't safely go live without them) | L |
| **2B Buyer tools** | Favourites, collections, guest cart + sync, follows, saved searches | M |
| **2C Lifecycle** | Seller and buyer dashboards, renewals + history, notification centre, expiry sweep per decision 2 | L |
| **3 Social & commercial** | Messaging (with blocks/reports), reviews (transaction-gated), posting/response flows for all sections, events and tickets (QR-ready), safeguards for sensitive categories | XL |
| **4 Monetisation** | Payment gateway, packages, ad placements and campaigns, order/booking payments, seller payment records, updated Terms | L |
| **5 Play Zone** | Reward ledger, server-validated games, leaderboards, anti-cheat | M |
| **6 Advanced** | Auctions, live features, collaboration, analytics | XL |
| **Admin (grows across stages)** | Moderation queue in 2A, categories/packages in 2C, payments/ads in 4, games in 5, analytics in 6 | M total |

Complexity is relative effort, not calendar time.

---

## 5. How I will work from here (using both documents)

- **Checkpoint:** the verified state is commit `d8b4c8b` plus the live database (52 listings, 0 accounts). Before any code work I will create a Git tag, e.g. `checkpoint-phase1-audited`, on `main`, with no history rewrite.
- **Order:** nothing is built until you approve this addendum and the audit and answer §3. After approval I proceed stage by stage with tests, commits and pushes, as the recovery prompt allows.
- **Hard stops, unchanged:** no destructive production migrations, no secret overwrites, no force-push, no deleting project resources, no claiming an integration works until tested.
- **Branch safety:** table-rebuild migrations (§2.2) will be rehearsed on a local D1 and a separate branch database first.
