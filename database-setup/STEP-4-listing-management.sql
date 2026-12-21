-- 0004 · Phase 2A: listing management, uploads, reports, moderation. ADDITIVE ONLY (no table rebuilds, no data changes).
-- NOTE: ALTER TABLE ... ADD COLUMN is not re-runnable. Apply once (wrangler tracks it; if you paste into the console, paste once).

-- Moderation is a separate axis from `status`, so the existing status CHECK never has to change.
ALTER TABLE listings ADD COLUMN moderation TEXT NOT NULL DEFAULT 'approved' CHECK (moderation IN ('approved','pending_review','rejected'));
ALTER TABLE listings ADD COLUMN moderation_note TEXT NOT NULL DEFAULT '';

-- Images uploaded to R2 before they belong to a listing. A key can only be attached by the account that uploaded it.
CREATE TABLE IF NOT EXISTS uploads (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id   INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  key          TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  bytes        INTEGER NOT NULL,
  listing_id   INTEGER REFERENCES listings(id) ON DELETE SET NULL,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_uploads_account ON uploads(account_id, listing_id);

CREATE TABLE IF NOT EXISTS reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id    INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  reporter_id   INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason        TEXT NOT NULL CHECK (reason IN ('prohibited','scam','misleading','counterfeit','duplicate','offensive','other')),
  details       TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','dismissed','actioned')),
  resolved_by   INTEGER REFERENCES accounts(id),
  resolved_at   INTEGER,
  created_at    INTEGER NOT NULL,
  UNIQUE (listing_id, reporter_id)
);
CREATE INDEX IF NOT EXISTS ix_reports_status ON reports(status, created_at);

CREATE TABLE IF NOT EXISTS moderation_actions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id  INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  actor_id    INTEGER REFERENCES accounts(id),
  action      TEXT NOT NULL,           -- approve | reject | suspend | restore | auto_hold | submit_review
  note        TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_modactions_listing ON moderation_actions(listing_id, created_at);

CREATE INDEX IF NOT EXISTS ix_listings_moderation ON listings(moderation, status);

INSERT OR IGNORE INTO settings (key, value) VALUES ('max_listings_per_account', '50'), ('max_images_per_listing', '8');
