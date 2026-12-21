-- 0005 · Phase 2B: favourites, collections, cart, follows, saved searches. ADDITIVE ONLY (new tables; nothing existing is touched).
-- Safe to re-run: every statement is IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS favourites (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, listing_id)
);
CREATE INDEX IF NOT EXISTS ix_fav_listing ON favourites(listing_id);

CREATE TABLE IF NOT EXISTS collections (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id   TEXT NOT NULL UNIQUE,
  account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_public   INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0,1)),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_collections_account ON collections(account_id, updated_at);

CREATE TABLE IF NOT EXISTS collection_items (
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  listing_id    INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  added_at      INTEGER NOT NULL,
  PRIMARY KEY (collection_id, listing_id)
);
CREATE INDEX IF NOT EXISTS ix_colitems_listing ON collection_items(listing_id);

CREATE TABLE IF NOT EXISTS cart_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  quantity   INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  variation  TEXT NOT NULL DEFAULT '',
  added_at   INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (account_id, listing_id, variation)
);
CREATE INDEX IF NOT EXISTS ix_cart_account ON cart_items(account_id);

CREATE TABLE IF NOT EXISTS follows (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  seller_id  INTEGER NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, seller_id)
);
CREATE INDEX IF NOT EXISTS ix_follows_seller ON follows(seller_id);

CREATE TABLE IF NOT EXISTS saved_searches (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id  TEXT NOT NULL UNIQUE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  params     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (account_id, params)
);
CREATE INDEX IF NOT EXISTS ix_saved_searches_account ON saved_searches(account_id, created_at);
