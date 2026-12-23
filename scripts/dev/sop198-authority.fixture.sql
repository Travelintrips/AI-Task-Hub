-- Disposable PostgreSQL 17 ONLY. Not an active migration.
CREATE TABLE public.ai_tasks(id integer PRIMARY KEY,company_id text NOT NULL,task_number text,title text NOT NULL,description text,status text NOT NULL);
CREATE ROLE sop198_gate NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop198_coordinator NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop198_recovery_attestor NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop198_owner_authority NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA sop198_qa;
REVOKE ALL ON SCHEMA sop198_qa FROM PUBLIC;
GRANT USAGE ON SCHEMA sop198_qa TO sop198_gate,sop198_coordinator,sop198_recovery_attestor,sop198_owner_authority;
GRANT SELECT(id,company_id,task_number,title,description,status) ON public.ai_tasks TO sop198_gate;
GRANT UPDATE(status) ON public.ai_tasks TO sop198_gate;
ALTER TABLE public.ai_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY sop198_task_read ON public.ai_tasks FOR SELECT TO sop198_gate USING
(id=198 AND company_id='CST-DEV-QA' AND task_number='WA-2612-6554' AND title='SOP GLOBAL — READ FIRST & LOCAL FIRST v1.2.2');
CREATE POLICY sop198_task_lock ON public.ai_tasks FOR UPDATE TO sop198_gate USING(id=198 AND company_id='CST-DEV-QA' AND task_number='WA-2612-6554') WITH CHECK(false);
-- Dedicated independent roles, never coordinator assertions. Each row immutable.
CREATE TABLE sop198_qa.clearance(id uuid PRIMARY KEY, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 recovery_state text NOT NULL,active_lease_count integer NOT NULL CHECK(active_lease_count>=0),active_migration boolean NOT NULL,
 independent_readback_verified boolean NOT NULL,leader_clearance_verified boolean NOT NULL);
CREATE TABLE sop198_qa.authorization(revision text PRIMARY KEY CHECK(revision~'^[a-f0-9]{64}$'),clearance_id uuid NOT NULL REFERENCES sop198_qa.clearance,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),completed text[] NOT NULL,
 next_action text NOT NULL CHECK(next_action IN ('consolidate-runtime-entries','official-review','controlled-dev-release','new-runtime-acceptance')),
 global_workers_off boolean NOT NULL,prod_authorized boolean NOT NULL,active_coordinator_count integer NOT NULL CHECK(active_coordinator_count>=0));
CREATE TABLE sop198_qa.reservations(receipt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),revision text NOT NULL UNIQUE REFERENCES sop198_qa.authorization,
 action text NOT NULL,idempotency_key text NOT NULL UNIQUE,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
GRANT INSERT(id,recovery_state,active_lease_count,active_migration,independent_readback_verified,leader_clearance_verified) ON sop198_qa.clearance TO sop198_recovery_attestor;
GRANT INSERT(revision,clearance_id,completed,next_action,global_workers_off,prod_authorized,active_coordinator_count) ON sop198_qa.authorization TO sop198_owner_authority;
GRANT SELECT ON sop198_qa.clearance,sop198_qa.authorization,sop198_qa.reservations TO sop198_gate;
GRANT INSERT(revision,action,idempotency_key) ON sop198_qa.reservations TO sop198_gate;
CREATE FUNCTION sop198_qa.read_authority() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c sop198_qa.clearance%ROWTYPE; a sop198_qa.authorization%ROWTYPE; expected text[]:=ARRAY['consolidate-runtime-entries','official-review','controlled-dev-release','new-runtime-acceptance']; n int;
BEGIN
 PERFORM id FROM public.ai_tasks WHERE id=198 AND company_id='CST-DEV-QA' AND task_number='WA-2612-6554'
 AND title='SOP GLOBAL — READ FIRST & LOCAL FIRST v1.2.2' AND description LIKE '%ba367396384838cf99d226d2b68236f690011170%'
 AND status NOT IN ('completed','cancelled');
 IF NOT FOUND THEN RETURN jsonb_build_object('reason','TASK_SCOPE_DENIED'); END IF;
 SELECT * INTO c FROM sop198_qa.clearance ORDER BY recorded_at DESC,id DESC LIMIT 1;
 SELECT * INTO a FROM sop198_qa.authorization ORDER BY recorded_at DESC,revision DESC LIMIT 1;
 IF c.id IS NULL OR a.revision IS NULL OR a.clearance_id<>c.id OR c.recorded_at < clock_timestamp()-interval '15 minutes'
 OR a.recorded_at < clock_timestamp()-interval '15 minutes' THEN RETURN jsonb_build_object('reason','INDEPENDENT_AUTHORITY_ABSENT_OR_STALE'); END IF;
 n:=cardinality(a.completed);
 IF n>=4 OR a.completed IS DISTINCT FROM COALESCE(expected[1:n],ARRAY[]::text[]) OR a.next_action IS DISTINCT FROM expected[n+1]
 THEN RETURN jsonb_build_object('reason','CHECKPOINT_DENIED'); END IF;
 RETURN jsonb_build_object('taskId',198,'environment','CST-DEV','purpose','SOP_READ_GLOBAL_COORDINATION','policyVersion','1.2.2',
 'policyCommit','ba367396384838cf99d226d2b68236f690011170','principal','openclaw-sop198-coordinator','revision',a.revision,
 'observedAtMs',floor(extract(epoch FROM clock_timestamp())*1000)::bigint,'completed',to_jsonb(a.completed),
 'nextAuthorizedAction',a.next_action,'nextActionAlreadyReserved',EXISTS(SELECT 1 FROM sop198_qa.reservations r WHERE r.revision=a.revision),
 'recovery',jsonb_build_object('job','B001-06','state',c.recovery_state,'activeLeaseCount',c.active_lease_count,'activeMigration',c.active_migration,
 'teamLeaderClearanceVerified',c.leader_clearance_verified,'independentReadbackVerified',c.independent_readback_verified,'clearanceId',c.id),
 'execution',jsonb_build_object('globalWorkersOff',a.global_workers_off,'prodAuthorized',a.prod_authorized,'activeCoordinatorCount',a.active_coordinator_count,'scopeVerified',true));
