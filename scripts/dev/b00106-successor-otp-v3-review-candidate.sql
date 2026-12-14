-- REVIEW-ONLY CST-DEV V3 durable reservation incident recovery.
-- Preserve exact V1 and V2 rows. V2 was correctly confirmed but its old
-- reservation window expired without a child. Only a new, exact V3 OTP
-- authorizes one BLOCKED successor. No automatic migration or row rewrite.
BEGIN;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout='2500ms';
SET LOCAL statement_timeout='20s';
DO $gate$
DECLARE
 fixture boolean;
 parent uuid := '978fd789-c82f-487a-8a6c-ba5039f0bf5c';
 v1 text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1';
 old_action text := 'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
 v2 text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V2';
 v3 text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V3';
 expected_check text := 'CHECK ((action = ANY (ARRAY[''APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1''::text, ''APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1''::text, ''APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V2''::text])))';
 expected_insert text := '((job_id = ''978fd789-c82f-487a-8a6c-ba5039f0bf5c''::uuid) AND (action = ANY (ARRAY[''APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1''::text, ''APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V2''::text])))';
 expected_read text := '((job_id = ''978fd789-c82f-487a-8a6c-ba5039f0bf5c''::uuid) AND (action = ANY (ARRAY[''APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1''::text, ''APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1''::text, ''APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V2''::text])))';
 t record;
 old_issue record;
 v2_lineage record;
