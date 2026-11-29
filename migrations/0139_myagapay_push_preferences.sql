ALTER TABLE push_subscriptions ADD COLUMN notify_updates INTEGER NOT NULL DEFAULT 1 CHECK (notify_updates IN (0, 1));
ALTER TABLE push_subscriptions ADD COLUMN notify_calendar INTEGER NOT NULL DEFAULT 0 CHECK (notify_calendar IN (0, 1));
ALTER TABLE push_subscriptions ADD COLUMN notify_media INTEGER CHECK (notify_media IN (0, 1));

CREATE TABLE parish_push_feed_checks (
  parish_id TEXT PRIMARY KEY,
  next_check_at INTEGER NOT NULL,
  calendar_snapshot TEXT,
  youtube_snapshot TEXT
);

CREATE INDEX idx_push_subscription_topics
  ON push_subscriptions(notify_calendar, notify_media, parish_id);
