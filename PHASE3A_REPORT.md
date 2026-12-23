# CUDMAZE — Phase 3A Report: Messaging (22 Dec 2026)

Branch `stage-3a-messaging` (on top of `stage-2c-lifecycle`). **The database step for this stage (migration 0007) was NOT applied to the live database by me** (my Cloudflare connection was unavailable). It is a copy-paste job in the D1 console, see DEPLOY-REFERENCE §13. The code tolerates the tables being absent.

## Delivered
- **Chats** (`#/chats`): list with unread counts and previews, thread with live updates (every 5 s while open), "Seen" receipts, photos (private, participants only), unread badge on the Chats tab and sidebar.
- **Contact sheet on every listing**: question; booking request (date, time, length, notes) for rentals/hire/bookable; "Respond to this request" with an optional attached listing and price on Wanted posts; "Propose a swap" with one of your listings on Swap It posts. WhatsApp stays as the other route; catalogue sellers (no account) are WhatsApp-only.
- **Shop pages** get Follow + Message.
- **Safety:** block (never reveals who blocked whom), report a person, rate limits, staff queue to dismiss or suspend (suspension signs the person out everywhere at once) and restore.

## Tests (local, fresh D1 each)
api 67 · hardening 39 · unconfigured 38 · listings 72 · buyer 69 · lifecycle 45 · messaging 70 · browser 73 · wizard 16 · buyer-ui 18 · life-ui 18 · chat-ui 16 — all pass. Also tested: with migration 0007 absent, browsing, favourites, cart and the saved-items summary all still work; only Chats returns an error.

## Honest limits
- No email/SMS alerts for new messages (in-app only: badge, plus one notification when a new conversation starts).
- Messages are not scanned; moderation is report-driven. No message deletion or editing yet.
- Polling every 5 s (not push); fine at small scale.
- Reviews and the transaction-confirmation step that gates them are Phase 3B. Event tickets, Make It Happen roles, and the special-section posting extras follow in 3C.
