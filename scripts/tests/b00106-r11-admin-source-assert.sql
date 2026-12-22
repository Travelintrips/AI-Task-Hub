
INSERT INTO public.autonomous_batches(id,company_id,label) VALUES('cca69bba-0582-474b-aec8-1c478afbf09e','default','synthetic R11');
INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title,status,bridge_job_id,bridge_callback_id) VALUES('cca69bba-0582-474b-aec8-1c478afbf09e','B001-06','synthetic','PENDING','978fd789-c82f-487a-8a6c-ba5039f0bf5c','fixture'),('cca69bba-0582-474b-aec8-1c478afbf09e','B001-07','synthetic','PENDING',NULL,NULL);
UPDATE ai_task_bridge.jobs SET status='RUNNING',owner='gpt02-dev',lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '1 second' WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload,received_at) SELECT '00000000-0000-4000-8000-000000000002',j.id,'fixture-claim','JOB_CLAIMED','gpt02-dev',jsonb_build_object('initial',true,'reservationReceiptId','00000000-0000-4000-8000-000000000001','leaseFenceHash',encode(sha256(convert_to(j.lease_token::text,'UTF8')),'hex')),clock_timestamp() FROM ai_task_bridge.jobs j WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
SELECT pg_sleep(1.1);
CREATE TEMP TABLE prior AS SELECT j.id,to_jsonb(j) AS row,
 (SELECT jsonb_agg(to_jsonb(e) ORDER BY received_at,id) FROM ai_task_bridge.job_events e WHERE e.job_id=j.id) AS events
 FROM ai_task_bridge.jobs j;
CREATE TEMP TABLE prior_ledger AS SELECT to_jsonb(l) AS row FROM ai_task_bridge.b00106_replacement_refresh_consumption l;
SELECT encode(sha256(convert_to(row::text,'UTF8')),'hex') AS r11row,encode(sha256(convert_to(events::text,'UTF8')),'hex') AS r11events FROM prior WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' \gset
SELECT encode(sha256(convert_to(row::text,'UTF8')),'hex') AS parentrow,encode(sha256(convert_to(events::text,'UTF8')),'hex') AS parentevents FROM prior WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c' \gset
SELECT encode(sha256(convert_to(row::text,'UTF8')),'hex') AS archiverow,encode(sha256(convert_to(events::text,'UTF8')),'hex') AS archiveevents FROM prior WHERE id='279452c5-0ba9-4ddc-8666-b4bd6aa58819' \gset
SELECT encode(sha256(convert_to((row-'prior_disposition_event_id'-'prior_disposition_sha256')::text,'UTF8')),'hex') AS ledger FROM prior_ledger \gset
BEGIN;
LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,ai_task_bridge.b00106_replacement_refresh_consumption,public.autonomous_batches,public.autonomous_batch_jobs,public.autonomous_batch_dispatch_outbox IN SHARE ROW EXCLUSIVE MODE NOWAIT;
EXECUTE r11_disposition(repeat('0',64),:'r11events',:'ledger',:'parentevents',:'archiveevents','e0e30b65d4b3e8475d9f12fc3dc6b03265e79ebc4717ab8cb60b2c645c300817','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',repeat('1',64),repeat('2',64),'00000000-0000-4000-8000-000000000003',true,:'parentrow',:'archiverow');
DO $$ BEGIN IF (SELECT to_jsonb(j) FROM ai_task_bridge.jobs j WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') IS DISTINCT FROM (SELECT row FROM prior WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') THEN RAISE EXCEPTION 'wrong digest mutated'; END IF; END $$;
ROLLBACK;
BEGIN;
INSERT INTO ai_task_bridge.jobs(id,status,source,external_id,idempotency_key,title) VALUES('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','BLOCKED','OPENCLAW','collision','collision','fixture');
EXECUTE r11_disposition(:'r11row',:'r11events',:'ledger',:'parentevents',:'archiveevents','e0e30b65d4b3e8475d9f12fc3dc6b03265e79ebc4717ab8cb60b2c645c300817','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',repeat('1',64),repeat('2',64),'00000000-0000-4000-8000-000000000003',true,:'parentrow',:'archiverow');
DO $$ BEGIN IF (SELECT status FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')<>'RUNNING' THEN RAISE EXCEPTION 'collision admitted'; END IF; END $$;
ROLLBACK;
BEGIN;
LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,ai_task_bridge.b00106_replacement_refresh_consumption,public.autonomous_batches,public.autonomous_batch_jobs,public.autonomous_batch_dispatch_outbox IN SHARE ROW EXCLUSIVE MODE NOWAIT;
EXECUTE r11_disposition(:'r11row',:'r11events',:'ledger',:'parentevents',:'archiveevents','e0e30b65d4b3e8475d9f12fc3dc6b03265e79ebc4717ab8cb60b2c645c300817','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',repeat('1',64),repeat('2',64),'00000000-0000-4000-8000-000000000003',false,:'parentrow',:'archiverow');
DO $$ BEGIN IF (SELECT status FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')<>'RUNNING' THEN RAISE EXCEPTION 'nonfixture admitted'; END IF; END $$;
EXECUTE r11_disposition(:'r11row',:'r11events',:'ledger',:'parentevents',:'archiveevents','e0e30b65d4b3e8475d9f12fc3dc6b03265e79ebc4717ab8cb60b2c645c300817','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',repeat('1',64),repeat('2',64),'00000000-0000-4000-8000-000000000003',true,:'parentrow',:'archiverow');
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND status='FAILED' AND callback_id IS NULL AND result_verified_at IS NULL)
 OR (SELECT to_jsonb(j)-'status'-'result_summary'-'updated_at' FROM ai_task_bridge.jobs j WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') IS DISTINCT FROM (SELECT row-'status'-'result_summary'-'updated_at' FROM prior WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')
 OR EXISTS(SELECT 1 FROM prior p JOIN ai_task_bridge.jobs j USING(id) WHERE p.id<>'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND p.row IS DISTINCT FROM to_jsonb(j))
 OR (SELECT row FROM prior_ledger) IS DISTINCT FROM (SELECT to_jsonb(l) FROM ai_task_bridge.b00106_replacement_refresh_consumption l)
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')<>3
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE id='00000000-0000-4000-8000-000000000003' AND payload->>'fixtureOnly'='true' AND payload->>'grantsExecution'='false') THEN RAISE EXCEPTION 'compare append mismatch'; END IF;
END $$;
EXECUTE r11_disposition(:'r11row',:'r11events',:'ledger',:'parentevents',:'archiveevents','e0e30b65d4b3e8475d9f12fc3dc6b03265e79ebc4717ab8cb60b2c645c300817','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',repeat('1',64),repeat('2',64),'00000000-0000-4000-8000-000000000003',true,:'parentrow',:'archiverow');
DO $$ BEGIN IF (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')<>3 THEN RAISE EXCEPTION 'replay mutated'; END IF; END $$;
SELECT 'R11_COMPARE_APPEND_5_CASES_PASS' AS result;
ROLLBACK;
