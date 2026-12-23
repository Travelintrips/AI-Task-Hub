\set ON_ERROR_STOP on
-- Disposable behavioral model ONLY. No live schema or live IDs.
BEGIN;
DO $guard$
BEGIN
 IF current_database()<>'b00106_r11_generation3_qa' OR
 current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 OR
 current_setting('cst.test_r11_generation3',true) IS DISTINCT FROM 'DISPOSABLE_ONLY' OR
 inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'EXACT_DISPOSABLE_PG17_REQUIRED'; END IF;
END $guard$;
CREATE TEMP TABLE qa_jobs(id text PRIMARY KEY,status text,lease_until timestamptz,lease_fence text,callback text,result text,summary text,other_field text);
CREATE TEMP TABLE qa_events(job_id text,event_id text PRIMARY KEY,kind text,payload jsonb);
CREATE TEMP TABLE qa_ledger(job_id text PRIMARY KEY,receipt text,proof text,consumed boolean);
INSERT INTO qa_jobs VALUES ('synthetic-r11','RUNNING',clock_timestamp()-interval '1 minute','synthetic-fence',NULL,NULL,NULL,'preserve');
INSERT INTO qa_events VALUES ('synthetic-r11','synthetic-reserve','RESERVED','{"immutable":1}'),('synthetic-r11','synthetic-claim','CLAIMED','{"immutable":2}');
INSERT INTO qa_ledger VALUES ('synthetic-r11','synthetic-reserve','synthetic-proof',true);
CREATE TEMP TABLE qa_before AS
SELECT (SELECT jsonb_agg(to_jsonb(e) ORDER BY event_id) FROM qa_events e) AS events,
 (SELECT jsonb_agg(to_jsonb(l) ORDER BY job_id) FROM qa_ledger l) AS ledger,
 (SELECT to_jsonb(j)-'status'-'summary' FROM qa_jobs j) AS job_fields;
CREATE FUNCTION pg_temp.qa_dispose(expected_fence text,force_failure boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE j qa_jobs%ROWTYPE; n int;
BEGIN
 SELECT * INTO STRICT j FROM qa_jobs WHERE id='synthetic-r11' FOR UPDATE;
 IF j.status<>'RUNNING' OR j.lease_until>=clock_timestamp() OR j.lease_fence<>expected_fence OR
 j.callback IS NOT NULL OR j.result IS NOT NULL OR j.summary IS NOT NULL OR
 (SELECT count(*) FROM qa_events WHERE job_id=j.id)<>2 OR
 NOT EXISTS(SELECT 1 FROM qa_ledger WHERE job_id=j.id AND consumed AND receipt='synthetic-reserve' AND proof='synthetic-proof')
 THEN RAISE EXCEPTION 'RECONCILE_DENIED'; END IF;
 INSERT INTO qa_events VALUES(j.id,'synthetic-disposition','ADMIN_NO_EFFECT','{"grantsClaim":false,"grantsExecution":false,"grantsResult":false,"grantsAck":false}');
 IF force_failure THEN RAISE EXCEPTION 'FORCED_ROLLBACK'; END IF;
 UPDATE qa_jobs SET status='FAILED',summary='ADMIN_NO_EFFECT_NOT_WORKER_RESULT' WHERE id=j.id AND status='RUNNING' AND lease_until<clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'UPDATE_EXACT_ROW'; END IF;
END $fn$;
DO $test$
DECLARE rejected boolean;
BEGIN
 rejected:=false;
 BEGIN PERFORM pg_temp.qa_dispose('wrong-fence'); EXCEPTION WHEN OTHERS THEN
 IF SQLERRM<>'RECONCILE_DENIED' THEN RAISE; END IF; rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'FENCE TEST FAILED'; END IF;
 BEGIN PERFORM pg_temp.qa_dispose('synthetic-fence',true); EXCEPTION WHEN OTHERS THEN
 IF SQLERRM<>'FORCED_ROLLBACK' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM qa_events)<>2 OR (SELECT status FROM qa_jobs)<>'RUNNING' THEN RAISE EXCEPTION 'ROLLBACK FAILED'; END IF;
 PERFORM pg_temp.qa_dispose('synthetic-fence');
 IF (SELECT status FROM qa_jobs)<>'FAILED' OR (SELECT count(*) FROM qa_events)<>3 THEN RAISE EXCEPTION 'DISPOSITION FAILED'; END IF;
 IF (SELECT events FROM qa_before) IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(e) ORDER BY event_id) FROM qa_events e WHERE kind<>'ADMIN_NO_EFFECT') OR
 (SELECT ledger FROM qa_before) IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(l) ORDER BY job_id) FROM qa_ledger l) OR
 (SELECT job_fields FROM qa_before) IS DISTINCT FROM (SELECT to_jsonb(j)-'status'-'summary' FROM qa_jobs j)
 THEN RAISE EXCEPTION 'HISTORICAL DRIFT'; END IF;
 rejected:=false;
 BEGIN PERFORM pg_temp.qa_dispose('synthetic-fence'); EXCEPTION WHEN OTHERS THEN
 IF SQLERRM<>'RECONCILE_DENIED' THEN RAISE; END IF; rejected:=true; END;
 IF NOT rejected OR (SELECT count(*) FROM qa_events)<>3 THEN RAISE EXCEPTION 'REPLAY FAILED'; END IF;
END $test$;
SELECT 'R11_DISPOSABLE_PG17_MODEL_PASS: fence, atomic rollback, append-only history, ledger unchanged, replay denied' AS result;
ROLLBACK;
