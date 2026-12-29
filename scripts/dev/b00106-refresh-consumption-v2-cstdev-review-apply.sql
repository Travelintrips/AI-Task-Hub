-- Only before a refresh reservation or consumption exists. Never erase history.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
DO $guard$
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'refresh V2 migration: admin PG17 required'; END IF;
 IF (current_database()='b00106_refresh_qa' AND current_setting('cst.b00106_refresh_fixture',true)='DISPOSABLE_ONLY' AND inet_server_addr() IS NULL) IS NOT TRUE
 AND (current_database()='postgres' AND (SELECT system_identifier::text FROM pg_control_system())='7637214177080662943' AND current_setting('cst.verified_supabase_project_ref',true)='xssrfshdrtdfupgqwfdw' AND current_setting('cst.b00106_refresh_v2_review',true)='EXPLICIT_CSTDEV_V2_APPLY_REVIEWED') IS NOT TRUE
 THEN RAISE EXCEPTION 'refresh V2 migration: exact DEV gate'; END IF;
END $guard$;
LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.b00106_replacement_refresh_consumption IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $pre$ BEGIN
 IF EXISTS(SELECT 1 FROM ai_task_bridge.b00106_replacement_refresh_consumption)
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR idempotency_key='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR event_id='b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819')
 OR (SELECT count(*) FROM ai_task_bridge.jobs WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c' AND status='BLOCKED')<>1
 OR (SELECT count(*) FROM ai_task_bridge.jobs WHERE id='279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND status='FAILED')<>1
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c')<>13
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='279452c5-0ba9-4ddc-8666-b4bd6aa58819')<>3
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='ai_task_bridge.b00106_replacement_refresh_consumption'::regclass AND relrowsecurity AND relforcerowsecurity)
 THEN RAISE EXCEPTION 'refresh V2: reservation/history/ledger precondition'; END IF;
END $pre$;
DO $schema$ BEGIN
 IF (SELECT count(*) FROM pg_constraint WHERE conrelid='ai_task_bridge.b00106_replacement_refresh_consumption'::regclass AND conname='b00106_replacement_refresh_consumption_check2' AND contype='c' AND convalidated AND pg_get_constraintdef(oid)=$ck$CHECK (((reviewed_at <= consumed_at) AND (consumed_at <= (reviewed_at + '00:10:00'::interval)) AND (consumed_at < deadline) AND (deadline <= (reviewed_at + '00:40:00'::interval))))$ck$)<>1
 OR ((SELECT md5(prosrc) FROM pg_proc WHERE oid='ai_task_bridge.b00106_refresh_match()'::regprocedure) IN ('f6719ae423f8e824df5f31ab6f7e3059','b6534ec892b03d35dff36b93e520b26f')) IS NOT TRUE
 OR (SELECT count(*) FROM pg_trigger WHERE tgfoid='ai_task_bridge.b00106_refresh_match()'::regprocedure AND tgenabled='O' AND tgdeferrable AND tginitdeferred AND NOT tgisinternal)<>2
 THEN RAISE EXCEPTION 'refresh V2: schema fingerprint mismatch'; END IF;
END $schema$;
ALTER TABLE ai_task_bridge.b00106_replacement_refresh_consumption ADD COLUMN proof_domain text NOT NULL DEFAULT 'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1';
ALTER TABLE ai_task_bridge.b00106_replacement_refresh_consumption DROP CONSTRAINT b00106_replacement_refresh_consumption_check2, ADD CONSTRAINT b00106_refresh_versioned_window_check CHECK(
 reviewed_at<=consumed_at AND consumed_at<deadline AND (
 (proof_domain='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1' AND consumed_at<=reviewed_at+interval '10 minutes' AND deadline<=reviewed_at+interval '40 minutes')
 OR (proof_domain='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2' AND consumed_at<=reviewed_at+interval '4 hours' AND deadline<=reviewed_at+interval '4 hours')
 ));
