# CUDMAZE — Phase 2B Report: Buyer Tools (21 Dec 2026)

Branch `stage-2b-buyer-tools` (on top of `stage-2a-listings`). The six new tables were applied to the live database (additive, `IF NOT EXISTS`); no existing data changed.

## Delivered
- **Favourites:** heart on every card and listing page; works without an account (browser storage) and merges into the account at first sign-in. Expired favourites stay visible, flagged; held/archived ones vanish.
- **Collections:** private by default, optional public share link, add/remove from a picker on the listing page, "Saved" hub with tabs. Private collections look exactly like missing ones to everyone else.
- **Cart:** sale items with a fixed price only (rentals/services/swaps are contact-only). Prices always come from the server; quantity 1–99; variations validated; no buying your own listing; expired items flagged and excluded from totals; guest cart priced via a stateless quote call; per-seller WhatsApp order message until payments exist.
- **Follow sellers** (+ follower count on shop pages) and **saved searches** (20 max, duplicates ignored, only known filters stored).
- Header cart badge and Saved link; profile quick links.

## Tests (local, fresh D1 each)
api 67 · hardening 39 · unconfigured 38 · listings 72 · buyer 69 · browser 58 · wizard 16 · buyer-ui 18 — all pass.

## Honest limits
- No checkout or payment yet (Phase 4); the cart hands off to WhatsApp.
- Saved searches do not notify anyone yet (notifications = Phase 2C). Followed sellers likewise.
- No stock counts: a seller cannot mark an item sold out except by archiving the listing.
- Cart stores one price source (live listing price); there is no "price changed since you added it" notice yet.
- Real devices and Safari/Firefox untested.
- One bug found and fixed while testing: my new tab styles collided with Explore's filter chips.
