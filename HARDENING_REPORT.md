# CUDMAZE — Stage 1.5 Hardening Report (20 Dec 2026)

Branch `stage-1.5-hardening`, from tag `checkpoint-phase1-audited` (= `d8b4c8b`). No production data, secrets or bindings were touched.

## Changes
| Audit risk | Change |
|---|---|
| 1. Repo root served publicly | `functions/_middleware.js` + `_routes.json`: internal paths answer 404, including encoded/traversal variants (found and fixed during testing). Long-term fix documented in DEPLOY-REFERENCE §8 |
| 2. OTP abuse | Optional Cloudflare Turnstile on phone sign-in (server-verified, widget loaded only if keys are set); global daily SMS cap (`OTP_DAILY_CAP`, default 300) |
| 5. Housekeeping | `rate_limits` rows idle > 1 day are purged opportunistically |
| 7. Terms | All 15 sections wired (was 10) |
| 8. `/api/media` | Real route: serves only vetted image types under `listings/` from R2 when `MEDIA` is bound, otherwise 404. No R2 bucket was created |
| 9. Test portability | `package.json`, cross-platform `tests/run.mjs`, no hard-coded paths |
| Browser claim | Committed browser suite replaces the unreproducible "24/24" |
| CRLF noise | `.gitattributes` (`eol=lf`) |

## Results (local, fresh D1 each)
api 67/67 · hardening 39/39 · unconfigured 38/38 · browser 58/58 (Chromium).

## Not changed / still open
`audit.txt`, `legacy/` and stale root duplicates remain in the repo (now unreachable from the web). Your uncommitted working-tree items (`.vscode` deletion, CRLF edits) were left alone. Account recovery for users who lose both sign-in methods, `srcset` images, real Google/SMS/Turnstile verification, and the catalogue-expiry decision remain open. Turnstile was tested only against a mock verifier.