BEGIN
 fixture := current_database()='b00106_successor_registry_qa'
  AND current_setting('cst.b00106_successor_fixture',true)='DISPOSABLE_REGISTRY_ONLY'
  AND current_setting('cst.b00106_successor_otp_v3_fixture',true)='DISPOSABLE_ONLY';
 IF current_user<>'postgres' OR session_user<>'postgres' OR NOT (
  fixture IS TRUE OR (current_database()='postgres'
    AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
    AND current_setting('cst.verified_supabase_project_ref',true)='xssrfshdrtdfupgqwfdw'
    AND current_setting('cst.b00106_successor_otp_v3_approval',true)='EXPLICIT_REVIEWED_CST_DEV_CONFIRMED_EXPIRED_V2_TO_V3_ONCE')
 ) IS TRUE THEN RAISE EXCEPTION 'SUCCESSOR_OTP_REISSUE_EXPLICIT_GATE_REQUIRED'; END IF;
 LOCK TABLE ai_task_bridge.b00106_recovery_otp_issues,ai_task_bridge.b00106_recovery_otp_attempts,
  ai_task_bridge.b00106_recovery_otp_confirmations IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.autonomous_batch_jobs,ai_task_bridge.jobs IN SHARE ROW EXCLUSIVE MODE;
 FOR t IN SELECT * FROM (VALUES
  ('issues','issue','ai_task_b00106_v2_owner_issuer_dev'),
  ('attempts','attempt','ai_task_b00106_v2_owner_issuer_dev'),
  ('confirmations','confirmation','ai_task_b00106_consent_writer_dev')
 ) v(suffix,stem,writer)
 LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
   AND c.relrowsecurity AND c.relforcerowsecurity)
  OR NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
   AND c.conname='b00106_recovery_otp_'||t.suffix||'_action_check' AND c.convalidated AND c.contype='c'
   AND pg_get_constraintdef(c.oid)=expected_check)
  OR NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
   AND c.contype='p' AND pg_get_constraintdef(c.oid)='PRIMARY KEY (job_id, action)')
  THEN RAISE EXCEPTION 'SUCCESSOR_OTP_REISSUE_LEDGER_LAYOUT_CHANGED'; END IF;
  IF (SELECT count(*) FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix)<>2
  OR NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_insert' AND p.cmd='INSERT' AND p.roles=ARRAY[t.writer::name] AND p.with_check=expected_insert)
  OR NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_read' AND p.cmd='SELECT' AND p.roles=ARRAY['ai_task_b00106_owner_approval_reader_dev'::name] AND p.qual=expected_read)
  THEN RAISE EXCEPTION 'SUCCESSOR_OTP_REISSUE_POLICY_CHANGED'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_trigger trig WHERE NOT trig.tgisinternal AND trig.tgenabled='O'
 AND trig.tgfoid=to_regprocedure('ai_task_bridge.b00106_recovery_attempt_freshness_guard()')
 AND ((trig.tgrelid='ai_task_bridge.b00106_recovery_otp_attempts'::regclass AND trig.tgname='b00106_recovery_attempt_freshness_before_insert')
 OR (trig.tgrelid='ai_task_bridge.b00106_recovery_otp_confirmations'::regclass AND trig.tgname='b00106_recovery_confirmation_freshness_before_insert')))<>2
 THEN RAISE EXCEPTION 'SUCCESSOR_OTP_REISSUE_FRESHNESS_GUARD_MISSING'; END IF;
 SELECT i.expires_at, i.candidate_sha, encode(sha256(convert_to(to_jsonb(i)::text,'UTF8')),'hex') AS digest
 INTO old_issue FROM ai_task_bridge.b00106_recovery_otp_issues i WHERE i.job_id=parent AND i.action=v1;
 IF NOT FOUND OR old_issue.expires_at>clock_timestamp() OR (fixture IS NOT TRUE AND
  (old_issue.digest<>'c814991d348f309a4e6ac396400a04c3016af4a227da1fcfad532ca69c7a3128'
   OR old_issue.candidate_sha<>'7a5c9d8e43478c7bbef9a729f6a607bb535830d0'))
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE job_id=parent AND action IN (v1,v3))
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE job_id=parent AND action IN (v1,v3))
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_issues WHERE job_id=parent AND action=v3)
 THEN RAISE EXCEPTION 'SUCCESSOR_OTP_REISSUE_UNUSED_EXPIRED_V1_REQUIRED'; END IF;
 SELECT i.candidate_sha,i.issued_at,i.created_at,i.expires_at,a.attempted_at,k.confirmed_at,
 encode(sha256(convert_to(to_jsonb(i)::text,'UTF8')),'hex') AS issue_digest,
 encode(sha256(convert_to(to_jsonb(a)::text,'UTF8')),'hex') AS attempt_digest,
 encode(sha256(convert_to(to_jsonb(k)::text,'UTF8')),'hex') AS confirm_digest
 INTO v2_lineage FROM ai_task_bridge.b00106_recovery_otp_issues i
 JOIN ai_task_bridge.b00106_recovery_otp_attempts a USING(job_id,action)
 JOIN ai_task_bridge.b00106_recovery_otp_confirmations k USING(job_id,action)
 WHERE i.job_id=parent AND i.action=v2
 AND a.snapshot_sha256=i.snapshot_sha256 AND k.snapshot_sha256=i.snapshot_sha256
 AND a.candidate_sha=i.candidate_sha AND k.candidate_sha=i.candidate_sha
 AND a.review_evidence_sha256=i.review_evidence_sha256 AND k.review_evidence_sha256=i.review_evidence_sha256
 AND a.historical_receipt_sha256=i.historical_receipt_sha256 AND k.historical_receipt_sha256=i.historical_receipt_sha256
 AND a.ticket_sha256=i.ticket_sha256 AND k.ticket_sha256=i.ticket_sha256
 AND a.issue_nonce_sha256=i.issue_nonce_sha256 AND k.issue_nonce_sha256=i.issue_nonce_sha256
 AND a.consent_sha256=k.consent_sha256 AND a.otp_attempt_sha256=k.otp_attempt_sha256;
 IF NOT FOUND OR v2_lineage.expires_at>clock_timestamp()
 OR v2_lineage.confirmed_at>clock_timestamp()-interval '120 seconds'
 OR v2_lineage.expires_at<=v2_lineage.issued_at OR v2_lineage.expires_at>v2_lineage.issued_at+interval '300 seconds'
 OR v2_lineage.created_at<v2_lineage.issued_at OR v2_lineage.attempted_at<v2_lineage.created_at
 OR v2_lineage.confirmed_at<v2_lineage.attempted_at OR v2_lineage.confirmed_at>=v2_lineage.expires_at
 OR (fixture IS NOT TRUE AND (v2_lineage.candidate_sha<>'fb13833f13d40ce46dabbfb462eed34bf7983db3'
 OR v2_lineage.issue_digest<>'abba438aecda4aad4c8a48fc1e6fde00b0773de328592f3bcea0dab98534dcea'
 OR v2_lineage.attempt_digest<>'28f72bc9c1ee075151ef36df26357943a97f6aa20d9bfa5b427f621bc4926a05'
 OR v2_lineage.confirm_digest<>'4c75081b6d14ad2177912e87231073db37dec2d016aebc958c51841a33afb7c4'))
 THEN RAISE EXCEPTION 'SUCCESSOR_OTP_V3_EXPIRED_CONFIRMED_V2_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.autonomous_batch_jobs j JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
  WHERE j.batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND j.job_key='B001-06'
  AND j.status='PENDING' AND b.id=parent AND b.status='BLOCKED' AND b.result_summary IS NULL
  AND b.callback_received_at IS NULL AND b.result_verified_at IS NULL)
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE idempotency_key='b00106-successor:'||parent::text OR external_id LIKE 'b00106-successor:%')
 THEN RAISE EXCEPTION 'SUCCESSOR_OTP_REISSUE_PARENT_OR_CHILD_CHANGED'; END IF;
 -- Preserve both previous actions as read-only. V3 retains the exact
 -- three distinct ledger principals, expiry triggers and one-shot keys.
 FOR t IN SELECT * FROM (VALUES ('issues','issue'),('attempts','attempt'),('confirmations','confirmation')) v(suffix,stem)
 LOOP
  EXECUTE format('ALTER TABLE ai_task_bridge.%I DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK(action IN (%L,%L,%L,%L))',
   'b00106_recovery_otp_'||t.suffix,'b00106_recovery_otp_'||t.suffix||'_action_check','b00106_recovery_otp_'||t.suffix||'_action_check',old_action,v1,v2,v3);
  EXECUTE format('ALTER POLICY %I ON ai_task_bridge.%I WITH CHECK(job_id=%L::uuid AND action IN (%L,%L))',
   'b00106_recovery_'||t.stem||'_insert','b00106_recovery_otp_'||t.suffix,parent,old_action,v3);
  EXECUTE format('ALTER POLICY %I ON ai_task_bridge.%I USING(job_id=%L::uuid AND action IN (%L,%L,%L,%L))',
   'b00106_recovery_'||t.stem||'_read','b00106_recovery_otp_'||t.suffix,parent,old_action,v1,v2,v3);
 END LOOP;
END $gate$;
-- No new role, grant, credential, table, trigger, worker, or data mutation.
COMMIT;
