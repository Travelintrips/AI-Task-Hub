-- SOURCE REVIEW / DISPOSABLE PG17 ONLY. This is not a hosted migration.
-- Keep every historical row, role, grant and V4 trigger; only replacement
-- receives one additional issue after expiry and before any attempt.
DO $gate$
DECLARE v4 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4';
 replacement constant text := 'APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
 parent constant uuid := '978fd789-c82f-487a-8a6c-ba5039f0bf5c';
BEGIN
 IF (current_database()='b00106_successor_registry_qa' AND current_user='postgres' AND session_user='postgres'
  AND current_setting('cst.b00106_successor_fixture',true)='DISPOSABLE_REGISTRY_ONLY'
  AND current_setting('cst.b00106_replacement_reissue_fixture',true)='DISPOSABLE_ONLY'
  AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
  AND (inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet)) IS NOT TRUE
 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_DISPOSABLE_ONLY'; END IF;
 LOCK TABLE ai_task_bridge.b00106_recovery_otp_issues,ai_task_bridge.b00106_recovery_otp_attempts,
  ai_task_bridge.b00106_recovery_otp_confirmations IN ACCESS EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('ai_task_bridge.b00106_otp_historical_issue_once')
  AND i.indrelid='ai_task_bridge.b00106_recovery_otp_issues'::regclass AND i.indisunique AND i.indisvalid
  AND pg_get_indexdef(i.indexrelid)=format('CREATE UNIQUE INDEX b00106_otp_historical_issue_once ON ai_task_bridge.b00106_recovery_otp_issues USING btree (job_id, action) WHERE (action <> %L::text)',v4))
 OR NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('ai_task_bridge.b00106_otp_historical_attempt_once')
  AND i.indrelid='ai_task_bridge.b00106_recovery_otp_attempts'::regclass AND i.indisunique AND i.indisvalid
  AND pg_get_indexdef(i.indexrelid)=format('CREATE UNIQUE INDEX b00106_otp_historical_attempt_once ON ai_task_bridge.b00106_recovery_otp_attempts USING btree (job_id, action) WHERE (action <> %L::text)',v4))
 OR (SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action=replacement)>1
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action=replacement AND (job_id<>parent OR expires_at>clock_timestamp()))
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE action=replacement)
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE action=replacement)
 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_BASELINE_REQUIRED'; END IF;
END $gate$;
DROP INDEX ai_task_bridge.b00106_otp_historical_issue_once;
CREATE UNIQUE INDEX b00106_otp_historical_issue_once ON ai_task_bridge.b00106_recovery_otp_issues(job_id,action)
 WHERE action NOT IN ('APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4','APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1');
ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues
 ADD CONSTRAINT b00106_otp_replacement_no_overlap EXCLUDE USING gist (tstzrange(issued_at,expires_at,'[)') WITH &&)
 WHERE (action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1');
CREATE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $guard$
DECLARE
 scope constant text := 'APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
 parent constant uuid := '978fd789-c82f-487a-8a6c-ba5039f0bf5c';
 at_time timestamptz;
BEGIN
 IF NEW.action<>scope OR NEW.job_id<>parent OR TG_OP<>'INSERT' OR TG_TABLE_SCHEMA<>'ai_task_bridge'
 OR TG_TABLE_NAME NOT IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')
 OR current_setting('transaction_isolation')<>'serializable'
 OR session_user<>(CASE WHEN TG_TABLE_NAME='b00106_recovery_otp_confirmations'
  THEN 'ai_task_b00106_consent_writer_dev' ELSE 'ai_task_b00106_v2_owner_issuer_dev' END)
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='B00106_REPLACEMENT_REISSUE_SCOPE_REQUIRED'; END IF;
 PERFORM pg_advisory_xact_lock(1460604371,475);
 at_time:=clock_timestamp();
 IF EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE job_id=parent AND action=scope)
 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_ALREADY_CONFIRMED'; END IF;
 IF TG_TABLE_NAME='b00106_recovery_otp_issues' THEN
  IF NEW.issued_at>at_time OR NEW.expires_at<=at_time
   OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_issues WHERE job_id=parent AND action=scope AND expires_at>at_time)
   OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE job_id=parent AND action=scope)
   OR (SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_issues WHERE job_id=parent AND action=scope)>=2
  THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_REISSUE_DENIED'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_issues i WHERE i.job_id=parent AND i.action=scope
   AND i.issue_nonce_sha256=NEW.issue_nonce_sha256 AND i.ticket_sha256=NEW.ticket_sha256
   AND i.issued_at<=at_time AND i.expires_at>at_time)
  THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_EXPIRED_OR_WRONG_GENERATION'; END IF;
  IF TG_TABLE_NAME='b00106_recovery_otp_attempts' AND EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE job_id=parent AND action=scope)
  THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_ATTEMPT_ALREADY_USED'; END IF;
  IF TG_TABLE_NAME='b00106_recovery_otp_confirmations' AND NOT EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts
   WHERE job_id=parent AND action=scope AND issue_nonce_sha256=NEW.issue_nonce_sha256 AND ticket_sha256=NEW.ticket_sha256)
  THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_ATTEMPT_REQUIRED'; END IF;
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard() FROM PUBLIC;
CREATE TRIGGER b00106_otp_replacement_issue_guard BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_issues
 FOR EACH ROW WHEN (NEW.action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')
 EXECUTE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard();
CREATE TRIGGER b00106_otp_replacement_attempt_guard BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_attempts
 FOR EACH ROW WHEN (NEW.action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')
 EXECUTE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard();
CREATE TRIGGER b00106_otp_replacement_confirm_guard BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_confirmations
 FOR EACH ROW WHEN (NEW.action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')
 EXECUTE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard();
