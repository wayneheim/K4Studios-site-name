-- Private maintenance bookkeeping only. No indexes or changes to event tables.
CREATE TABLE IF NOT EXISTS analytics_retention_state (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  lock_token TEXT,
  lock_until TEXT,
  pending TEXT,
  progress TEXT NOT NULL DEFAULT '{}',
  table_index INTEGER NOT NULL DEFAULT 0,
  last_check TEXT,
  last_success TEXT,
  status TEXT NOT NULL DEFAULT 'Waiting for usage verification',
  blocked TEXT,
  usage_snapshot TEXT,
  size_bytes INTEGER
);
INSERT OR IGNORE INTO analytics_retention_state(singleton) VALUES(1);
CREATE TABLE IF NOT EXISTS analytics_retention_days (
  day TEXT PRIMARY KEY,
  writes_reserved INTEGER NOT NULL DEFAULT 0,
  reads_reserved INTEGER NOT NULL DEFAULT 0,
  actual_writes INTEGER NOT NULL DEFAULT 0,
  actual_reads INTEGER NOT NULL DEFAULT 0,
  archive_batches INTEGER NOT NULL DEFAULT 0,
  archive_bytes INTEGER NOT NULL DEFAULT 0,
  deleted_rows INTEGER NOT NULL DEFAULT 0,
  runs INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
-- Includes all earlier incident maintenance, not a fresh daily allowance.
INSERT OR IGNORE INTO analytics_retention_days(day,writes_reserved,actual_writes)
VALUES('2026-12-13',18895,18895);
CREATE TABLE IF NOT EXISTS analytics_retained_identities (
  identity_key TEXT PRIMARY KEY,
  visitor_id TEXT,
  ip TEXT,
  ip_hash TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
) WITHOUT ROWID;
