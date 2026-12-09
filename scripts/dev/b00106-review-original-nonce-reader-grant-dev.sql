-- B001-06 DEV ONLY. Existing Owner approval reader receives only three
-- identity columns in the original nonce ledger. No nonce/hash disclosure.
-- Does not authorize review renewal, OTP, claim, worker or PROD.
BEGIN;
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles
   WHERE rolname='ai_task_b00106_owner_approval_reader_dev'
    AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'EXISTING_SCOPED_READER_NOT_VALID';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class
   WHERE oid='ai_task_bridge.b00106_openclaw_review_consumptions'::regclass
    AND relrowsecurity AND relforcerowsecurity) THEN
  RAISE EXCEPTION 'EXISTING_NONCE_RLS_NOT_FORCED';
 END IF;
 IF has_any_column_privilege('ai_task_b00106_owner_approval_reader_dev',
   'ai_task_bridge.b00106_openclaw_review_consumptions','INSERT')
 OR has_any_column_privilege('ai_task_b00106_owner_approval_reader_dev',
   'ai_task_bridge.b00106_openclaw_review_consumptions','UPDATE')
 OR has_table_privilege('ai_task_b00106_owner_approval_reader_dev',
   'ai_task_bridge.b00106_openclaw_review_consumptions','INSERT')
 OR has_table_privilege('ai_task_b00106_owner_approval_reader_dev',
   'ai_task_bridge.b00106_openclaw_review_consumptions','UPDATE')
 OR has_table_privilege('ai_task_b00106_owner_approval_reader_dev',
   'ai_task_bridge.b00106_openclaw_review_consumptions','DELETE') THEN
  RAISE EXCEPTION 'READER_MUST_REMAIN_READ_ONLY';
 END IF;
END $$;
GRANT USAGE ON SCHEMA ai_task_bridge
 TO ai_task_b00106_owner_approval_reader_dev;
GRANT SELECT(job_id,source_sha256,review_run_id)
 ON ai_task_bridge.b00106_openclaw_review_consumptions
 TO ai_task_b00106_owner_approval_reader_dev;
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies
  WHERE schemaname='ai_task_bridge'
    AND tablename='b00106_openclaw_review_consumptions'
    AND policyname='b00106_owner_reader_original_nonce_dev') THEN
  CREATE POLICY b00106_owner_reader_original_nonce_dev
  ON ai_task_bridge.b00106_openclaw_review_consumptions
  FOR SELECT TO ai_task_b00106_owner_approval_reader_dev
  USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
 END IF;
END $$;
COMMIT;
