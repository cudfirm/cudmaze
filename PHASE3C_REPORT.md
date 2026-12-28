# CUDMAZE — Phase 3C Report: Special Sections (23 Dec 2026)

Branch `stage-3c-sections` (on top of `stage-3b-reviews`). Needs migration 0009 (`STEP-8-and-9-console.sql` covers 8 and 9).

## Delivered
- **Events & Tickets**: event page shows date, venue and each ticket type with how many are left; "Request tickets" in chat; organiser issues tickets from the chat; buyer's **My tickets** wallet with QR + readable code; organiser **Event desk** (issued / checked in / left per type, check-in by code, cancel tickets). Capacity can never be exceeded; each code works once, even with two simultaneous scans; other people's tickets are invisible.
- **Make It Happen** (was "coming soon"): now a real section. Projects state their stage, who they need (partners, investors, sponsors, volunteers, contributors) and roles; people reply with "Offer to help" choosing a role; the owner sees all responses (with roles and unread counts) from My listings → Responses.
- **Wanted Board and Swap It**: owners get the same Responses list; Swap It posts start as swaps.
- **Skills, services, rentals, ideas, brands**: listing pages now show their type-specific details (portfolio links, availability, rental terms, ownership and confidentiality, the swap offered/wanted, budget).
- **Ratings on listing cards** (stars + count) wherever a listing has reviews.

## Tests (local, fresh D1 each)
api 67 · hardening 39 · unconfigured 38 · listings 72 · buyer 69 · lifecycle 45 · messaging 70 · reviews 67 · special 57 · browser 73 · wizard 16 · buyer-ui 18 · life-ui 18 · chat-ui 16 · reviews-ui 13 · special-ui 19 — all pass. The runner builds both the front end and the server code first.

## Found and fixed while testing
- Asking for more tickets than were left briefly created, then cancelled, a ticket (a ghost "cancelled" ticket in the buyer's wallet). The server now refuses up front and creates nothing.
- Two older browser tests were timing-sensitive (checked before images/text finished loading); made deterministic.

## Honest limits
- Tickets are issued by the organiser after agreeing payment in chat; no online payment until Phase 4. No camera scanning yet (type/paste the code). No ticket transfer or resale, no refunds flow.
- Make It Happen has no project updates/milestones or team space; collaboration happens in chat.
- Responses to Wanted/Swap/project posts are chats, not a separate "accept/decline" flow.
- Real devices and Safari/Firefox untested.
