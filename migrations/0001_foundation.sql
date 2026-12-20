-- CUDMAZE Phase 1 foundation. ADDITIVE ONLY: the legacy tables (users, sessions, carts,
-- login_attempts) are left exactly as they are and are no longer used by the app.
-- All timestamps are unix seconds (UTC). All money is integer kobo (NGN * 100).

-- ───────────── Accounts & authentication ─────────────
CREATE TABLE IF NOT EXISTS accounts (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id        TEXT NOT NULL UNIQUE,
  email            TEXT COLLATE NOCASE,
  email_verified   INTEGER NOT NULL DEFAULT 0,
  phone            TEXT,
  phone_verified_at INTEGER,
  display_name     TEXT NOT NULL DEFAULT '',
  avatar_url       TEXT,
  role             TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','moderator','admin','system')),
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  created_at       INTEGER NOT NULL,
  last_login_at    INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_accounts_email ON accounts(email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_accounts_phone ON accounts(phone) WHERE phone IS NOT NULL;

-- One row per way of signing in. An account can have several (Google + phone) = account recovery path.
CREATE TABLE IF NOT EXISTS auth_identities (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id   INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  provider     TEXT NOT NULL CHECK (provider IN ('google','phone')),
  provider_uid TEXT NOT NULL,           -- Google "sub" or E.164 phone number
  created_at   INTEGER NOT NULL,
  UNIQUE (provider, provider_uid)
);
CREATE INDEX IF NOT EXISTS ix_identities_account ON auth_identities(account_id);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash   TEXT PRIMARY KEY,        -- SHA-256 of the cookie token; the raw token is never stored
  account_id   INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sessions_account ON auth_sessions(account_id);
CREATE INDEX IF NOT EXISTS ix_sessions_expiry ON auth_sessions(expires_at);

-- Audit trail of phone verifications (the code itself is stored only as a keyed hash, or not at all for Twilio Verify).
CREATE TABLE IF NOT EXISTS verification_records (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL CHECK (kind IN ('phone_otp')),
  target      TEXT NOT NULL,            -- E.164 phone
  provider    TEXT NOT NULL,
  code_hash   TEXT,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','failed','expired')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  verified_at INTEGER
);
CREATE INDEX IF NOT EXISTS ix_verif_target ON verification_records(target, created_at);

-- Short-lived OAuth state (CSRF + PKCE) for Google sign-in.
CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash    TEXT PRIMARY KEY,
  code_verifier TEXT NOT NULL,
  nonce         TEXT NOT NULL,
  mode          TEXT NOT NULL DEFAULT 'login' CHECK (mode IN ('login','link')),
  account_id    INTEGER,
  return_to     TEXT NOT NULL DEFAULT '/',
  expires_at    INTEGER NOT NULL
);

-- Fixed-window rate limiter.
CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT PRIMARY KEY,
  count        INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- ───────────── Profiles ─────────────
CREATE TABLE IF NOT EXISTS profiles (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  handle     TEXT COLLATE NOCASE UNIQUE,
  bio        TEXT NOT NULL DEFAULT '',
  city       TEXT NOT NULL DEFAULT '',
  area       TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

-- Public seller identity. account_id is NULL for catalogue sellers imported from the original site.
CREATE TABLE IF NOT EXISTS seller_profiles (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  slug                TEXT NOT NULL UNIQUE,
  account_id          INTEGER UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  tagline             TEXT NOT NULL DEFAULT '',
  bio                 TEXT NOT NULL DEFAULT '',
  logo_path           TEXT,
  cover_path          TEXT,
  city                TEXT NOT NULL DEFAULT '',
  area                TEXT NOT NULL DEFAULT '',
  market              TEXT NOT NULL DEFAULT '',
  whatsapp            TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','pending','verified')),
  source              TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','catalogue')),
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at          INTEGER NOT NULL
);

-- ───────────── Taxonomy (admin-editable data, not code) ─────────────
CREATE TABLE IF NOT EXISTS categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  slug       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  icon       TEXT NOT NULL DEFAULT 'tag',      -- Bootstrap Icons name
  tone       TEXT NOT NULL DEFAULT 'jade',     -- colour family used by the UI
  sort_order INTEGER NOT NULL DEFAULT 0,
  active     INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS subcategories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  slug        TEXT NOT NULL,
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1,
  UNIQUE (category_id, slug)
);

-- Duration / pricing packages. Prices are configuration (editable by admin), never hard-coded in the frontend.
CREATE TABLE IF NOT EXISTS listing_packages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL CHECK (kind IN ('listing','advertising')),
  name          TEXT NOT NULL,
  duration_days INTEGER NOT NULL CHECK (duration_days IN (7,14,30)),
  price_kobo    INTEGER NOT NULL DEFAULT 0,
  active        INTEGER NOT NULL DEFAULT 1,
  sort_order    INTEGER NOT NULL DEFAULT 0
);

