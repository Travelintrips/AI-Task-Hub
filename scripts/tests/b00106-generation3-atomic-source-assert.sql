-- Execution of the actual exported V3_ATOMIC_RESERVATION_SQL only in the
-- disposable PG17 fixture; no production data or actual consent.
UPDATE ai_task_bridge.jobs SET status='FAILED',lease_until=clock_timestamp()-interval '1 minute' WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload) VALUES('00000000-0000-4000-8000-000000000003','6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','fixture-disposition','B00106_R11_ADMIN_NO_EFFECT_DISPOSITION','cst-dev-successor-reconciler','{"grantsClaim":false,"grantsExecution":false,"grantsResult":false,"grantsAck":false}');
INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) VALUES('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','fixture-old-claim','JOB_CLAIMED','gpt02-dev','{}');
SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS disposition FROM ai_task_bridge.job_events WHERE id='00000000-0000-4000-8000-000000000003' \gset
SELECT clock_timestamp()-interval '3 hours' AS reviewed,clock_timestamp()+interval '30 minutes' AS deadline \gset
SELECT (e.payload||jsonb_build_object('refreshProofDomain','CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3',
 'refreshProofSha256',repeat('1',64),'authorizationManifestSha256',repeat('2',64),'refreshApprovalHead',repeat('3',40),'refreshApprovalPr',1000,'refreshReviewId',1235,
 'refreshReviewedAt',to_jsonb(:'reviewed'::timestamptz),'refreshDeadline',to_jsonb(:'deadline'::timestamptz),'priorDispositionEventId','00000000-0000-4000-8000-000000000003','priorDispositionSha256',:'disposition','priorReservationReceiptId',l.receipt_id::text,'priorRefreshProofSha256',l.proof_sha256,'priorR11LedgerSha256',encode(sha256(convert_to((to_jsonb(l)-'prior_disposition_event_id'-'prior_disposition_sha256')::text,'UTF8')),'hex')))::text AS payload,
 l.prior_confirmation_sha256 AS confirmation,l.candidate_sha AS candidate,l.merge_sha AS merge,l.owner_id AS owner,l.authorization_scope AS scope
 FROM ai_task_bridge.job_events e JOIN ai_task_bridge.b00106_replacement_refresh_consumption l ON l.receipt_id=e.id WHERE l.approval_pr=549 \gset
CREATE TEMP TABLE old_history AS SELECT to_jsonb(l) AS ledger FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE approval_pr=549;
-- Deliberately wrong disposition digest: exported SQL must not insert anything.
BEGIN;
EXECUTE g3_atomic('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',:'payload',repeat('1',64),repeat('2',64),:'confirmation',:'candidate',:'merge',repeat('3',40),1000,1235,:'owner',:'reviewed',:'deadline',:'scope',1,1,1,1,1,1,1,1,false,false,'CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3','00000000-0000-4000-8000-000000000003',repeat('0',64));
DO $$ BEGIN IF EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92') THEN RAISE EXCEPTION 'invalid disposition admitted'; END IF; END $$;
ROLLBACK;
-- Valid pair is written by the same statement and checked by deferred trigger.
BEGIN;
EXECUTE g3_atomic('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',:'payload',repeat('1',64),repeat('2',64),:'confirmation',:'candidate',:'merge',repeat('3',40),1000,1235,:'owner',:'reviewed',:'deadline',:'scope',1,1,1,1,1,1,1,1,false,false,'CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3','00000000-0000-4000-8000-000000000003',:'disposition');
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ BEGIN
 IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>2
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92' AND status='BLOCKED' AND owner IS NULL AND lease_token IS NULL)
 OR (SELECT ledger FROM old_history) IS DISTINCT FROM (SELECT to_jsonb(l) FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE approval_pr=549) THEN RAISE EXCEPTION 'atomic pair/history mismatch'; END IF;
END $$;
EXECUTE g3_atomic('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',:'payload',repeat('1',64),repeat('2',64),:'confirmation',:'candidate',:'merge',repeat('3',40),1000,1235,:'owner',:'reviewed',:'deadline',:'scope',1,1,1,1,1,1,1,1,false,false,'CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3','00000000-0000-4000-8000-000000000003',:'disposition');
DO $$ BEGIN IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>2 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92')<>1 THEN RAISE EXCEPTION 'replay mutated'; END IF; END $$;
SELECT 'G3_EXPORTED_ATOMIC_SQL_PASS' AS result;
ROLLBACK;
