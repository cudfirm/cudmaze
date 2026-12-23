-- 0007 · Phase 3A: messaging, blocking, user reports. ADDITIVE ONLY. Safe to re-run.

CREATE TABLE IF NOT EXISTS conversations (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id       TEXT NOT NULL UNIQUE,
  listing_id      INTEGER REFERENCES listings(id) ON DELETE SET NULL,
  account_a       INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  account_b       INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by      INTEGER NOT NULL REFERENCES accounts(id),
  created_at      INTEGER NOT NULL,
  last_message_at INTEGER NOT NULL,
  last_preview    TEXT NOT NULL DEFAULT '',
  a_read          INTEGER NOT NULL DEFAULT 0,
  b_read          INTEGER NOT NULL DEFAULT 0,
  CHECK (account_a < account_b)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_conv_pair_listing ON conversations(account_a, account_b, COALESCE(listing_id, 0));
CREATE INDEX IF NOT EXISTS ix_conv_a ON conversations(account_a, last_message_at);
CREATE INDEX IF NOT EXISTS ix_conv_b ON conversations(account_b, last_message_at);

CREATE TABLE IF NOT EXISTS messages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','enquiry','booking_request','offer','swap_offer')),
  body            TEXT NOT NULL DEFAULT '',
  image_key       TEXT,
  meta            TEXT NOT NULL DEFAULT '{}',
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_messages_conv ON messages(conversation_id, id);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS user_reports (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id     INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reported_id     INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
  message_id      INTEGER,
  reason          TEXT NOT NULL CHECK (reason IN ('spam','scam','harassment','inappropriate','fake','other')),
  details         TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','dismissed','actioned')),
  note            TEXT NOT NULL DEFAULT '',
  resolved_by     INTEGER REFERENCES accounts(id),
  resolved_at     INTEGER,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_user_reports_status ON user_reports(status, created_at);
