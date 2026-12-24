-- QA only. The caller creates an empty, network-disabled PostgreSQL 17 cluster
-- with the registry migration and G3 ledger schema from the pinned source.
-- No operational consent, original payload, lease token, or historical result.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database()<>'b00106_refresh_qa' OR current_user<>'postgres'
 OR session_user<>'postgres' OR inet_server_addr() IS NOT NULL
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR current_setting('cst.b00106_refresh_fixture',true) IS DISTINCT FROM 'DISPOSABLE_ONLY'
 OR (SELECT system_identifier::text FROM pg_control_system())='7637214177080662943'
 THEN RAISE EXCEPTION 'QA only'; END IF;
 IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>1
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92')
 THEN RAISE EXCEPTION 'expected a fresh synthetic G3 fixture'; END IF;
END $$;
SHOW server_version;
-- Seed a simulated historical snapshot, NOT a call to any reservation or
-- continuation writer. Its known identity is copied from #598; payload and
-- approval/lease fields are synthetic. The deferred ledger trigger runs.
BEGIN;
UPDATE ai_task_bridge.jobs SET status='FAILED',lease_until=clock_timestamp()-interval '1 minute'
 WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload) VALUES
 ('00000000-0000-4000-8000-000000000003','6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','qa-disposition',
 'B00106_R11_ADMIN_NO_EFFECT_DISPOSITION','cst-dev-successor-reconciler','{"grantsClaim":false,"grantsExecution":false,"grantsResult":false,"grantsAck":false}');
INSERT INTO ai_task_bridge.jobs(id,status,source,external_id,idempotency_key,title)
 VALUES('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','BLOCKED','OPENCLAW',
 'b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',
 'b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','QA identity copy');
SELECT clock_timestamp()-interval '3 hours' AS reviewed,clock_timestamp()+interval '30 minutes' AS deadline \gset
SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS disposition
 FROM ai_task_bridge.job_events WHERE id='00000000-0000-4000-8000-000000000003' \gset
INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload)
 SELECT '1b0c7f86-eb73-483d-8542-992b9f0f8ea8','dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',
 'b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','B00106_SUCCESSOR_RESERVED','cst-dev-successor-producer',
 e.payload||jsonb_build_object('refreshProofDomain','CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3',
 'refreshProofSha256',repeat('1',64),'authorizationManifestSha256',repeat('2',64),'refreshApprovalHead',repeat('3',40),
 'refreshApprovalPr',1000,'refreshReviewId',1235,'refreshReviewedAt',to_jsonb(:'reviewed'::timestamptz),
 'refreshDeadline',to_jsonb(:'deadline'::timestamptz),'priorDispositionEventId','00000000-0000-4000-8000-000000000003',
 'priorDispositionSha256',:'disposition','fixtureOnly',true)
 FROM ai_task_bridge.job_events e JOIN ai_task_bridge.b00106_replacement_refresh_consumption l ON l.receipt_id=e.id WHERE l.approval_pr=549;
INSERT INTO ai_task_bridge.b00106_replacement_refresh_consumption
 (proof_domain,replacement_id,receipt_id,proof_sha256,manifest_sha256,prior_confirmation_sha256,candidate_sha,merge_sha,
 approval_head,approval_pr,review_id,owner_id,reviewed_at,deadline,authorization_scope,
 max_reservations,max_initial_claims,max_failures,max_recovery_claims,max_solutions,max_results,max_final_acks,max_acceptances,global_workers,production_changes,
 prior_disposition_event_id,prior_disposition_sha256)
 SELECT 'CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3','dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','1b0c7f86-eb73-483d-8542-992b9f0f8ea8',
 repeat('1',64),repeat('2',64),prior_confirmation_sha256,candidate_sha,merge_sha,repeat('3',40),1000,1235,owner_id,:'reviewed',:'deadline',authorization_scope,
 1,1,1,1,1,1,1,1,false,false,'00000000-0000-4000-8000-000000000003',:'disposition'
 FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE approval_pr=549;
