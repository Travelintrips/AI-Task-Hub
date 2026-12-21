-- Explicit reviewed CST-DEV only; never an automatic migration.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
SET LOCAL search_path=pg_catalog;
DO $guard$
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'B00106 refresh: admin PG17 required'; END IF;
 IF current_database()='b00106_refresh_qa' AND current_setting('cst.b00106_refresh_fixture',true)='DISPOSABLE_ONLY' AND inet_server_addr() IS NULL THEN RETURN; END IF;
 IF current_database()<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7637214177080662943'
 OR current_setting('cst.verified_supabase_project_ref',true) IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw'
 OR current_setting('cst.b00106_refresh_review',true) IS DISTINCT FROM 'EXPLICIT_CSTDEV_APPLY_REVIEWED'
 THEN RAISE EXCEPTION 'B00106 refresh: exact DEV gate'; END IF;
END $guard$;
LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,
 ai_task_bridge.b00106_recovery_otp_issues,ai_task_bridge.b00106_recovery_otp_attempts,
 ai_task_bridge.b00106_recovery_otp_confirmations IN SHARE ROW EXCLUSIVE MODE NOWAIT;
DO $pre$
BEGIN
 IF (SELECT count(*) FROM pg_roles WHERE rolname='ai_task_b00106_owner_approval_reader_dev' AND NOT (rolsuper OR rolbypassrls OR rolinherit OR rolcreaterole OR rolcreatedb OR rolreplication))<>1
 OR (SELECT count(*) FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev' AND NOT (rolsuper OR rolbypassrls OR rolinherit OR rolcreaterole OR rolcreatedb OR rolreplication))<>1
 OR (current_database()='postgres' AND (SELECT count(*) FROM pg_roles r WHERE r.rolname='ai_task_b00106_observer_dev' AND r.rolcanlogin AND r.rolconnlimit=1 AND r.rolvaliduntil IS NOT NULL AND r.rolvaliduntil>clock_timestamp()+interval '35 minutes' AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid))<>1)
 OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev'))
 OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='ai_task_b00106_observer_dev')
 OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='ai_task_b00106_owner_approval_reader_dev'))
 OR (SELECT count(*) FROM ai_task_bridge.jobs WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c' AND status='BLOCKED')<>1
 OR (SELECT count(*) FROM ai_task_bridge.jobs WHERE id='279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND status='FAILED')<>1
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c')<>13
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='279452c5-0ba9-4ddc-8666-b4bd6aa58819')<>3
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR idempotency_key='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR event_id='b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.sessions WHERE job_id IN ('279452c5-0ba9-4ddc-8666-b4bd6aa58819','6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'))
 OR (SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c' AND action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1' AND candidate_sha='52390b9007385ae152372f51cb05b5a50bec763b' AND snapshot_sha256='1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a' AND historical_receipt_sha256='d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb')<>1
 THEN RAISE EXCEPTION 'B00106 refresh: historical state or role changed'; END IF;
