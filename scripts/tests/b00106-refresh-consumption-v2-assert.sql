-- New V2-specific fixture; isolated socket-only PG17.
CREATE FUNCTION pg_temp.v2_pair(event_domain text, ledger_domain text, review_time timestamptz, deadline_time timestamptz, want_ledger boolean DEFAULT true) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO ai_task_bridge.jobs(id,status) VALUES('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','BLOCKED');
 INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload) VALUES('00000000-0000-4000-8000-000000000001','6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819','B00106_SUCCESSOR_RESERVED','cst-dev-successor-producer',jsonb_build_object('refreshProofDomain',event_domain,'refreshProofSha256',repeat('a',64),'authorizationManifestSha256',repeat('b',64),'priorConfirmationRecordSha256','ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db','candidateSha',repeat('c',40),'mergeSha',repeat('d',40),'refreshDeployedSha',repeat('f',40),'refreshConsentBaseSha',repeat('0',40),'refreshApprovalHead',repeat('e',40),'refreshApprovalPr',999,'refreshReviewId',1234,'refreshOwnerId',343134351,'refreshReviewedAt',to_jsonb(review_time),'refreshDeadline',to_jsonb(deadline_time),'authorizationScope','ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE','maxReservations',1,'maxInitialClaims',1,'maxFailures',1,'maxRecoveryClaims',1,'maxSolutions',1,'maxResults',1,'maxFinalAcks',1,'maxAcceptances',1,'globalWorkers',false,'productionChanges',false,'grantsClaim',false,'grantsExecution',false,'grantsAck',false));
 IF want_ledger THEN
 INSERT INTO ai_task_bridge.b00106_replacement_refresh_consumption(proof_domain,replacement_id,receipt_id,proof_sha256,manifest_sha256,prior_confirmation_sha256,candidate_sha,merge_sha,approval_head,approval_pr,review_id,owner_id,reviewed_at,deadline,authorization_scope,max_reservations,max_initial_claims,max_failures,max_recovery_claims,max_solutions,max_results,max_final_acks,max_acceptances,global_workers,production_changes)
VALUES(ledger_domain,'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','00000000-0000-4000-8000-000000000001',repeat('a',64),repeat('b',64),'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',repeat('c',40),repeat('d',40),repeat('e',40),999,1234,343134351,review_time,deadline_time,'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',1,1,1,1,1,1,1,1,false,false);
 END IF;
 SET CONSTRAINTS ALL IMMEDIATE;
END $$;
DO $cases$
DECLARE x record; expected text; found text;
BEGIN
 FOR x IN SELECT * FROM (VALUES
 ('V2 3h admitted','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',interval '3 hours',interval '30 minutes',true,'OK'),
 ('V1 3h rejected','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1',interval '3 hours',interval '30 minutes',true,'23514'),
 ('V1 default window retained','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1',interval '1 minute',interval '20 minutes',true,'OK'),
 ('V2 over four hours rejected','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',interval '3 hours',interval '61 minutes',true,'23514'),
 ('V2 expiry rejected','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',interval '3 hours',interval '-1 second',true,'23514'),
 ('V2 event V1 ledger mismatch','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1',interval '1 minute',interval '20 minutes',true,'P0001'),
 ('V1 event V2 ledger mismatch','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',interval '1 minute',interval '20 minutes',true,'P0001'),
 ('unknown domain rejected','unknown','unknown',interval '1 minute',interval '20 minutes',true,'23514'),
 ('unpaired V2 event rejected','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',interval '1 minute',interval '20 minutes',false,'P0002')
 ) AS t(label,event_domain,ledger_domain,age,remaining,paired,expected) LOOP
  found:=NULL;
  BEGIN
   PERFORM pg_temp.v2_pair(x.event_domain,x.ledger_domain,transaction_timestamp()-x.age,transaction_timestamp()+x.remaining,x.paired);
   RAISE EXCEPTION USING ERRCODE='PZ001', MESSAGE='rollback successful fixture case';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN found:='OK'; WHEN OTHERS THEN found:=SQLSTATE; END;
  IF found IS DISTINCT FROM x.expected THEN RAISE EXCEPTION '% expected %, got %',x.label,x.expected,found; END IF;
  RAISE NOTICE 'PASS %',x.label;
 END LOOP;
END $cases$;
SELECT pg_temp.v2_pair('CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',transaction_timestamp()-interval '3 hours',transaction_timestamp()+interval '30 minutes');
DO $$ BEGIN
 IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE proof_domain='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2')<>1 THEN RAISE EXCEPTION 'V2 consumption absent'; END IF;
 BEGIN INSERT INTO ai_task_bridge.b00106_replacement_refresh_consumption SELECT * FROM ai_task_bridge.b00106_replacement_refresh_consumption; RAISE EXCEPTION 'duplicate accepted'; EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'PASS V2 duplicate rejected'; END;
END $$;
