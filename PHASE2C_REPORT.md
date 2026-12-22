# CUDMAZE — Phase 2C Report: Dashboards, Renewals, Notifications (21 Dec 2026)

Branch `stage-2c-lifecycle` (on top of `stage-2b-buyer-tools`). The three new tables were applied to the live database beforehand (additive, `IF NOT EXISTS`).

## Delivered
- **Notification centre** (bell + badge, `#/notifications`): listing ending in 3 days / within 24 hours, listing expired, renewed, moderation outcomes (approved / not approved with the reason / suspended / restored / held after reports), new listing from a seller you follow, new match for a saved search.
- **Expiry handling**: statuses now persist (`expiring_soon`, `expired`); each reminder is sent exactly once per end date; renewing resets the cycle. Expiry is still enforced on every read, independent of the housekeeping.
- **Renewals**: Renew button + sheet in My listings, history, 7/14/30 days, extends from the old end date (or from today once expired), no duplicate listings, blocked while under review, payment-gated when a package has a price (Phase 4).
- **Dashboards** (`#/dashboard`): seller (live / ending / expired / in review / drafts, views, favourites received, items in carts, followers, 14-day views chart, per-listing performance) and buyer (cart, favourites, collections, following, saved searches, unread).
- **Housekeeping without a timer**: runs lazily from normal traffic at most every 10 minutes, claimed atomically so simultaneous visitors do not repeat the work; also tidies old notifications, sessions and counters once a day.

## Tests (local, fresh D1 each)
api 67 · hardening 39 · unconfigured 38 · listings 72 · buyer 69 · lifecycle 45 · browser 73 · wizard 16 · buyer-ui 18 · life-ui 18 — all pass.

## Bugs found and fixed while testing
- A missing bracket stopped the new module building (caught immediately by the test server).
- Empty values printed as the words "null" / "false" in three places (guest header, dashboard, edit-listing buttons). Fixed with a safe append helper, and a guard now checks key pages at every screen size.

## Honest limits
- No email/SMS reminders (in-app only); no timer, so reminders can be late on a very quiet site.
- The 52 catalogue listings still expire on 20 Dec 2027 and have no owner to notify. A decision is still needed on how they should behave (keep until then, convert to a permanent "catalogue" class, or hand to real sellers).
- Dashboards show listing statistics only. Enquiries, orders, bookings, advertising and payments arrive with later phases.
- Views are a simple per-visitor, per-30-minutes count, not unique-visitor analytics.
- Real devices and Safari/Firefox untested.