CREATE OR REPLACE FUNCTION ai_task_bridge.b00106_refresh_match() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r ai_task_bridge.b00106_replacement_refresh_consumption%ROWTYPE;
 e ai_task_bridge.job_events%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='job_events' THEN
  IF NEW.event_id<>'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' OR NOT (NEW.payload ? 'refreshProofSha256') THEN RETURN NULL; END IF;
  SELECT * INTO STRICT r FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE receipt_id=NEW.id;
 ELSE
  r:=NEW;
 END IF;
 SELECT * INTO STRICT e FROM ai_task_bridge.job_events WHERE id=r.receipt_id;
 IF e.job_id<>r.replacement_id OR e.event_id<>'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'
 OR e.kind<>'B00106_SUCCESSOR_RESERVED' OR e.sender<>'cst-dev-successor-producer'
 OR e.payload->>'refreshProofSha256' IS DISTINCT FROM r.proof_sha256
 OR e.payload->>'authorizationManifestSha256' IS DISTINCT FROM r.manifest_sha256
 OR e.payload->>'priorConfirmationRecordSha256' IS DISTINCT FROM r.prior_confirmation_sha256
 OR e.payload->>'candidateSha' IS DISTINCT FROM r.candidate_sha
 OR e.payload->>'refreshProofDomain' IS DISTINCT FROM r.proof_domain
 OR e.payload->>'mergeSha' IS DISTINCT FROM r.merge_sha
 OR e.payload->>'refreshDeployedSha' IS NULL
 OR length(e.payload->>'refreshDeployedSha')<>40
 OR translate(e.payload->>'refreshDeployedSha','0123456789abcdef','')<>''
 OR e.payload->>'refreshConsentBaseSha' IS NULL
 OR length(e.payload->>'refreshConsentBaseSha')<>40
 OR translate(e.payload->>'refreshConsentBaseSha','0123456789abcdef','')<>''
 OR e.payload->>'refreshApprovalHead' IS DISTINCT FROM r.approval_head
 OR e.payload->>'refreshApprovalPr' IS DISTINCT FROM r.approval_pr::text
 OR e.payload->>'refreshReviewId' IS DISTINCT FROM r.review_id::text
 OR e.payload->>'refreshOwnerId' IS DISTINCT FROM r.owner_id::text
 OR (e.payload->>'refreshReviewedAt')::timestamptz IS DISTINCT FROM r.reviewed_at
 OR (e.payload->>'refreshDeadline')::timestamptz IS DISTINCT FROM r.deadline
 OR e.payload->>'authorizationScope' IS DISTINCT FROM r.authorization_scope
 OR e.payload->>'maxReservations' IS DISTINCT FROM r.max_reservations::text
 OR e.payload->>'maxInitialClaims' IS DISTINCT FROM r.max_initial_claims::text
 OR e.payload->>'maxFailures' IS DISTINCT FROM r.max_failures::text
 OR e.payload->>'maxRecoveryClaims' IS DISTINCT FROM r.max_recovery_claims::text
 OR e.payload->>'maxSolutions' IS DISTINCT FROM r.max_solutions::text
 OR e.payload->>'maxResults' IS DISTINCT FROM r.max_results::text
 OR e.payload->>'maxFinalAcks' IS DISTINCT FROM r.max_final_acks::text
 OR e.payload->>'maxAcceptances' IS DISTINCT FROM r.max_acceptances::text
 OR e.payload->>'globalWorkers' IS DISTINCT FROM 'false'
 OR e.payload->>'productionChanges' IS DISTINCT FROM 'false'
 OR e.payload->>'grantsClaim' IS DISTINCT FROM 'false' OR e.payload->>'grantsExecution' IS DISTINCT FROM 'false' OR e.payload->>'grantsAck' IS DISTINCT FROM 'false'
 OR e.received_at<r.reviewed_at OR e.received_at>=r.deadline
 OR abs(extract(epoch FROM(e.received_at-r.consumed_at)))>5
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id=r.replacement_id AND status='BLOCKED' AND owner IS NULL AND lease_token IS NULL AND lease_until IS NULL AND callback_id IS NULL AND result_verified_at IS NULL)
 THEN RAISE EXCEPTION 'B00106 refresh: reservation binding mismatch'; END IF;
 RETURN NULL;
END $$;
COMMIT;