-- ───────────── Universal listing engine ─────────────
CREATE TABLE IF NOT EXISTS listings (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id        TEXT NOT NULL UNIQUE,                    -- used in URLs
  seller_id        INTEGER NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
  category_id      INTEGER NOT NULL REFERENCES categories(id),
  subcategory_id   INTEGER REFERENCES subcategories(id),
  listing_type     TEXT NOT NULL CHECK (listing_type IN ('sale','rent','lease','hire','booking','exchange','free','wanted')),
  title            TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  price_kobo       INTEGER CHECK (price_kobo IS NULL OR price_kobo >= 0),
  price_unit       TEXT NOT NULL DEFAULT 'fixed' CHECK (price_unit IN ('fixed','from','hour','day','week','month')),
  compare_at_kobo  INTEGER CHECK (compare_at_kobo IS NULL OR compare_at_kobo >= 0),
  negotiable       INTEGER NOT NULL DEFAULT 0,
  currency         TEXT NOT NULL DEFAULT 'NGN',
  location_city    TEXT NOT NULL DEFAULT '',
  location_area    TEXT NOT NULL DEFAULT '',
  details          TEXT NOT NULL DEFAULT '{}',              -- JSON: type-specific fields (rental terms, event dates, ...)
  variations       TEXT NOT NULL DEFAULT '[]',              -- JSON: [{name, options[]}]
  contact_prefs    TEXT NOT NULL DEFAULT '{}',              -- JSON: {whatsapp, chat, phone}
  tags             TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_payment','active','expiring_soon','expired','suspended','archived')),
  duration_days    INTEGER,
  package_id       INTEGER REFERENCES listing_packages(id),
  payment_reference TEXT,
  published_at     INTEGER,
  expires_at       INTEGER,
  views            INTEGER NOT NULL DEFAULT 0,
  source           TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','catalogue')),
  legacy_key       TEXT UNIQUE,                             -- id of the product in the original static catalogue
  search_text      TEXT NOT NULL DEFAULT '',                -- lower-cased haystack for search
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_listings_public   ON listings(status, expires_at);
CREATE INDEX IF NOT EXISTS ix_listings_category ON listings(category_id, status, expires_at);
CREATE INDEX IF NOT EXISTS ix_listings_seller   ON listings(seller_id, status);
CREATE INDEX IF NOT EXISTS ix_listings_type     ON listings(listing_type, status, expires_at);
CREATE INDEX IF NOT EXISTS ix_listings_new      ON listings(published_at DESC);
CREATE INDEX IF NOT EXISTS ix_listings_views    ON listings(views DESC);
CREATE INDEX IF NOT EXISTS ix_listings_city     ON listings(location_city);

CREATE TABLE IF NOT EXISTS listing_images (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  storage    TEXT NOT NULL DEFAULT 'static' CHECK (storage IN ('static','r2')),
  path       TEXT NOT NULL,                  -- static path, or R2 object key
  alt        TEXT NOT NULL DEFAULT '',
  width      INTEGER,
  height     INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_images_listing ON listing_images(listing_id, sort_order);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
