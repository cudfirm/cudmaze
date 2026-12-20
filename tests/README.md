# Tests

`api.test.mjs` — 67 checks against a running local Pages dev server (catalogue, search, server-side expiry, OTP, Google OAuth flow, sessions, authorisation, rate limits).
`mock-providers.mjs` — **test-only** stand-ins for the Termii SMS API and Google's token endpoint (never deployed).

```bash
# 1. fresh local DB
npx wrangler d1 migrations apply cudmaze-db --local --config wrangler.migrations.toml --persist-to /tmp/d1state
# 2. mock providers + server (see env below)
node tests/mock-providers.mjs &
npx wrangler pages dev . --port 8788 --d1 DB=<uuid> --persist-to /tmp/d1state \
  --binding OTP_PROVIDER=termii --binding TERMII_API_KEY=k --binding TERMII_SENDER_ID=CUDMAZE --binding TERMII_BASE_URL=http://localhost:9911 --binding AUTH_SECRET=testsecret-testsecret \
  --binding GOOGLE_CLIENT_ID=test-client --binding GOOGLE_CLIENT_SECRET=s --binding GOOGLE_AUTH_URL=http://localhost:9911/auth --binding GOOGLE_TOKEN_URL=http://localhost:9911/token
# 3. run
node tests/api.test.mjs
```
The tests read/write the D1 state through wrangler (paths at the top of `api.test.mjs`); adjust `W` and the config path for your machine.
`GOOGLE_AUTH_URL` / `GOOGLE_TOKEN_URL` are test overrides — leave them unset in production.
