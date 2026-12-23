-- Candidate for explicit CST-DEV review only; never auto-apply. TLS CA/project identity must be independently verified by the administrative caller. No execution or consent grant.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_database()<>'postgres'
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR (SELECT system_identifier::text FROM pg_control_system()) IS DISTINCT FROM '7637214177080662943'
 OR current_setting('cst.verified_supabase_project_ref',true) IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw'
 OR current_setting('cst.b00106_generation3_review',true) IS DISTINCT FROM 'EXPLICIT_CSTDEV_G3_APPLY_REVIEWED'
 OR NOT EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl)
 THEN RAISE EXCEPTION 'generation3: exact authenticated DEV gate'; END IF;
END $guard$;
LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.b00106_replacement_refresh_consumption IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE ai_task_bridge.sessions,public.autonomous_batches,public.autonomous_batch_jobs,public.autonomous_batch_dispatch_outbox IN SHARE ROW EXCLUSIVE MODE NOWAIT;
DO $incident$ BEGIN
 IF (SELECT count(*) FROM ai_task_bridge.jobs j WHERE j.id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND j.status='RUNNING' AND j.lease_until<clock_timestamp()
 AND encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex')='f49bedf0a5beae69566286edb5df3ab791a657702e59299081eafceb5858e6f0')<>1
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')<>2
 OR (SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'UTF8')),'hex') FROM ai_task_bridge.job_events e WHERE job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') IS DISTINCT FROM '02d6048b1295631b18692da46a344e66ce03616b008d14662cff921ee54e508d'
 OR (SELECT encode(sha256(convert_to(to_jsonb(l)::text,'UTF8')),'hex') FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') IS DISTINCT FROM '87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe'
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92' OR (source='OPENCLAW' AND idempotency_key='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') OR external_id='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.sessions WHERE job_id IN ('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'))
 OR (SELECT count(*) FROM pg_trigger WHERE tgfoid='ai_task_bridge.b00106_refresh_match()'::regprocedure AND tgenabled='O' AND tgdeferrable AND tginitdeferred AND NOT tgisinternal)<>2
 THEN RAISE EXCEPTION 'generation3: exact R11 preconditions changed'; END IF;
END $incident$;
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
SET LOCAL search_path=pg_catalog,public;
DO $guard$ DECLARE n int; digest text; BEGIN
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest
 FROM pg_catalog.pg_policies WHERE schemaname||'.'||tablename=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox']) AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 OR digest<>'0874385cf0310e74ebad7e17b2fa196a9a6f64d02fef0d0792a4eeef25abdf46' THEN RAISE EXCEPTION 'G3_SCOPE_BASELINE_DRIFT'; END IF;
END $guard$;
ALTER POLICY b00106_successor_events_guard ON ai_task_bridge.job_events
 USING (((((EXISTS ( SELECT 1
   FROM ai_task_bridge.jobs j
  WHERE ((j.id = job_events.job_id) AND (j.source = 'OPENCLAW'::text) AND (((j.id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((j.id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((j.id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (j.idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (j.external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (j.id)::text))))))) OR (event_id = 'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text))) OR (job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_events.job_id AND j.source='OPENCLAW' AND j.idempotency_key='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND j.external_id='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'))) OR ((event_id='b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR (job_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid AND EXISTS(SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_events.job_id AND j.source='OPENCLAW' AND j.idempotency_key='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND j.external_id='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92')))));
ALTER POLICY b00106_successor_events_read ON ai_task_bridge.job_events
 USING (((((EXISTS ( SELECT 1
   FROM ai_task_bridge.jobs j
  WHERE ((j.id = job_events.job_id) AND (j.source = 'OPENCLAW'::text) AND (((j.id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((j.id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((j.id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (j.idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (j.external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (j.id)::text))))))) OR (event_id = 'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text))) OR (job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_events.job_id AND j.source='OPENCLAW' AND j.idempotency_key='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND j.external_id='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'))) OR ((event_id='b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR (job_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid AND EXISTS(SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_events.job_id AND j.source='OPENCLAW' AND j.idempotency_key='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND j.external_id='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92')))));

ALTER POLICY b00106_successor_bridge_guard ON ai_task_bridge.jobs
 USING (((((source = 'OPENCLAW'::text) AND (((id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (id)::text))))) OR (id = '6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid) OR ((source = 'OPENCLAW'::text) AND (idempotency_key = 'b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text)) OR (external_id = 'b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::text))) OR (id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid OR (source='OPENCLAW' AND idempotency_key='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') OR external_id='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'));

ALTER POLICY b00106_successor_bridge_read ON ai_task_bridge.jobs
 USING (((((source = 'OPENCLAW'::text) AND (((id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (id)::text))))) OR (id = '6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid) OR ((source = 'OPENCLAW'::text) AND (idempotency_key = 'b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text)) OR (external_id = 'b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::text))) OR (id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid OR (source='OPENCLAW' AND idempotency_key='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') OR external_id='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'));

ALTER POLICY b00106_successor_sessions_guard ON ai_task_bridge.sessions
 USING ((((job_id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) OR (job_id = '279452c5-0ba9-4ddc-8666-b4bd6aa58819'::uuid) OR (job_id = '6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid))) OR (job_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid));

ALTER POLICY b00106_successor_sessions_read ON ai_task_bridge.sessions
 USING ((((job_id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) OR (job_id = '279452c5-0ba9-4ddc-8666-b4bd6aa58819'::uuid) OR (job_id = '6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid))) OR (job_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'::uuid));
-- B001-07 status read only; outbox policy remains unchanged.
ALTER POLICY b00106_successor_batch_job_read ON public.autonomous_batch_jobs USING (batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND job_key IN ('B001-05','B001-06','B001-07'));
ALTER POLICY b00106_successor_batch_job_guard ON public.autonomous_batch_jobs USING (batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND job_key IN ('B001-05','B001-06','B001-07'));
DO $post$ DECLARE n int; digest text; BEGIN
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest
 FROM pg_catalog.pg_policies WHERE schemaname||'.'||tablename=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox']) AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 OR digest<>'0c9cc5bc63ab55cff01435c11c91b491a31c93c093ff9ebb46611671deea71cc' THEN RAISE EXCEPTION 'G3_SCOPE_POST_FINGERPRINT_MISMATCH'; END IF;
END $post$;
DO $history$ BEGIN
 IF (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)<>1
 OR (SELECT encode(sha256(convert_to((to_jsonb(l)-'prior_disposition_event_id'-'prior_disposition_sha256')::text,'UTF8')),'hex') FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND prior_disposition_event_id IS NULL AND prior_disposition_sha256 IS NULL) IS DISTINCT FROM '87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe'
 THEN RAISE EXCEPTION 'generation3: historical ledger changed'; END IF;
END $history$;
COMMIT;
