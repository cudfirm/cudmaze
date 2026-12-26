-- 0008 · Phase 3B: confirmed deals, reviews, review reports. ADDITIVE ONLY. Safe to re-run.
CREATE TABLE IF NOT EXISTS deals (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id     TEXT NOT NULL UNIQUE,
  listing_id    INTEGER REFERENCES listings(id) ON DELETE SET NULL,
  listing_title TEXT NOT NULL,
  seller_id     INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  buyer_id      INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
  created_at    INTEGER NOT NULL,
  UNIQUE (listing_id, buyer_id)
);
CREATE INDEX IF NOT EXISTS ix_deals_buyer ON deals(buyer_id, created_at);
CREATE INDEX IF NOT EXISTS ix_deals_seller ON deals(seller_id, created_at);

CREATE TABLE IF NOT EXISTS reviews (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id   TEXT NOT NULL UNIQUE,
  deal_id     INTEGER NOT NULL UNIQUE REFERENCES deals(id) ON DELETE CASCADE,
  listing_id  INTEGER REFERENCES listings(id) ON DELETE SET NULL,
  seller_profile_id INTEGER NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
  reviewer_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  seller_reply TEXT NOT NULL DEFAULT '',
  replied_at  INTEGER,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_reviews_seller ON reviews(seller_profile_id, status, created_at);
CREATE INDEX IF NOT EXISTS ix_reviews_listing ON reviews(listing_id, status, created_at);

CREATE TABLE IF NOT EXISTS review_reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id   INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  reporter_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL CHECK (reason IN ('fake','abusive','irrelevant','personal_info','other')),
  details     TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','dismissed','actioned')),
  created_at  INTEGER NOT NULL,
  UNIQUE (review_id, reporter_id)
);
CREATE INDEX IF NOT EXISTS ix_review_reports_status ON review_reports(status, created_at);
