-- DRAFT: fixture-only schema candidate. No live migration authority or admission.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_database()<>'b00106_refresh_qa'
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR current_setting('cst.b00106_refresh_fixture',true) IS DISTINCT FROM 'DISPOSABLE_ONLY'
 OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'generation3: fixture only'; END IF;
END $guard$;
LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.b00106_replacement_refresh_consumption IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $pre$ BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='ai_task_bridge.b00106_refresh_match()'::regprocedure) IS DISTINCT FROM '84e7aaf2e3115020321b04ac27f4fc14'
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='ai_task_bridge.b00106_replacement_refresh_consumption'::regclass AND relrowsecurity AND relforcerowsecurity)
 OR (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND proof_domain='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2')<>1
 OR (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>1
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE event_id='b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')
 THEN RAISE EXCEPTION 'generation3: schema or history mismatch'; END IF;
END $pre$;
-- Pin and preserve the old check rather than searching for an arbitrary constraint.
ALTER TABLE ai_task_bridge.b00106_replacement_refresh_consumption
 DROP CONSTRAINT b00106_replacement_refresh_consumption_replacement_id_check,
 ADD COLUMN prior_disposition_event_id uuid REFERENCES ai_task_bridge.job_events(id),
 ADD COLUMN prior_disposition_sha256 text,
 ADD CONSTRAINT b00106_generation_domain_binding CHECK(
  (replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid AND proof_domain IN ('CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2') AND prior_disposition_event_id IS NULL AND prior_disposition_sha256 IS NULL)
  OR (replacement_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid AND proof_domain='CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3' AND prior_disposition_event_id IS NOT NULL AND prior_disposition_sha256 IS NOT NULL AND prior_disposition_sha256~'^[a-f0-9]{64}$' AND approval_pr<>549)
 );
ALTER TABLE ai_task_bridge.b00106_replacement_refresh_consumption DROP CONSTRAINT b00106_refresh_versioned_window_check,
 ADD CONSTRAINT b00106_generation_versioned_window CHECK(reviewed_at<=consumed_at AND consumed_at<deadline AND (
 (proof_domain='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1' AND consumed_at<=reviewed_at+interval '10 minutes' AND deadline<=reviewed_at+interval '40 minutes')
 OR (proof_domain IN ('CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3') AND consumed_at<=reviewed_at+interval '4 hours' AND deadline<=reviewed_at+interval '4 hours')
 ));
ALTER POLICY b00106_refresh_approval_read ON ai_task_bridge.b00106_replacement_refresh_consumption USING(replacement_id IN ('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid,'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid));
ALTER POLICY b00106_refresh_observer_read ON ai_task_bridge.b00106_replacement_refresh_consumption USING(replacement_id IN ('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid,'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid));
CREATE OR REPLACE FUNCTION ai_task_bridge.b00106_refresh_match() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r ai_task_bridge.b00106_replacement_refresh_consumption%ROWTYPE;
 e ai_task_bridge.job_events%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='job_events' THEN
  IF NEW.event_id='b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR (NEW.job_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid AND NEW.kind='B00106_SUCCESSOR_RESERVED') THEN
   IF NEW.event_id IS DISTINCT FROM 'b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR NEW.job_id IS DISTINCT FROM 'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid THEN RAISE EXCEPTION 'generation3: wrong event identity'; END IF;
   IF (NEW.payload ? 'refreshProofSha256') IS NOT TRUE THEN RAISE EXCEPTION 'generation3: missing proof'; END IF;
  ELSIF NEW.event_id<>'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' OR NOT (NEW.payload ? 'refreshProofSha256') THEN RETURN NULL; END IF;
  SELECT * INTO STRICT r FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE receipt_id=NEW.id;
 ELSE
  r:=NEW;
 END IF;
 SELECT * INTO STRICT e FROM ai_task_bridge.job_events WHERE id=r.receipt_id;
 IF e.job_id<>r.replacement_id OR e.event_id IS DISTINCT FROM (CASE WHEN r.replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid THEN 'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' WHEN r.replacement_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid THEN 'b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' END)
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

 IF r.replacement_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid AND (
 r.proof_domain IS DISTINCT FROM 'CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3' OR r.approval_pr=549
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.b00106_replacement_refresh_consumption prior_row WHERE prior_row.replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND prior_row.approval_pr<>r.approval_pr AND prior_row.approval_head<>r.approval_head)
 OR e.payload->>'priorDispositionEventId' IS DISTINCT FROM r.prior_disposition_event_id::text
 OR e.payload->>'priorDispositionSha256' IS DISTINCT FROM r.prior_disposition_sha256
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid AND status='FAILED' AND lease_until<clock_timestamp() AND callback_id IS NULL AND result_verified_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM ai_task_bridge.job_events d WHERE d.id=r.prior_disposition_event_id AND d.job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid
 AND d.kind='B00106_R11_ADMIN_NO_EFFECT_DISPOSITION' AND d.sender='cst-dev-successor-reconciler'
 AND encode(sha256(convert_to(d.payload::text,'UTF8')),'hex')=r.prior_disposition_sha256
 AND d.payload->>'grantsClaim'='false' AND d.payload->>'grantsExecution'='false'
 AND d.payload->>'grantsResult'='false' AND d.payload->>'grantsAck'='false')
 ) THEN RAISE EXCEPTION 'B00106 generation3: prior disposition binding mismatch'; END IF;
 RETURN NULL;
END $$;
-- Separate exact event trigger. Existing old event trigger stays unchanged.
CREATE CONSTRAINT TRIGGER b00106_generation3_refresh_event_match AFTER INSERT ON ai_task_bridge.job_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.event_id='b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR (NEW.job_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid AND NEW.kind='B00106_SUCCESSOR_RESERVED')) EXECUTE FUNCTION ai_task_bridge.b00106_refresh_match();
COMMIT;
