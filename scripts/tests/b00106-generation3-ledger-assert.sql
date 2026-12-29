-- Existing V2 setup and old consumed pair are installed once before this test.
DO $$ BEGIN
 IF (SELECT to_jsonb(l)-'prior_disposition_event_id'-'prior_disposition_sha256' FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') IS DISTINCT FROM (SELECT old_ledger FROM generation3_before) THEN RAISE EXCEPTION 'legacy ledger changed'; END IF;
END $$;
UPDATE ai_task_bridge.jobs SET status='FAILED',lease_until=clock_timestamp()-interval '1 minute' WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload) VALUES('00000000-0000-4000-8000-000000000003','6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','fixture-disposition','B00106_R11_ADMIN_NO_EFFECT_DISPOSITION','cst-dev-successor-reconciler','{"grantsClaim":false,"grantsExecution":false,"grantsResult":false,"grantsAck":false}');
CREATE FUNCTION pg_temp.g3_pair(mode text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE old ai_task_bridge.b00106_replacement_refresh_consumption%ROWTYPE; p jsonb; d text; t timestamptz; expires timestamptz;
BEGIN
 SELECT * INTO STRICT old FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
 SELECT payload INTO STRICT p FROM ai_task_bridge.job_events WHERE id=old.receipt_id;
 SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') INTO STRICT d FROM ai_task_bridge.job_events WHERE id='00000000-0000-4000-8000-000000000003';
 t:=clock_timestamp()-interval '3 hours'; expires:=t+CASE WHEN mode='oversize' THEN interval '4 hours 1 minute' ELSE interval '4 hours' END;
 INSERT INTO ai_task_bridge.jobs(id,status) VALUES('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','BLOCKED');
 p:=p||jsonb_build_object('refreshProofDomain','CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3','refreshProofSha256',repeat('1',64),
 'authorizationManifestSha256',repeat('2',64),'refreshApprovalHead',repeat('3',40),'refreshApprovalPr',CASE WHEN mode='reuse-pr' THEN old.approval_pr ELSE 1000 END,
 'refreshReviewId',1235,'refreshReviewedAt',to_jsonb(t),'refreshDeadline',to_jsonb(expires),'priorDispositionEventId','00000000-0000-4000-8000-000000000003','priorDispositionSha256',CASE WHEN mode='bad-disposition' THEN repeat('4',64) ELSE d END);
 IF mode='missing-proof' THEN p:=p-'refreshProofSha256'; END IF;
 INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload) VALUES('00000000-0000-4000-8000-000000000002','dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',CASE WHEN mode='wrong-event' THEN 'fixture-wrong-reservation' ELSE 'b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' END,'B00106_SUCCESSOR_RESERVED','cst-dev-successor-producer',p);
 IF mode NOT IN ('missing-ledger','missing-proof') THEN
 INSERT INTO ai_task_bridge.b00106_replacement_refresh_consumption(proof_domain,replacement_id,receipt_id,proof_sha256,manifest_sha256,prior_confirmation_sha256,candidate_sha,merge_sha,approval_head,approval_pr,review_id,owner_id,reviewed_at,deadline,authorization_scope,prior_disposition_event_id,prior_disposition_sha256)
 VALUES('CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3','dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','00000000-0000-4000-8000-000000000002',repeat('1',64),repeat('2',64),old.prior_confirmation_sha256,old.candidate_sha,old.merge_sha,repeat('3',40),CASE WHEN mode='reuse-pr' THEN old.approval_pr ELSE 1000 END,1235,old.owner_id,t,expires,old.authorization_scope,'00000000-0000-4000-8000-000000000003',CASE WHEN mode='bad-disposition' THEN repeat('4',64) ELSE d END);
 END IF;
 SET CONSTRAINTS ALL IMMEDIATE;
END $$;
DO $tests$ DECLARE m text; rejected boolean; BEGIN
 FOREACH m IN ARRAY ARRAY['oversize','reuse-pr','bad-disposition','missing-ledger','missing-proof','wrong-event'] LOOP
 rejected:=false; BEGIN PERFORM pg_temp.g3_pair(m); EXCEPTION WHEN OTHERS THEN IF (m='oversize' AND SQLSTATE='23514') OR (m='missing-ledger' AND SQLSTATE='P0002') OR (m IN ('reuse-pr','bad-disposition') AND SQLERRM='B00106 generation3: prior disposition binding mismatch') OR (m='missing-proof' AND SQLERRM='generation3: missing proof') OR (m='wrong-event' AND SQLERRM='generation3: wrong event identity') THEN rejected:=true; ELSE RAISE; END IF; END;
 IF NOT rejected THEN RAISE EXCEPTION 'unexpected admission %',m; END IF;
 IF EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92') THEN RAISE EXCEPTION 'rollback failed %',m; END IF;
 RAISE NOTICE 'PASS G3 denied and rolled back: %',m;
 END LOOP;
END $tests$;
SELECT pg_temp.g3_pair('valid');
DO $$ BEGIN
 IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>2
 OR (SELECT to_jsonb(l)-'prior_disposition_event_id'-'prior_disposition_sha256' FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') IS DISTINCT FROM (SELECT old_ledger FROM generation3_before) THEN RAISE EXCEPTION 'ledger history or count'; END IF;
 BEGIN UPDATE ai_task_bridge.b00106_replacement_refresh_consumption SET approval_pr=1001; RAISE EXCEPTION 'mutation accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='mutation accepted' THEN RAISE; END IF; END;
 RAISE NOTICE 'PASS old ledger retained, immutable; fresh G3 four-hour pair committed';
END $$;
SET ROLE ai_task_b00106_observer_dev;
DO $$ BEGIN
 IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>2 THEN RAISE EXCEPTION 'observer scope'; END IF;
 IF has_table_privilege(current_user,'ai_task_bridge.b00106_replacement_refresh_consumption','INSERT,UPDATE,DELETE,TRUNCATE') THEN RAISE EXCEPTION 'observer write grant'; END IF;
END $$;
RESET ROLE;
SET ROLE ai_task_b00106_owner_approval_reader_dev;
DO $$ BEGIN
 IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>2 THEN RAISE EXCEPTION 'approval reader scope'; END IF;
 IF has_table_privilege(current_user,'ai_task_bridge.b00106_replacement_refresh_consumption','INSERT,UPDATE,DELETE,TRUNCATE') THEN RAISE EXCEPTION 'approval write grant'; END IF;
END $$;
RESET ROLE;
SELECT 'PASS G3 ledger RLS readers only' AS result;
