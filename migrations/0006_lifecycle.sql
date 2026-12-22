-- 0006 · Phase 2C: notifications, renewal history, daily view counts. ADDITIVE ONLY. Safe to re-run (IF NOT EXISTS / OR IGNORE).

CREATE TABLE IF NOT EXISTS notifications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  link        TEXT NOT NULL DEFAULT '',
  dedupe_key  TEXT,
  created_at  INTEGER NOT NULL,
  read_at     INTEGER,
  UNIQUE (account_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS ix_notif_account ON notifications(account_id, read_at, created_at);

CREATE TABLE IF NOT EXISTS listing_renewals (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id        INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  account_id        INTEGER NOT NULL REFERENCES accounts(id),
  previous_expires  INTEGER,
  new_expires       INTEGER NOT NULL,
  days              INTEGER NOT NULL,
  package_id        INTEGER REFERENCES listing_packages(id),
  amount_kobo       INTEGER NOT NULL DEFAULT 0,
  payment_reference TEXT,
  created_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_renewals_listing ON listing_renewals(listing_id, created_at);

CREATE TABLE IF NOT EXISTS listing_views_daily (
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  views      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (listing_id, day)
);

INSERT OR IGNORE INTO settings (key, value) VALUES ('last_sweep', '0'), ('last_daily_sweep', '0'), ('renewal_window_days', '7');
