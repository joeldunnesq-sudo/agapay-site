CREATE TABLE IF NOT EXISTS giving_checkout_attempts (
  id TEXT PRIMARY KEY,
  parish_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  customer_id TEXT,
  checkout_session_id TEXT UNIQUE
);
