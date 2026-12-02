ALTER TABLE push_subscriptions ADD COLUMN notify_fasts INTEGER NOT NULL DEFAULT 0 CHECK (notify_fasts IN (0, 1));

CREATE TABLE parish_fast_reminders (
  parish_id TEXT NOT NULL,
  fast_id TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  send_hour INTEGER NOT NULL CHECK (send_hour BETWEEN 16 AND 21),
  time_zone TEXT NOT NULL,
  note TEXT NOT NULL,
  fund_id TEXT NOT NULL,
  show_signups INTEGER NOT NULL CHECK (show_signups IN (0, 1)),
  revision TEXT NOT NULL,
  check_at INTEGER NOT NULL,
  PRIMARY KEY (parish_id, fast_id)
);
CREATE INDEX idx_fast_reminders_due ON parish_fast_reminders(enabled, check_at);

CREATE TABLE parish_fast_reminder_runs (
  id TEXT PRIMARY KEY,
  parish_id TEXT NOT NULL,
  fast_id TEXT NOT NULL,
  fast_date TEXT NOT NULL,
  scheduled_at INTEGER NOT NULL,
  send_until INTEGER NOT NULL,
  fund_id TEXT NOT NULL,
  fund_name TEXT NOT NULL,
  note TEXT NOT NULL,
  show_signups INTEGER NOT NULL,
  UNIQUE (parish_id, fast_id, fast_date)
);
CREATE INDEX idx_fast_reminder_runs_parish ON parish_fast_reminder_runs(parish_id, scheduled_at DESC);

CREATE TABLE parish_fast_reminder_deliveries (
  parish_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES parish_fast_reminder_runs(id) ON DELETE CASCADE,
  subscription_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'attempting', 'sent', 'failed', 'skipped')),
  PRIMARY KEY (run_id, subscription_id)
);
CREATE INDEX idx_fast_reminder_deliveries_state ON parish_fast_reminder_deliveries(state, run_id);

CREATE TABLE parish_fast_reminder_responses (
  parish_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES parish_fast_reminder_runs(id) ON DELETE CASCADE,
  donor_id TEXT NOT NULL,
  opened_at INTEGER,
  giving_at INTEGER,
  serving_at INTEGER,
  PRIMARY KEY (run_id, donor_id)
);

-- Apply the same parish closure barriers used by the rest of the central store.
CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminders_insert"
BEFORE INSERT ON "parish_fast_reminders"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((NEW.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminders_update"
BEFORE UPDATE ON "parish_fast_reminders"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((OLD.parish_id = c.parish_id) OR (NEW.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminders_delete"
BEFORE DELETE ON "parish_fast_reminders"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (c.state IN ('preparing','closed')) AND ((OLD.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminder_runs_insert"
BEFORE INSERT ON "parish_fast_reminder_runs"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((NEW.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminder_runs_update"
BEFORE UPDATE ON "parish_fast_reminder_runs"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((OLD.parish_id = c.parish_id) OR (NEW.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminder_runs_delete"
BEFORE DELETE ON "parish_fast_reminder_runs"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (c.state IN ('preparing','closed')) AND ((OLD.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminder_deliveries_insert"
BEFORE INSERT ON "parish_fast_reminder_deliveries"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((NEW.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminder_deliveries_update"
BEFORE UPDATE ON "parish_fast_reminder_deliveries"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((OLD.parish_id = c.parish_id) OR (NEW.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminder_deliveries_delete"
BEFORE DELETE ON "parish_fast_reminder_deliveries"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (c.state IN ('preparing','closed')) AND ((OLD.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminder_responses_insert"
BEFORE INSERT ON "parish_fast_reminder_responses"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((NEW.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminder_responses_update"
BEFORE UPDATE ON "parish_fast_reminder_responses"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((OLD.parish_id = c.parish_id) OR (NEW.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;

CREATE TRIGGER IF NOT EXISTS "portability_parish_fast_reminder_responses_delete"
BEFORE DELETE ON "parish_fast_reminder_responses"
WHEN EXISTS (SELECT 1 FROM parish_data_closures c WHERE (c.state IN ('preparing','closed')) AND ((OLD.parish_id = c.parish_id)))
BEGIN SELECT RAISE(ABORT, 'PARISH_CLOSURE_WRITE_BLOCKED'); END;
