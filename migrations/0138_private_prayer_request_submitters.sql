-- Retain prayer history and its related records while allowing private submissions
-- from a signed-in account without creating a directory person or household.

ALTER TABLE koinonia_prayer_requests RENAME TO koinonia_prayer_requests_previous;
ALTER TABLE koinonia_prayer_acknowledgements RENAME TO koinonia_prayer_acknowledgements_previous;
ALTER TABLE koinonia_prayer_reports RENAME TO koinonia_prayer_reports_previous;
ALTER TABLE koinonia_prayer_activity RENAME TO koinonia_prayer_activity_previous;

CREATE TABLE IF NOT EXISTS koinonia_prayer_requests (
  id                       TEXT    PRIMARY KEY,
  parish_id                TEXT    NOT NULL,
  household_id             TEXT,
  submitted_by_person_id   TEXT    REFERENCES directory_people(id) ON DELETE CASCADE,
  submitted_by_user_id     TEXT    REFERENCES platform_users(id) ON DELETE CASCADE,
  body                     TEXT    NOT NULL,
  visibility               TEXT    NOT NULL DEFAULT 'parish_members'
                                  CHECK (visibility IN ('parish_members', 'clergy_only')),
  anonymous_to_parish      INTEGER NOT NULL DEFAULT 0 CHECK (anonymous_to_parish IN (0, 1)),
  status                   TEXT    NOT NULL DEFAULT 'pending'
                                  CHECK (status IN ('pending', 'active', 'answered', 'flagged', 'declined', 'archived')),
  moderation_note          TEXT,
  decline_reason           TEXT,
  created_at               INTEGER NOT NULL,
  updated_at               INTEGER NOT NULL,
  published_at             INTEGER,
  expires_at               INTEGER,
  answered_at              INTEGER,
  archived_at              INTEGER,
  revision                 INTEGER NOT NULL DEFAULT 1,
  CHECK ((submitted_by_person_id IS NULL) <> (submitted_by_user_id IS NULL)),
  CHECK (submitted_by_user_id IS NULL OR visibility = 'clergy_only')
);

CREATE TABLE IF NOT EXISTS koinonia_prayer_acknowledgements (
  request_id       TEXT    NOT NULL REFERENCES koinonia_prayer_requests(id) ON DELETE CASCADE,
  parish_id        TEXT    NOT NULL,
  person_id        TEXT    NOT NULL REFERENCES directory_people(id) ON DELETE CASCADE,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (request_id, person_id)
);

CREATE TABLE IF NOT EXISTS koinonia_prayer_reports (
  id                 TEXT    PRIMARY KEY,
  request_id         TEXT    NOT NULL REFERENCES koinonia_prayer_requests(id) ON DELETE CASCADE,
  parish_id          TEXT    NOT NULL,
  reporter_person_id TEXT    NOT NULL REFERENCES directory_people(id) ON DELETE CASCADE,
  reason             TEXT,
  created_at         INTEGER NOT NULL,
  resolved_at        INTEGER,
  UNIQUE (request_id, reporter_person_id)
);

CREATE TABLE IF NOT EXISTS koinonia_prayer_activity (
  id               TEXT    PRIMARY KEY,
  parish_id        TEXT    NOT NULL,
  request_id       TEXT    NOT NULL REFERENCES koinonia_prayer_requests(id) ON DELETE CASCADE,
  actor_type       TEXT    NOT NULL CHECK (actor_type IN ('member', 'parish_dashboard', 'system')),
  actor_person_id  TEXT,
  action           TEXT    NOT NULL,
  detail           TEXT,
  created_at       INTEGER NOT NULL
);

INSERT INTO koinonia_prayer_requests
  (id, parish_id, household_id, submitted_by_person_id, body, visibility, anonymous_to_parish, status, moderation_note, decline_reason, created_at, updated_at, published_at, expires_at, answered_at, archived_at, revision)
SELECT id, parish_id, household_id, submitted_by_person_id, body, visibility, anonymous_to_parish, status, moderation_note, decline_reason, created_at, updated_at, published_at, expires_at, answered_at, archived_at, revision FROM koinonia_prayer_requests_previous;
INSERT INTO koinonia_prayer_acknowledgements SELECT * FROM koinonia_prayer_acknowledgements_previous;
INSERT INTO koinonia_prayer_reports SELECT * FROM koinonia_prayer_reports_previous;
INSERT INTO koinonia_prayer_activity SELECT * FROM koinonia_prayer_activity_previous;

DROP TABLE koinonia_prayer_activity_previous;
DROP TABLE koinonia_prayer_reports_previous;
DROP TABLE koinonia_prayer_acknowledgements_previous;
DROP TABLE koinonia_prayer_requests_previous;

CREATE INDEX IF NOT EXISTS idx_koinonia_prayer_requests_parish_status
  ON koinonia_prayer_requests(parish_id, status, visibility, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_koinonia_prayer_requests_submitter
  ON koinonia_prayer_requests(parish_id, submitted_by_person_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_koinonia_prayer_requests_expiry
  ON koinonia_prayer_requests(parish_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_koinonia_prayer_acknowledgements_request
  ON koinonia_prayer_acknowledgements(parish_id, request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_koinonia_prayer_reports_queue
  ON koinonia_prayer_reports(parish_id, resolved_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_koinonia_prayer_activity_request
  ON koinonia_prayer_activity(parish_id, request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_koinonia_prayer_requests_user
  ON koinonia_prayer_requests(parish_id, submitted_by_user_id, created_at DESC)
  WHERE submitted_by_user_id IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_acknowledgements_insert" BEFORE INSERT ON "koinonia_prayer_acknowledgements" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((NEW.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_acknowledgements_update" BEFORE UPDATE ON "koinonia_prayer_acknowledgements" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((OLD.parish_id = c.parish_id) OR (NEW.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_acknowledgements_delete" BEFORE DELETE ON "koinonia_prayer_acknowledgements" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (c.state IN ('preparing','closed')) AND ((OLD.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_activity_insert" BEFORE INSERT ON "koinonia_prayer_activity" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((NEW.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_activity_update" BEFORE UPDATE ON "koinonia_prayer_activity" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((OLD.parish_id = c.parish_id) OR (NEW.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_activity_delete" BEFORE DELETE ON "koinonia_prayer_activity" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (c.state IN ('preparing','closed')) AND ((OLD.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_reports_insert" BEFORE INSERT ON "koinonia_prayer_reports" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((NEW.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_reports_update" BEFORE UPDATE ON "koinonia_prayer_reports" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((OLD.parish_id = c.parish_id) OR (NEW.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_reports_delete" BEFORE DELETE ON "koinonia_prayer_reports" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (c.state IN ('preparing','closed')) AND ((OLD.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_requests_insert" BEFORE INSERT ON "koinonia_prayer_requests" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((NEW.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_requests_update" BEFORE UPDATE ON "koinonia_prayer_requests" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (1=1) AND ((OLD.parish_id = c.parish_id) OR (NEW.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
CREATE TRIGGER IF NOT EXISTS "portability_koinonia_prayer_requests_delete" BEFORE DELETE ON "koinonia_prayer_requests" WHEN EXISTS(SELECT 1 FROM parish_data_closures c WHERE (c.state IN ('preparing','closed')) AND ((OLD.parish_id = c.parish_id))) BEGIN SELECT RAISE(ABORT,'PARISH_CLOSURE_WRITE_BLOCKED'); END;
