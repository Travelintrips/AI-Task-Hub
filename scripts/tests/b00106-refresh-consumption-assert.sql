\set ON_ERROR_STOP on
SET cst.b00106_refresh_fixture='DISPOSABLE_ONLY';
-- Test rollback contract before any reservation (run rollback and apply between fixture stages).
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='ai_task_bridge.b00106_replacement_refresh_consumption'::regclass AND relrowsecurity AND relforcerowsecurity)
 OR NOT has_table_privilege('ai_task_b00106_owner_approval_reader_dev','ai_task_bridge.b00106_replacement_refresh_consumption','SELECT')
 OR has_table_privilege('ai_task_b00106_owner_approval_reader_dev','ai_task_bridge.b00106_replacement_refresh_consumption','INSERT,UPDATE,DELETE,TRUNCATE')
 OR NOT has_table_privilege('ai_task_b00106_observer_dev','ai_task_bridge.b00106_replacement_refresh_consumption','SELECT')
 OR has_table_privilege('ai_task_b00106_observer_dev','ai_task_bridge.b00106_replacement_refresh_consumption','INSERT,UPDATE,DELETE,TRUNCATE')
 OR has_table_privilege('anon','ai_task_bridge.b00106_replacement_refresh_consumption','SELECT,INSERT')
 OR has_table_privilege('authenticated','ai_task_bridge.b00106_replacement_refresh_consumption','SELECT,INSERT')
 OR has_table_privilege('service_role','ai_task_bridge.b00106_replacement_refresh_consumption','SELECT,INSERT')
 THEN RAISE EXCEPTION 'ACL fixture failed'; END IF;
END $$;
BEGIN;
INSERT INTO ai_task_bridge.jobs(id,status) VALUES('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','BLOCKED');
INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload) VALUES('00000000-0000-4000-8000-000000000001','6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819','B00106_SUCCESSOR_RESERVED','cst-dev-successor-producer',jsonb_build_object('refreshProofDomain','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1','refreshProofSha256',repeat('a',64),'authorizationManifestSha256',repeat('b',64),'priorConfirmationRecordSha256','ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db','candidateSha',repeat('c',40),'mergeSha',repeat('d',40),'refreshDeployedSha',repeat('f',40),'refreshConsentBaseSha',repeat('0',40),'refreshApprovalHead',repeat('e',40),'refreshApprovalPr',999,'refreshReviewId',1234,'refreshOwnerId',343134351,'refreshReviewedAt',to_jsonb(transaction_timestamp()-interval '1 second'),'refreshDeadline',to_jsonb(transaction_timestamp()+interval '20 minutes'),'authorizationScope','ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE','maxReservations',1,'maxInitialClaims',1,'maxFailures',1,'maxRecoveryClaims',1,'maxSolutions',1,'maxResults',1,'maxFinalAcks',1,'maxAcceptances',1,'globalWorkers',false,'productionChanges',false,'grantsClaim',false,'grantsExecution',false,'grantsAck',false));
DO $$ BEGIN
 BEGIN SET CONSTRAINTS ALL IMMEDIATE; RAISE EXCEPTION 'unpaired event accepted'; EXCEPTION WHEN no_data_found THEN NULL; END;
END $$;
INSERT INTO ai_task_bridge.b00106_replacement_refresh_consumption(replacement_id,receipt_id,proof_sha256,manifest_sha256,prior_confirmation_sha256,candidate_sha,merge_sha,approval_head,approval_pr,review_id,owner_id,reviewed_at,deadline,authorization_scope,max_reservations,max_initial_claims,max_failures,max_recovery_claims,max_solutions,max_results,max_final_acks,max_acceptances,global_workers,production_changes)
VALUES('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','00000000-0000-4000-8000-000000000001',repeat('a',64),repeat('b',64),'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',repeat('c',40),repeat('d',40),repeat('e',40),999,1234,343134351,transaction_timestamp()-interval '1 second',transaction_timestamp()+interval '20 minutes','ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',1,1,1,1,1,1,1,1,false,false);
COMMIT;
DO $$ BEGIN
 BEGIN INSERT INTO ai_task_bridge.b00106_replacement_refresh_consumption SELECT * FROM ai_task_bridge.b00106_replacement_refresh_consumption; RAISE EXCEPTION 'duplicate accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN UPDATE ai_task_bridge.b00106_replacement_refresh_consumption SET approval_pr=1000; RAISE EXCEPTION 'edit accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'B00106 refresh: immutable consumption' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_confirmations)<>1 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c')<>13 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='279452c5-0ba9-4ddc-8666-b4bd6aa58819')<>3 OR (SELECT authorization_scope FROM ai_task_bridge.b00106_replacement_refresh_consumption LIMIT 1)<>'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE' THEN RAISE EXCEPTION 'history or lifecycle scope changed'; END IF;
END $$;
SET ROLE ai_task_b00106_owner_approval_reader_dev;
DO $$ BEGIN IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>1 THEN RAISE EXCEPTION 'reader missing'; END IF; END $$;
RESET ROLE;
SET ROLE ai_task_b00106_observer_dev;
DO $$ BEGIN IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>1 THEN RAISE EXCEPTION 'observer missing'; END IF; END $$;
RESET ROLE;
SELECT 'B00106_REFRESH_ATOMIC_LEDGER_FIXTURE_PASS' AS result;
