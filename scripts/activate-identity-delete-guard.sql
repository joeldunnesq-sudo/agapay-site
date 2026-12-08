UPDATE app_settings
SET value = 'active', updated_at = datetime('now')
WHERE key = 'identity_delete_guard_rollout_v1' AND value = 'pending_worker';
