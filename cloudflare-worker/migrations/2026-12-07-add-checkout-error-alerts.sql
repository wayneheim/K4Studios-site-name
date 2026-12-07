-- No scheduler: reserve a delivery attempt only when an error is logged.
CREATE TABLE IF NOT EXISTS checkout_alert_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  day TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
  stage_attempts TEXT NOT NULL DEFAULT '{}',
  last_attempt_id TEXT
);
INSERT OR IGNORE INTO checkout_alert_state (singleton) VALUES (1);

CREATE TABLE IF NOT EXISTS checkout_alert_attempts (
  event_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL,
  stage TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  attempted_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  http_status INTEGER
);