SET CONSTRAINTS ALL IMMEDIATE;
COMMIT;
-- Synthetic old claim, not an actual claim or a replay. Retain expired fence.
UPDATE ai_task_bridge.jobs SET status='RUNNING',owner='gpt02-dev',lease_token='00000000-0000-4000-8000-000000000004',
 lease_until=clock_timestamp()-interval '2 minutes' WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92';
INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) VALUES
 ('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','qa-existing-claim','JOB_CLAIMED','gpt02-dev','{"fixtureOnly":true}');
-- Independent fixture checkpoint: actual application row/ledger/event digest
-- computed locally, NOT the historical canonical reservation payload digest.
CREATE TEMP VIEW qa_snapshot AS
 SELECT j.id,l.receipt_id,j.status,j.owner,j.lease_token,j.lease_until,j.callback_id,j.callback_received_at,j.result_summary,j.result_verified_at,
 l.global_workers,l.production_changes,l.proof_domain,
 (SELECT count(*) FROM ai_task_bridge.job_events x WHERE x.job_id=j.id) AS event_count,
 (SELECT count(*) FROM ai_task_bridge.sessions s WHERE s.job_id=j.id) AS session_count,
 encode(sha256(convert_to(jsonb_build_array(to_jsonb(j),to_jsonb(l),to_jsonb(e))::text,'UTF8')),'hex') AS row_digest
 FROM ai_task_bridge.jobs j JOIN ai_task_bridge.b00106_replacement_refresh_consumption l ON l.replacement_id=j.id
 JOIN ai_task_bridge.job_events e ON e.id=l.receipt_id AND e.job_id=j.id
 WHERE j.id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92' AND l.receipt_id='1b0c7f86-eb73-483d-8542-992b9f0f8ea8'
 AND e.event_id='b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND e.kind='B00106_SUCCESSOR_RESERVED'
 AND e.sender='cst-dev-successor-producer' AND e.payload->>'refreshProofSha256'=l.proof_sha256
 AND e.payload->>'authorizationManifestSha256'=l.manifest_sha256;
CREATE TEMP TABLE qa_baseline AS SELECT * FROM qa_snapshot;
CREATE TEMP TABLE qa_ledger_before AS SELECT to_jsonb(l) AS x FROM ai_task_bridge.b00106_replacement_refresh_consumption l;
CREATE TEMP TABLE qa_history_before AS SELECT to_jsonb(e) AS x FROM ai_task_bridge.job_events e;
CREATE TEMP TABLE qa_jobs_before AS SELECT to_jsonb(j) AS x FROM ai_task_bridge.jobs j;
-- Decision is an advisory, not a lease or executable recovery. Existing
-- #601 prohibition remains absolute for the spent successor.
CREATE FUNCTION pg_temp.qa_reconcile(writer text,effects text,delivery text,expected_digest text,observed_at timestamptz)
 RETURNS text LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
 LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,
 ai_task_bridge.b00106_replacement_refresh_consumption IN SHARE ROW EXCLUSIVE MODE;
 PERFORM 1 FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92' FOR UPDATE;
 SELECT * INTO r FROM pg_temp.qa_snapshot;
 IF NOT FOUND OR r.row_digest IS DISTINCT FROM expected_digest OR r.status<>'RUNNING' OR r.owner IS DISTINCT FROM 'gpt02-dev'
 OR r.lease_token IS NULL OR r.lease_until IS NULL OR r.lease_until>=clock_timestamp()
 OR r.callback_id IS NOT NULL OR r.callback_received_at IS NOT NULL OR r.result_summary IS NOT NULL OR r.result_verified_at IS NOT NULL
 OR r.event_count<>2 OR r.session_count<>0 OR r.global_workers OR r.production_changes
 OR r.proof_domain<>'CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3'
 OR observed_at IS NULL OR observed_at>clock_timestamp() OR observed_at<clock_timestamp()-interval '15 seconds'
 OR writer IS DISTINCT FROM 'ROLLED_BACK' OR effects IS DISTINCT FROM 'NONE' OR delivery IS DISTINCT FROM 'FENCED'
 THEN RETURN 'HOLD'; END IF;
 RETURN 'READY_FOR_OWNER_SIMULATION';
