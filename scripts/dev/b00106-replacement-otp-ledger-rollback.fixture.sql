-- INVERSE CANDIDATE: disposable fixture only; not authorized for live execution.
-- Caller owns transaction. Refuse rollback if any replacement row exists. Preserve V4 guards,
-- grants, composite FKs and one-per-action historical indexes unchanged.
DO $fixture$
DECLARE
 parent constant uuid := '978fd789-c82f-487a-8a6c-ba5039f0bf5c';
 old_action constant text := 'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
 v1 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1';
 v2 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V2';
 v3 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V3';
 v4 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4';
 replacement constant text := 'APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
 old_check text := format('CHECK ((action = ANY (ARRAY[%L::text, %L::text, %L::text, %L::text, %L::text, %L::text])))',old_action,v1,v2,v3,v4,replacement);
 old_read text := format('((job_id = %L::uuid) AND (action = ANY (ARRAY[%L::text, %L::text, %L::text, %L::text, %L::text, %L::text])))',parent,old_action,v1,v2,v3,v4,replacement);
 old_insert text := format('((job_id = %L::uuid) AND (action = ANY (ARRAY[%L::text, %L::text, %L::text])))',parent,old_action,v4,replacement);
 t record;
 has_replacement boolean;
BEGIN
 IF (current_database()='b00106_successor_registry_qa' AND current_user='postgres' AND session_user='postgres'
  AND current_setting('cst.b00106_successor_fixture',true)='DISPOSABLE_REGISTRY_ONLY'
  AND current_setting('cst.b00106_replacement_otp_fixture',true)='DISPOSABLE_ONLY'
  AND current_setting('server_version_num')::int BETWEEN 160000 AND 179999
  AND (inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet)) IS NOT TRUE
 THEN RAISE EXCEPTION 'REPLACEMENT_OTP_DISPOSABLE_ONLY'; END IF;
 LOCK TABLE ai_task_bridge.b00106_recovery_otp_issues,ai_task_bridge.b00106_recovery_otp_attempts,
  ai_task_bridge.b00106_recovery_otp_confirmations IN ACCESS EXCLUSIVE MODE;
 FOR t IN SELECT * FROM (VALUES ('issues','issue','ai_task_b00106_v2_owner_issuer_dev'),
  ('attempts','attempt','ai_task_b00106_v2_owner_issuer_dev'),
  ('confirmations','confirmation','ai_task_b00106_consent_writer_dev')) v(suffix,stem,writer)
 LOOP
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM ai_task_bridge.%I WHERE action=$1)','b00106_recovery_otp_'||t.suffix) INTO has_replacement USING replacement;
  IF has_replacement THEN RAISE EXCEPTION 'REPLACEMENT_OTP_ROLLBACK_HISTORY_EXISTS'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
   AND c.relrowsecurity AND c.relforcerowsecurity)
  OR NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
   AND c.conname='b00106_recovery_otp_'||t.suffix||'_action_check' AND c.convalidated AND c.contype='c'
   AND pg_get_constraintdef(c.oid)=old_check)
  OR (SELECT count(*) FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix)<>2
  OR NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_insert' AND p.cmd='INSERT' AND p.roles=ARRAY[t.writer::name] AND p.with_check=old_insert)
  OR NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_read' AND p.cmd='SELECT' AND p.roles=ARRAY['ai_task_b00106_owner_approval_reader_dev'::name] AND p.qual=old_read)
  THEN RAISE EXCEPTION 'REPLACEMENT_OTP_LEDGER_LAYOUT_CHANGED'; END IF;
 END LOOP;
 -- The historical one-per-action indexes already include replacement, because
 -- only V4 is excluded. No reissue, retry or V4 trigger change in this fixture.
 FOR t IN SELECT * FROM (VALUES ('issues','issue'),('attempts','attempt'),('confirmations','confirmation')) v(suffix,stem)
 LOOP
  EXECUTE format('ALTER TABLE ai_task_bridge.%I DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK(action IN (%L,%L,%L,%L,%L))',
   'b00106_recovery_otp_'||t.suffix,'b00106_recovery_otp_'||t.suffix||'_action_check',
   'b00106_recovery_otp_'||t.suffix||'_action_check',old_action,v1,v2,v3,v4);
  EXECUTE format('ALTER POLICY %I ON ai_task_bridge.%I WITH CHECK(job_id=%L::uuid AND action IN (%L,%L))',
   'b00106_recovery_'||t.stem||'_insert','b00106_recovery_otp_'||t.suffix,parent,old_action,v4);
  EXECUTE format('ALTER POLICY %I ON ai_task_bridge.%I USING(job_id=%L::uuid AND action IN (%L,%L,%L,%L,%L))',
   'b00106_recovery_'||t.stem||'_read','b00106_recovery_otp_'||t.suffix,parent,old_action,v1,v2,v3,v4);
 END LOOP;
END $fixture$;