END $$;
ALTER FUNCTION sop198_qa.read_authority() OWNER TO sop198_gate;
REVOKE ALL ON FUNCTION sop198_qa.read_authority() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sop198_qa.read_authority() TO sop198_coordinator;
CREATE FUNCTION sop198_qa.reserve_next(p_revision text,p_clearance uuid,p_action text,p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b jsonb; r uuid;
BEGIN
 -- Serializes reservations; trusted authority writer must use the same lock
 -- before publishing a newer clearance/authorization in a live candidate.
 PERFORM pg_advisory_xact_lock(198,198);
 PERFORM id FROM public.ai_tasks WHERE id=198 AND company_id='CST-DEV-QA' AND task_number='WA-2612-6554' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('accepted',false,'reason','TASK_SCOPE_DENIED'); END IF;
 b:=sop198_qa.read_authority();
 IF p_revision IS NULL OR b->>'revision' IS DISTINCT FROM p_revision OR b->'recovery'->>'clearanceId' IS DISTINCT FROM p_clearance::text
 OR b->>'nextAuthorizedAction' IS DISTINCT FROM p_action OR p_key IS DISTINCT FROM 'sop198:'||p_revision||':'||p_action
 OR b->'recovery'->>'state' IS DISTINCT FROM 'CLEARED_FOR_NONOVERLAP'
 OR b->'recovery'->'activeLeaseCount' IS DISTINCT FROM '0'::jsonb
 OR b->'recovery'->'activeMigration' IS DISTINCT FROM 'false'::jsonb
 OR b->'recovery'->'teamLeaderClearanceVerified' IS DISTINCT FROM 'true'::jsonb
 OR b->'recovery'->'independentReadbackVerified' IS DISTINCT FROM 'true'::jsonb
 OR b->'execution'->'globalWorkersOff' IS DISTINCT FROM 'true'::jsonb
 OR b->'execution'->'prodAuthorized' IS DISTINCT FROM 'false'::jsonb
 OR b->'execution'->'activeCoordinatorCount' IS DISTINCT FROM '1'::jsonb
 THEN RETURN jsonb_build_object('accepted',false,'reason','AUTHORIZATION_DENIED'); END IF;
 INSERT INTO sop198_qa.reservations(revision,action,idempotency_key) VALUES(p_revision,p_action,p_key) ON CONFLICT DO NOTHING RETURNING receipt_id INTO r;
 IF r IS NULL THEN RETURN jsonb_build_object('accepted',false,'reason','ALREADY_RESERVED'); END IF;
 RETURN jsonb_build_object('accepted',true,'taskId',198,'idempotencyKey',p_key,'receiptId',r);
END $$;
ALTER FUNCTION sop198_qa.reserve_next(text,uuid,text,text) OWNER TO sop198_gate;
REVOKE ALL ON FUNCTION sop198_qa.reserve_next(text,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sop198_qa.reserve_next(text,uuid,text,text) TO sop198_coordinator;
-- Enforce shared transaction lock for all publication, not just convention.
CREATE FUNCTION sop198_qa.serialize_publication() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN PERFORM pg_advisory_xact_lock(198,198); NEW.recorded_at:=clock_timestamp(); RETURN NEW; END $$;
CREATE TRIGGER clearance_serial BEFORE INSERT ON sop198_qa.clearance FOR EACH ROW EXECUTE FUNCTION sop198_qa.serialize_publication();
CREATE TRIGGER authorization_serial BEFORE INSERT ON sop198_qa.authorization FOR EACH ROW EXECUTE FUNCTION sop198_qa.serialize_publication();
