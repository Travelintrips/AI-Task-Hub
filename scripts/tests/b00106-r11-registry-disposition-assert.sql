-- Synthetic evidence only, on repository registry and V2 ledger schema.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
DO $$ BEGIN
 IF current_database()<>'b00106_refresh_qa' OR inet_server_addr() IS NOT NULL OR current_setting('cst.b00106_refresh_fixture',true) IS DISTINCT FROM 'DISPOSABLE_ONLY' THEN RAISE EXCEPTION 'fixture only'; END IF;
END $$;
UPDATE ai_task_bridge.jobs SET status='RUNNING',owner='gpt02-dev',lease_token='11111111-1111-4111-8111-111111111111',lease_until=clock_timestamp()-interval '1 minute' WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) VALUES('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','synthetic-claim','JOB_CLAIMED','gpt02-dev',jsonb_build_object('initial',true,'reservationReceiptId','00000000-0000-4000-8000-000000000001'));
CREATE TEMP TABLE before_state AS SELECT
 (SELECT jsonb_agg(to_jsonb(j) ORDER BY id) FROM ai_task_bridge.jobs j WHERE id<>'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') AS other_jobs,
 (SELECT to_jsonb(j)-'status'-'result_summary'-'updated_at' FROM ai_task_bridge.jobs j WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') AS immutable_job,
 (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM ai_task_bridge.job_events e) AS events,
 (SELECT jsonb_agg(to_jsonb(l) ORDER BY replacement_id) FROM ai_task_bridge.b00106_replacement_refresh_consumption l) AS ledger,
 (SELECT encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') FROM ai_task_bridge.jobs j WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') AS row_hash;
CREATE FUNCTION pg_temp.dispose_r11(expected text,force_rollback boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE j ai_task_bridge.jobs%ROWTYPE; n int;
BEGIN
 -- Serialize exact identities and collision scans in this isolated rehearsal.
 LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,ai_task_bridge.b00106_replacement_refresh_consumption IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO STRICT j FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' FOR UPDATE;
 IF j.source<>'OPENCLAW' OR j.status<>'RUNNING' OR j.owner<>'gpt02-dev' OR j.lease_token IS NULL OR j.lease_until IS NULL OR j.lease_until>=clock_timestamp()
 OR encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') IS DISTINCT FROM expected
 OR j.callback_id IS NOT NULL OR j.callback_received_at IS NOT NULL OR j.result_verified_at IS NOT NULL OR j.result_summary IS NOT NULL
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=j.id)<>2
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE job_id=j.id AND kind='JOB_CLAIMED' AND sender='gpt02-dev' AND payload->>'initial'='true' AND payload->>'reservationReceiptId'='00000000-0000-4000-8000-000000000001')
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.b00106_replacement_refresh_consumption l JOIN ai_task_bridge.job_events e ON e.id=l.receipt_id WHERE l.replacement_id=j.id AND l.proof_domain='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2' AND l.approval_pr=999 AND e.kind='B00106_SUCCESSOR_RESERVED' AND e.payload->>'refreshProofSha256'=l.proof_sha256)
 OR EXISTS(SELECT 1 FROM ai_task_bridge.sessions WHERE job_id=j.id)
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c' AND status='BLOCKED')
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND status='FAILED')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92' OR idempotency_key='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE event_id IN ('b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','synthetic-admin-no-effect'))
 THEN RAISE EXCEPTION 'DISPOSITION_DENIED'; END IF;
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) VALUES(j.id,'synthetic-admin-no-effect','B00106_R11_ADMIN_NO_EFFECT_DISPOSITION','cst-dev-successor-reconciler',jsonb_build_object('fixtureOnly',true,'grantsClaim',false,'grantsExecution',false,'grantsResult',false,'grantsAck',false));
 IF force_rollback THEN RAISE EXCEPTION 'FORCED_ROLLBACK'; END IF;
 UPDATE ai_task_bridge.jobs SET status='FAILED',result_summary='ADMIN_NO_EFFECT_NOT_WORKER_RESULT',updated_at=clock_timestamp() WHERE id=j.id AND status='RUNNING' AND lease_until<clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'UPDATE_ROW_COUNT'; END IF;
END $fn$;
DO $test$
DECLARE h text;
BEGIN
 SELECT row_hash INTO h FROM before_state;
 BEGIN PERFORM pg_temp.dispose_r11(repeat('0',64)); RAISE EXCEPTION 'wrong digest accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'DISPOSITION_DENIED' THEN RAISE; END IF; END;
 BEGIN PERFORM pg_temp.dispose_r11(h,true); RAISE EXCEPTION 'rollback missing'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'FORCED_ROLLBACK' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE event_id='synthetic-admin-no-effect') THEN RAISE EXCEPTION 'rollback leaked'; END IF;
 BEGIN
  INSERT INTO ai_task_bridge.sessions(source,session_id,state,job_id) VALUES('OPENCLAW','qa-session','RUNNING','6e65c1b6-1881-4d1d-9804-ad9a188bfe0a');
  PERFORM pg_temp.dispose_r11(h); RAISE EXCEPTION 'active session accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'DISPOSITION_DENIED' THEN RAISE; END IF; END;
 PERFORM pg_temp.dispose_r11(h);
 IF (SELECT status FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')<>'FAILED' OR
 (SELECT count(*) FROM ai_task_bridge.job_events WHERE event_id='synthetic-admin-no-effect')<>1 OR
 (SELECT other_jobs FROM before_state) IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(j) ORDER BY id) FROM ai_task_bridge.jobs j WHERE id<>'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') OR
 (SELECT immutable_job FROM before_state) IS DISTINCT FROM (SELECT to_jsonb(j)-'status'-'result_summary'-'updated_at' FROM ai_task_bridge.jobs j WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') OR
 (SELECT events FROM before_state) IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM ai_task_bridge.job_events e WHERE event_id<>'synthetic-admin-no-effect') OR
 (SELECT ledger FROM before_state) IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(l) ORDER BY replacement_id) FROM ai_task_bridge.b00106_replacement_refresh_consumption l)
 THEN RAISE EXCEPTION 'history drift'; END IF;
 BEGIN PERFORM pg_temp.dispose_r11(h); RAISE EXCEPTION 'replay accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'DISPOSITION_DENIED' THEN RAISE; END IF; END;
END $test$;
SELECT 'R11_REAL_REGISTRY_V2_LEDGER_DISPOSITION_FIXTURE_PASS' AS result;
ROLLBACK;
