-- 0009 · Phase 3C: event tickets issued by organisers (QR-ready codes, check-in). ADDITIVE ONLY. Safe to re-run.
CREATE TABLE IF NOT EXISTS event_tickets (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id     TEXT NOT NULL UNIQUE,
  code          TEXT NOT NULL UNIQUE,
  listing_id    INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  ticket_type   TEXT NOT NULL,
  holder_id     INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  issued_by     INTEGER NOT NULL REFERENCES accounts(id),
  event_title   TEXT NOT NULL,
  event_date    TEXT NOT NULL DEFAULT '',
  venue         TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','used','cancelled')),
  checked_in_at INTEGER,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_tickets_holder ON event_tickets(holder_id, created_at);
CREATE INDEX IF NOT EXISTS ix_tickets_listing ON event_tickets(listing_id, ticket_type, status);
