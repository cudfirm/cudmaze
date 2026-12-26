# CUDMAZE — Phase 3B Report: Reviews & Ratings (23 Dec 2026)

Branch `stage-3b-reviews` (on top of `stage-3a-messaging`). **Migration 0008 and (if still pending) 0007 must be applied by pasting `STEP-7-and-8-console.sql` into the D1 console.** The code tolerates the tables being absent (only chat/review pages show an error).

## Delivered
- **Deals**: the seller taps "Mark completed" in a chat about a listing (both people must have written; not blocked; one per buyer per listing). The buyer is notified with a link to review.
- **Reviews**: 1–5 stars + optional text (required for 1–2 stars), one per deal, editable for 14 days, one public reply from the seller, "Verified deal" badge, first-name display only.
- **Ratings everywhere it matters**: listing page (reviews + seller rating), shop page header and list, seller dashboard (summary, reply box).
- **Trust**: report any review; staff queue to hide / keep / restore; hidden reviews leave the list and the averages.
- Notifications for deal confirmed, new review, seller reply.

## Tests (local, fresh D1 each)
api 67 · hardening 39 · unconfigured 38 · listings 72 · buyer 69 · lifecycle 45 · messaging 70 · reviews 67 · browser 73 · wizard 16 · buyer-ui 18 · life-ui 18 · chat-ui 16 · reviews-ui 13 — all pass. The runner now also builds the front end with esbuild first.

## Bugs found and fixed while testing
- A missing bracket nearly shipped in the shop page. `node --check` did not catch it, a browser-style build did. That check is now part of every test run.
- I had added the rating line to shop headers but not the reviews list itself; the browser test caught it.

## Honest limits
- No payments yet, so "deal" rests on the seller's confirmation (see DEPLOY-REFERENCE §14 for the abuse risk and mitigations).
- Phone-only accounts show as "Member" (no name); Google accounts show their first name.
- Buyers cannot yet rate listings separately from the seller; ratings are per deal and shown on both.
- No review sorting/filtering yet; no photos in reviews.
