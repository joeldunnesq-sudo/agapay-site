CREATE TABLE IF NOT EXISTS recurring_gift_changes (
  parish_id TEXT NOT NULL,
  id TEXT NOT NULL,
  donor_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('edit', 'cancel', 'payment')),
  summary TEXT NOT NULL,
  effective_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (parish_id, id)
);

CREATE INDEX IF NOT EXISTS idx_recurring_gift_changes_recent
  ON recurring_gift_changes (parish_id, created_at DESC);