END $pre$;
-- Observer validity was extended separately with a bounded expiry; never shorten it here.
CREATE TABLE ai_task_bridge.b00106_replacement_refresh_consumption(
 replacement_id uuid PRIMARY KEY REFERENCES ai_task_bridge.jobs(id) CHECK(replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'),
 receipt_id uuid NOT NULL UNIQUE REFERENCES ai_task_bridge.job_events(id),
 proof_sha256 text NOT NULL UNIQUE CHECK(proof_sha256~'^[a-f0-9]{64}$'),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256~'^[a-f0-9]{64}$' AND manifest_sha256<>'1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a'),
 prior_confirmation_sha256 text NOT NULL CHECK(prior_confirmation_sha256='ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db'),
 candidate_sha text NOT NULL CHECK(candidate_sha~'^[a-f0-9]{40}$' AND candidate_sha<>'52390b9007385ae152372f51cb05b5a50bec763b'),
 merge_sha text NOT NULL CHECK(merge_sha~'^[a-f0-9]{40}$' AND merge_sha<>candidate_sha),
 approval_head text NOT NULL CHECK(approval_head~'^[a-f0-9]{40}$' AND approval_head NOT IN(candidate_sha,merge_sha)),
 approval_pr bigint NOT NULL CHECK(approval_pr>0),
 review_id bigint NOT NULL UNIQUE CHECK(review_id>0),
 owner_id bigint NOT NULL CHECK(owner_id=343134351),
 reviewed_at timestamptz NOT NULL,
 deadline timestamptz NOT NULL,
 authorization_scope text NOT NULL CHECK(authorization_scope='ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE'),
 max_reservations smallint NOT NULL DEFAULT 1 CHECK(max_reservations=1),
 max_initial_claims smallint NOT NULL DEFAULT 1 CHECK(max_initial_claims=1),
 max_failures smallint NOT NULL DEFAULT 1 CHECK(max_failures=1),
 max_recovery_claims smallint NOT NULL DEFAULT 1 CHECK(max_recovery_claims=1),
 max_solutions smallint NOT NULL DEFAULT 1 CHECK(max_solutions=1),
 max_results smallint NOT NULL DEFAULT 1 CHECK(max_results=1),
 max_final_acks smallint NOT NULL DEFAULT 1 CHECK(max_final_acks=1),
 max_acceptances smallint NOT NULL DEFAULT 1 CHECK(max_acceptances=1),
 global_workers boolean NOT NULL DEFAULT false CHECK(global_workers=false),
 production_changes boolean NOT NULL DEFAULT false CHECK(production_changes=false),
 consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(reviewed_at<=consumed_at AND consumed_at<=reviewed_at+interval '10 minutes' AND consumed_at<deadline AND deadline<=reviewed_at+interval '40 minutes')
);
ALTER TABLE ai_task_bridge.b00106_replacement_refresh_consumption ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_replacement_refresh_consumption FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_replacement_refresh_consumption FROM PUBLIC,anon,authenticated,service_role,ai_task_b00106_owner_approval_reader_dev,ai_task_b00106_observer_dev;
GRANT SELECT ON ai_task_bridge.b00106_replacement_refresh_consumption TO ai_task_b00106_owner_approval_reader_dev,ai_task_b00106_observer_dev;
CREATE POLICY b00106_refresh_approval_read ON ai_task_bridge.b00106_replacement_refresh_consumption FOR SELECT TO ai_task_b00106_owner_approval_reader_dev USING(replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a');
CREATE POLICY b00106_refresh_observer_read ON ai_task_bridge.b00106_replacement_refresh_consumption FOR SELECT TO ai_task_b00106_observer_dev USING(replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a');
CREATE FUNCTION ai_task_bridge.b00106_refresh_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'B00106 refresh: immutable consumption'; END $$;
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_refresh_immutable() FROM PUBLIC,anon,authenticated,service_role,ai_task_b00106_owner_approval_reader_dev,ai_task_b00106_observer_dev;
CREATE TRIGGER b00106_refresh_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON ai_task_bridge.b00106_replacement_refresh_consumption FOR EACH STATEMENT EXECUTE FUNCTION ai_task_bridge.b00106_refresh_immutable();
-- Both the event and the ledger must be present in the same committing
-- transaction. An old-style OTP event remains outside this new domain.
CREATE FUNCTION ai_task_bridge.b00106_refresh_match() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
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
 OR e.payload->>'refreshDeployedSha' IS NULL
 OR length(e.payload->>'refreshDeployedSha')<>40
 OR translate(e.payload->>'refreshDeployedSha','0123456789abcdef','')<>''
 OR e.payload->>'refreshConsentBaseSha' IS NULL
 OR length(e.payload->>'refreshConsentBaseSha')<>40
 OR translate(e.payload->>'refreshConsentBaseSha','0123456789abcdef','')<>''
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
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_refresh_match() FROM PUBLIC,anon,authenticated,service_role,ai_task_b00106_owner_approval_reader_dev,ai_task_b00106_observer_dev;
CREATE CONSTRAINT TRIGGER b00106_refresh_ledger_match AFTER INSERT ON ai_task_bridge.b00106_replacement_refresh_consumption DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_refresh_match();
CREATE CONSTRAINT TRIGGER b00106_refresh_event_match AFTER INSERT ON ai_task_bridge.job_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.event_id='b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND NEW.payload ? 'refreshProofSha256') EXECUTE FUNCTION ai_task_bridge.b00106_refresh_match();
COMMIT;

 OR e.payload->>'refreshConsentBaseSha' !~ '^[a-f0-9]{40}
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
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_refresh_match() FROM PUBLIC,anon,authenticated,service_role,ai_task_b00106_owner_approval_reader_dev,ai_task_b00106_observer_dev;
CREATE CONSTRAINT TRIGGER b00106_refresh_ledger_match AFTER INSERT ON ai_task_bridge.b00106_replacement_refresh_consumption DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_refresh_match();
CREATE CONSTRAINT TRIGGER b00106_refresh_event_match AFTER INSERT ON ai_task_bridge.job_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.event_id='b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND NEW.payload ? 'refreshProofSha256') EXECUTE FUNCTION ai_task_bridge.b00106_refresh_match();
COMMIT;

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
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_refresh_match() FROM PUBLIC,anon,authenticated,service_role,ai_task_b00106_owner_approval_reader_dev,ai_task_b00106_observer_dev;
CREATE CONSTRAINT TRIGGER b00106_refresh_ledger_match AFTER INSERT ON ai_task_bridge.b00106_replacement_refresh_consumption DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_refresh_match();
CREATE CONSTRAINT TRIGGER b00106_refresh_event_match AFTER INSERT ON ai_task_bridge.job_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.event_id='b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND NEW.payload ? 'refreshProofSha256') EXECUTE FUNCTION ai_task_bridge.b00106_refresh_match();
COMMIT;