END $$;
DO $$
DECLARE d text;
BEGIN
 SELECT row_digest INTO STRICT d FROM qa_baseline;
 IF (SELECT count(*) FROM qa_snapshot)<>1 OR (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE replacement_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92')<>1
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='ai_task_bridge.b00106_replacement_refresh_consumption'::regclass AND relrowsecurity AND relforcerowsecurity)
 OR (SELECT count(*) FROM pg_trigger WHERE tgfoid='ai_task_bridge.b00106_refresh_match()'::regprocedure AND NOT tgisinternal AND tgenabled='O' AND tgdeferrable AND tginitdeferred)<>3
 THEN RAISE EXCEPTION 'schema/identity/RLS mismatch'; END IF;
 RAISE NOTICE 'PASS 1 actual registry and G3 ledger constraints bind copied successor and receipt';
 IF pg_temp.qa_reconcile(NULL,NULL,NULL,d,clock_timestamp())<>'HOLD' THEN RAISE EXCEPTION 'uncertainty admitted'; END IF;
 RAISE NOTICE 'PASS 2 unresolved historical data remains HOLD';
 IF pg_temp.qa_reconcile('ROLLED_BACK','NONE','FENCED',d,clock_timestamp())<>'READY_FOR_OWNER_SIMULATION'
 OR pg_temp.qa_reconcile('ROLLED_BACK','NONE','FENCED',d,clock_timestamp())<>'READY_FOR_OWNER_SIMULATION'
 THEN RAISE EXCEPTION 'simulated advisory mismatch'; END IF;
 RAISE NOTICE 'PASS 3 fully synthetic evidence yields repeatable advisory only';
 IF pg_temp.qa_reconcile('ROLLED_BACK','NONE','FENCED',repeat('0',64),clock_timestamp())<>'HOLD'
 OR pg_temp.qa_reconcile('ROLLED_BACK','NONE','FENCED',d,clock_timestamp()-interval '16 seconds')<>'HOLD'
 THEN RAISE EXCEPTION 'wrong or stale binding admitted'; END IF;
 RAISE NOTICE 'PASS 4 row digest and freshness fail closed';
END $$;
-- A real application history change must invalidate the snapshot even if an
-- external simulation claims all proof is complete. Roll back fixture edit.
BEGIN;
INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
 VALUES('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','qa-drift','QA_ONLY','fixture','{}');
DO $$ BEGIN
 IF pg_temp.qa_reconcile('ROLLED_BACK','NONE','FENCED',(SELECT row_digest FROM qa_baseline),clock_timestamp())<>'HOLD'
 THEN RAISE EXCEPTION 'history drift admitted'; END IF;
 RAISE NOTICE 'PASS 5 application history drift blocks advisory';
END $$;
ROLLBACK;
DO $$ BEGIN
 IF EXISTS((SELECT to_jsonb(l) FROM ai_task_bridge.b00106_replacement_refresh_consumption l EXCEPT SELECT x FROM qa_ledger_before)
 UNION ALL (SELECT x FROM qa_ledger_before EXCEPT SELECT to_jsonb(l) FROM ai_task_bridge.b00106_replacement_refresh_consumption l))
 OR EXISTS((SELECT to_jsonb(e) FROM ai_task_bridge.job_events e EXCEPT SELECT x FROM qa_history_before)
 UNION ALL (SELECT x FROM qa_history_before EXCEPT SELECT to_jsonb(e) FROM ai_task_bridge.job_events e))
 OR EXISTS((SELECT to_jsonb(j) FROM ai_task_bridge.jobs j EXCEPT SELECT x FROM qa_jobs_before)
 UNION ALL (SELECT x FROM qa_jobs_before EXCEPT SELECT to_jsonb(j) FROM ai_task_bridge.jobs j))
 THEN RAISE EXCEPTION 'application state changed'; END IF;
 RAISE NOTICE 'PASS 6 reservation, job, event history and ledger unchanged';
END $$;
SELECT 'B00106_APP_SCHEMA_QA_PASS_HOLD_NO_GRANTS' AS result;
