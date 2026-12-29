-- Rollback is deliberately destructive only for an exact, empty preparation.
-- No CASCADE, event DELETE, nonce TRUNCATE, role change or evidence removal.
SELECT pg_temp.b00106_linux_nonce_preflight('rollback');
SELECT pg_temp.b00106_linux_nonce_require_catalog();
DO $empty$
BEGIN
 IF EXISTS(SELECT 1 FROM ai_task_bridge.b00106_linux_custody_nonce_consumptions)
    OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events
     WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
      AND (event_id='b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'
       OR kind='B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED'))
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_COMMITTED_EVIDENCE_PRESERVED'; END IF;
END $empty$;
DROP TABLE ai_task_bridge.b00106_linux_custody_nonce_consumptions RESTRICT;
DROP FUNCTION ai_task_bridge.b00106_linux_nonce_commit_freshness_dev() RESTRICT;
ALTER TABLE ai_task_bridge.job_events NO FORCE ROW LEVEL SECURITY;
SELECT pg_temp.b00106_linux_nonce_postflight('rollback');
