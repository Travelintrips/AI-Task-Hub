-- Disposable fixture: exact historical installed trigger, observed on CST-DEV.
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
 OR e.payload->>'refreshProofDomain' IS DISTINCT FROM 'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1'
 OR e.payload->>'mergeSha' IS DISTINCT FROM r.merge_sha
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
