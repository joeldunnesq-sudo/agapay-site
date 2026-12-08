-- The old Worker can still serve requests while this migration is applied.
-- Activate the donor guard after the compatible Worker finishes deployment.
INSERT INTO app_settings (key, value, updated_at)
VALUES ('identity_delete_guard_rollout_v1', 'pending_worker', datetime('now'))
ON CONFLICT(key) DO NOTHING;

CREATE TRIGGER IF NOT EXISTS identity_donors_require_scoped_delete
BEFORE DELETE ON donors
WHEN NOT EXISTS (
  SELECT 1 FROM app_settings
  WHERE key = 'identity_delete_guard_rollout_v1' AND value = 'pending_worker'
)
AND NOT EXISTS (
  SELECT 1 FROM app_settings
  WHERE key = 'donor_identity_delete_permit:' || OLD.email AND value = 'authorized'
)
BEGIN
  SELECT RAISE(ABORT, 'AGAPAY requires an account-scoped delete for My AGAPAY accounts');
END;

CREATE TRIGGER IF NOT EXISTS identity_platform_users_prevent_delete
BEFORE DELETE ON platform_users
BEGIN
  SELECT RAISE(ABORT, 'AGAPAY platform identities can be disabled without deleting them');
END;
