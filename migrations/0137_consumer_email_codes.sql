CREATE TABLE IF NOT EXISTS consumer_email_codes (
  email       TEXT PRIMARY KEY,
  challenge   TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  sent_at     INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_consumer_email_codes_expiry ON consumer_email_codes(expires_at);
