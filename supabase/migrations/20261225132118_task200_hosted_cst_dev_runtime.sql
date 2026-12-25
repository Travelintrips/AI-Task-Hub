-- Hosted CST-DEV PostgreSQL 17 migration for Task #200 preparation-only.
-- Generated with Supabase CLI v3 migration new; reviewed against live CST-DEV
-- catalog and exact Task #200 persisted facts. Transactional, lock-bounded,
-- exact-task admission and postflight assertions. No LOGIN credentials or
-- service activation are created by this migration.
-- CST-DEV only. Existing generic preparer functions and roles are not modified.
-- Temporary SET memberships are revoked before commit; new service roles remain NOLOGIN.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(hashtextextended('CST-DEV:Task200:hosted-runtime:v1', 0));
DO $p$ BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'TASK200_CST_DEV_TARGET_GUARD'; END IF;
 IF to_regclass('gpt02_stage.core_preparations') IS NULL OR to_regclass('gpt02_stage.preparation_grants') IS NOT NULL OR to_regclass('gpt02_stage.prepare_owner_decisions') IS NOT NULL OR to_regprocedure('gpt02_stage.prepare_core_task200(text,text,text,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'TASK200_OBJECT_STATE_MISMATCH'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gpt02_core_prep_login' AND NOT rolcanlogin AND NOT rolinherit AND rolconnlimit=0 AND rolvaliduntil<=clock_timestamp() AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=pg_roles.oid)) THEN RAISE EXCEPTION 'TASK200_CORE_LOGIN_NOT_RELOCKED'; END IF;
 IF EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='gpt02_core_prep_login') THEN RAISE EXCEPTION 'TASK200_CORE_LOGIN_SESSION_ACTIVE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='gpt02_stage' AND p.proname='prepare_core_task_v1_internal' AND p.prosecdef AND pg_get_userbyid(p.proowner)='gpt02_core_prep_owner' AND p.proconfig=ARRAY['search_path=pg_catalog'] AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='b18275516add255e76f31414a28732bdd900b556b10f38d42e2e4bdf9f7415d4') THEN RAISE EXCEPTION 'TASK200_INTERNAL_PREPARER_PIN_MISMATCH'; END IF;
 IF to_regprocedure('gpt02_guard.relock_task183_preparer()') IS NULL THEN RAISE EXCEPTION 'TASK200_INDEPENDENT_RELOCK_MISSING'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ((n.nspname='public' AND c.relname IN ('ai_tasks','team_members','audit_logs','users','ai_execution_jobs')) OR (n.nspname='gpt02_stage' AND c.relname='core_preparations')) AND NOT c.relrowsecurity) THEN RAISE EXCEPTION 'TASK200_REQUIRED_RLS_NOT_ENABLED'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader','gpt02_decision_function_owner','dev_gpt02_prepare_issuer','gpt02_prepare_issuer_owner')) THEN RAISE EXCEPTION 'TASK200_CANDIDATE_ROLE_ALREADY_EXISTS'; END IF;
END $p$;
-- Hosted-only exact task admission. This prevents installing the Task200 ledger
-- against a stale/reassigned task or a task that already has execution evidence.
DO $hosted_task$ BEGIN
 IF current_setting('server_version_num')::integer < 170000
    OR current_setting('server_version_num')::integer >= 180000
 THEN RAISE EXCEPTION 'TASK200_HOSTED_POSTGRES_VERSION_MISMATCH'; END IF;
 IF NOT EXISTS (
  SELECT 1
  FROM public.ai_tasks t
  JOIN public.team_members m ON m.id=t.assigned_to_id
   AND m.company_id=t.company_id AND m.is_active AND m.name=t.assigned_to
  JOIN LATERAL (
   SELECT x.id,x.after,x.user_email FROM public.audit_logs x
   WHERE x.company_id=t.company_id AND x.entity_id=t.id::text
    AND x.action='gpt02_pic_assigned'
   ORDER BY x.id DESC LIMIT 1
  ) a ON true
  JOIN public.users u ON u.id=a.after::jsonb->'actorIdentity'->>'id'
   AND u.company_id IS NULL AND u.is_active AND u.role='super_admin'
   AND lower(trim(u.email))=lower(trim(a.user_email))
  WHERE t.id=200 AND t.company_id='default'
   AND t.status='new_inquiry' AND t.source='manual'
   AND a.after::jsonb->>'taskId'='200'
   AND a.after::jsonb->>'companyId'='default'
   AND a.after::jsonb->>'memberId'=m.id::text
   AND a.after::jsonb->>'memberName'=m.name
   AND a.after::jsonb->'actorIdentity'->>'version'='1'
   AND a.after::jsonb->'actorIdentity'->>'role'='super_admin'
   AND a.after::jsonb->'operatorApprovalGranted'='false'::jsonb
   AND a.after::jsonb->'commandDispatched'='false'::jsonb
   AND length(btrim(t.title))>0
   AND length(t.description) BETWEEN 12 AND 2000
   AND NOT EXISTS(SELECT 1 FROM public.ai_execution_jobs e
    WHERE e.company_id='default' AND e.task_id=200)
   AND NOT EXISTS(SELECT 1 FROM gpt02_stage.core_preparations p
    WHERE p.company_id='default' AND p.hub_task_id=200)
 ) THEN RAISE EXCEPTION 'TASK200_HOSTED_PERSISTED_FACTS_NOT_ELIGIBLE'; END IF;
END $hosted_task$;
CREATE ROLE dev_gpt02_decision_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 0;
CREATE ROLE dev_gpt02_decision_owner_reader NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 0;
CREATE ROLE dev_gpt02_decision_issuer_reader NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 0;
CREATE ROLE gpt02_decision_function_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 0;
CREATE ROLE dev_gpt02_prepare_issuer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 0;
CREATE ROLE gpt02_prepare_issuer_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 0;
GRANT SELECT (id,company_id,status,source,title,description,assigned_to_id,assigned_to) ON public.ai_tasks TO gpt02_prepare_issuer_owner;
GRANT SELECT (id,company_id,is_active,name) ON public.team_members TO gpt02_prepare_issuer_owner;
GRANT SELECT (id,company_id,entity_id,action,after,user_email) ON public.audit_logs TO gpt02_prepare_issuer_owner;
GRANT SELECT (id,company_id,is_active,role,email) ON public.users TO gpt02_prepare_issuer_owner;
GRANT SELECT (company_id,task_id) ON public.ai_execution_jobs TO gpt02_prepare_issuer_owner;
GRANT SELECT (id,company_id,status,source,title,description,assigned_to_id,assigned_to) ON public.ai_tasks TO gpt02_decision_function_owner;
GRANT SELECT (id,company_id,is_active,name) ON public.team_members TO gpt02_decision_function_owner;
GRANT SELECT (id,company_id,entity_id,action,after,user_email) ON public.audit_logs TO gpt02_decision_function_owner;
GRANT SELECT (id,company_id,is_active,role,email) ON public.users TO gpt02_decision_function_owner;
GRANT SELECT (company_id,task_id) ON public.ai_execution_jobs TO gpt02_decision_function_owner;
CREATE POLICY prep_issue_task_read ON public.ai_tasks FOR SELECT TO gpt02_prepare_issuer_owner
 USING(session_user='dev_gpt02_prepare_issuer' AND company_id='default' AND id>139);
CREATE POLICY prep_issue_pic_read ON public.team_members FOR SELECT TO gpt02_prepare_issuer_owner
 USING(session_user='dev_gpt02_prepare_issuer' AND company_id='default');
CREATE POLICY prep_issue_audit_read ON public.audit_logs FOR SELECT TO gpt02_prepare_issuer_owner
 USING(session_user='dev_gpt02_prepare_issuer' AND company_id='default' AND action='gpt02_pic_assigned');
CREATE POLICY prep_issue_user_read ON public.users FOR SELECT TO gpt02_prepare_issuer_owner
 USING(session_user='dev_gpt02_prepare_issuer' AND company_id IS NULL AND is_active AND role='super_admin');
CREATE POLICY prep_issue_execution_read ON public.ai_execution_jobs FOR SELECT TO gpt02_prepare_issuer_owner
 USING(session_user='dev_gpt02_prepare_issuer' AND company_id='default' AND task_id>139);
CREATE POLICY prep_decision_task_read ON public.ai_tasks FOR SELECT TO gpt02_decision_function_owner
 USING(session_user IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader') AND company_id='default' AND id>139);
CREATE POLICY prep_decision_pic_read ON public.team_members FOR SELECT TO gpt02_decision_function_owner
 USING(session_user IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader') AND company_id='default');
CREATE POLICY prep_decision_audit_read ON public.audit_logs FOR SELECT TO gpt02_decision_function_owner
 USING(session_user IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader') AND company_id='default' AND action='gpt02_pic_assigned');
CREATE POLICY prep_decision_user_read ON public.users FOR SELECT TO gpt02_decision_function_owner
 USING(session_user IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader') AND company_id IS NULL AND is_active AND role='super_admin');
CREATE POLICY prep_decision_execution_read ON public.ai_execution_jobs FOR SELECT TO gpt02_decision_function_owner
 USING(session_user IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader') AND company_id='default' AND task_id>139);
GRANT gpt02_decision_function_owner TO gpt02_core_prep_owner WITH SET TRUE;
GRANT gpt02_prepare_issuer_owner TO gpt02_core_prep_owner WITH SET TRUE;
GRANT gpt02_core_prep_owner TO postgres WITH SET TRUE;
SET LOCAL ROLE gpt02_core_prep_owner;
-- Hosted CST-DEV migration. Target and live Task #200 facts are pinned by preflight below.
CREATE TABLE gpt02_stage.preparation_grants(
 grant_id uuid PRIMARY KEY,
 request_id uuid NOT NULL UNIQUE CHECK(request_id<>grant_id),
 nonce_digest text NOT NULL UNIQUE CHECK(nonce_digest ~ '^[a-f0-9]{64}$'),
 claims_sha256 text NOT NULL UNIQUE CHECK(claims_sha256 ~ '^[a-f0-9]{64}$'),
 owner_signature_sha256 text NOT NULL CHECK(owner_signature_sha256 ~ '^[a-f0-9]{64}$'),
 issuer_signature_sha256 text NOT NULL CHECK(issuer_signature_sha256 ~ '^[a-f0-9]{64}$' AND issuer_signature_sha256<>owner_signature_sha256),
 project_ref text NOT NULL CHECK(project_ref='xssrfshdrtdfupgqwfdw'),
 purpose text NOT NULL CHECK(purpose='prepare-only'),
 company_id text NOT NULL CHECK(company_id='default'),
 task_id integer NOT NULL CHECK(task_id>139),
 pic_id integer NOT NULL CHECK(pic_id>0),
 pic_audit_id integer NOT NULL CHECK(pic_audit_id>0),
 instruction_sha256 text NOT NULL CHECK(instruction_sha256 ~ '^[a-f0-9]{64}$'),
 owner_subject text NOT NULL CHECK(length(owner_subject) BETWEEN 1 AND 180),
 issued_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>issued_at AND expires_at<=issued_at+interval '180 seconds'),
 state text NOT NULL DEFAULT 'issued' CHECK(state IN ('issued','consumed','revoked')),
 closed_at timestamptz,
 core_task_id uuid UNIQUE,
 hub_execution_id uuid UNIQUE,
 command_candidate_id uuid UNIQUE,
 attempt_id uuid UNIQUE,
 CHECK (
  (state='issued' AND closed_at IS NULL AND core_task_id IS NULL AND hub_execution_id IS NULL AND command_candidate_id IS NULL AND attempt_id IS NULL) OR
  (state='revoked' AND closed_at IS NOT NULL AND closed_at>=issued_at AND core_task_id IS NULL AND hub_execution_id IS NULL AND command_candidate_id IS NULL AND attempt_id IS NULL) OR
  (state='consumed' AND closed_at IS NOT NULL AND closed_at>=issued_at AND closed_at<=expires_at AND
   core_task_id IS NOT NULL AND hub_execution_id IS NOT NULL AND command_candidate_id IS NOT NULL AND attempt_id IS NOT NULL AND
   core_task_id<>hub_execution_id AND core_task_id<>command_candidate_id AND core_task_id<>attempt_id AND
   hub_execution_id<>command_candidate_id AND hub_execution_id<>attempt_id AND command_candidate_id<>attempt_id)
 )
);
-- A shared preparation login permits one outstanding grant, even if expired.
-- Expired rows must be independently revoked/reconciled before a replacement.
CREATE UNIQUE INDEX gpt02_one_issued_preparation_grant ON gpt02_stage.preparation_grants ((true)) WHERE state='issued';
CREATE UNIQUE INDEX gpt02_one_nonrevoked_preparation_per_task ON gpt02_stage.preparation_grants(company_id,task_id) WHERE state IN ('issued','consumed');

ALTER TABLE gpt02_stage.preparation_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE gpt02_stage.preparation_grants FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE gpt02_stage.preparation_grants FROM PUBLIC,anon,authenticated,service_role,gpt02_core_prep_login;
-- Existing NOLOGIN function owner may read the scoped grant and consume ONLY
-- outcome columns; no INSERT, DELETE, TRUNCATE, scope/evidence update or grant.
GRANT SELECT ON TABLE gpt02_stage.preparation_grants TO gpt02_core_prep_owner;
GRANT UPDATE(state,closed_at,core_task_id,hub_execution_id,command_candidate_id,attempt_id)
 ON gpt02_stage.preparation_grants TO gpt02_core_prep_owner;
CREATE POLICY prep_grant_owner_read ON gpt02_stage.preparation_grants FOR SELECT TO gpt02_core_prep_owner
 USING(company_id='default' AND task_id>139 AND session_user='gpt02_core_prep_login');
CREATE POLICY prep_grant_owner_consume ON gpt02_stage.preparation_grants FOR UPDATE TO gpt02_core_prep_owner
 USING(company_id='default' AND state='issued' AND issued_at<=clock_timestamp() AND expires_at>clock_timestamp()
  AND session_user='gpt02_core_prep_login')
 WITH CHECK(company_id='default' AND state='consumed' AND closed_at<=expires_at AND session_user='gpt02_core_prep_login');
-- No issuer role/grant is added. The future authenticated issuer is separately
-- reviewed. The local fixture's postgres inserts SYNTHETIC verified evidence.
CREATE FUNCTION gpt02_stage.preparation_grant_lifecycle_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
BEGIN
 IF TG_OP IN ('DELETE','TRUNCATE') THEN
  RAISE EXCEPTION 'PREP_GRANT_HISTORY_APPEND_ONLY' USING ERRCODE='55000';
 ELSIF TG_OP='INSERT' THEN
  IF NEW.state<>'issued' OR NEW.issued_at>clock_timestamp() OR NEW.expires_at<=clock_timestamp() OR
     NOT EXISTS(SELECT 1 FROM pg_roles r WHERE rolname='gpt02_core_prep_login'
       AND NOT r.rolcanlogin AND r.rolconnlimit=0 AND r.rolvaliduntil<clock_timestamp()
       AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolinherit)
       AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid))
     OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='gpt02_core_prep_login') THEN
    RAISE EXCEPTION 'PREP_GRANT_REQUIRES_CLOSED_PREPARER' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
 END IF;
 IF OLD.state<>'issued' OR NEW.state NOT IN ('consumed','revoked') OR
    (to_jsonb(OLD)-ARRAY['state','closed_at','core_task_id','hub_execution_id','command_candidate_id','attempt_id'])
      IS DISTINCT FROM
    (to_jsonb(NEW)-ARRAY['state','closed_at','core_task_id','hub_execution_id','command_candidate_id','attempt_id'])
    OR NEW.closed_at IS NULL OR NEW.closed_at>clock_timestamp()
    OR (NEW.state='consumed' AND (session_user<>'gpt02_core_prep_login' OR clock_timestamp()>=OLD.expires_at))
 THEN RAISE EXCEPTION 'PREP_GRANT_TRANSITION_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END
$guard$;
REVOKE ALL ON FUNCTION gpt02_stage.preparation_grant_lifecycle_guard() FROM PUBLIC,anon,authenticated,service_role,gpt02_core_prep_login;
CREATE TRIGGER prep_grant_insert_transition BEFORE INSERT OR UPDATE ON gpt02_stage.preparation_grants
 FOR EACH ROW EXECUTE FUNCTION gpt02_stage.preparation_grant_lifecycle_guard();
CREATE TRIGGER prep_grant_no_erase BEFORE DELETE OR TRUNCATE ON gpt02_stage.preparation_grants
 FOR EACH STATEMENT EXECUTE FUNCTION gpt02_stage.preparation_grant_lifecycle_guard();
-- Hosted role/ledger foundation only; all newly created service principals remain NOLOGIN.
GRANT USAGE ON SCHEMA gpt02_stage TO dev_gpt02_prepare_issuer,gpt02_prepare_issuer_owner;
-- Only the new NOLOGIN function owner reads facts and inserts evidence.
-- Do not add any ACL/policy to an existing principal.





GRANT SELECT (company_id,hub_task_id) ON gpt02_stage.core_preparations TO gpt02_prepare_issuer_owner;
GRANT INSERT (grant_id,request_id,nonce_digest,claims_sha256,owner_signature_sha256,issuer_signature_sha256,
 project_ref,purpose,company_id,task_id,pic_id,pic_audit_id,instruction_sha256,owner_subject,issued_at,expires_at)
 ON gpt02_stage.preparation_grants TO gpt02_prepare_issuer_owner;





CREATE POLICY prep_issue_preparation_read ON gpt02_stage.core_preparations FOR SELECT TO gpt02_prepare_issuer_owner
 USING(session_user='dev_gpt02_prepare_issuer' AND company_id='default' AND hub_task_id>139);
CREATE POLICY prep_issue_grant_insert ON gpt02_stage.preparation_grants FOR INSERT TO gpt02_prepare_issuer_owner
 WITH CHECK(session_user='dev_gpt02_prepare_issuer' AND company_id='default' AND task_id>139 AND purpose='prepare-only'
  AND project_ref='xssrfshdrtdfupgqwfdw' AND state='issued');

GRANT CREATE ON SCHEMA gpt02_stage TO gpt02_prepare_issuer_owner;
CREATE FUNCTION gpt02_stage.prepare_issuer_facts(p_task integer,p_subject text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $facts$
DECLARE f jsonb;
BEGIN
 IF session_user<>'dev_gpt02_prepare_issuer' OR p_task IS NULL OR p_task<=139
 OR p_subject IS NULL OR p_subject !~ '^[-A-Za-z0-9_.:@]{1,180}$'
 OR current_setting('transaction_isolation')<>'serializable'
 THEN RAISE EXCEPTION 'PREP_ISSUER_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('default:'||p_task::text,0));
 SELECT jsonb_build_object('companyId',t.company_id,'taskId',t.id,'status',t.status,'source',t.source,
  'title',t.title,'instruction',t.description,'picId',m.id,'picAuditId',a.id,'ownerSubject',u.id,'picActive',m.is_active,
  'existingExecutionCount',(SELECT count(*) FROM public.ai_execution_jobs e WHERE e.company_id=t.company_id AND e.task_id=t.id),
  'existingPreparationCount',(SELECT count(*) FROM gpt02_stage.core_preparations e WHERE e.company_id=t.company_id AND e.hub_task_id=t.id))
 INTO f FROM public.ai_tasks t
 JOIN public.team_members m ON m.id=t.assigned_to_id AND m.company_id=t.company_id AND m.is_active AND m.name=t.assigned_to
 JOIN LATERAL (SELECT x.id,x.after,x.user_email FROM public.audit_logs x
  WHERE x.company_id=t.company_id AND x.entity_id=t.id::text AND x.action='gpt02_pic_assigned'
  ORDER BY x.id DESC LIMIT 1) a ON true
 JOIN public.users u ON u.id=p_subject AND u.id=a.after::jsonb->'actorIdentity'->>'id'
  AND u.company_id IS NULL AND u.is_active AND u.role='super_admin'
  AND lower(trim(u.email))=lower(trim(a.user_email))
 WHERE t.id=p_task AND t.company_id='default'
  AND a.after::jsonb->>'taskId'=t.id::text AND a.after::jsonb->>'companyId'=t.company_id
  AND a.after::jsonb->>'memberId'=m.id::text AND a.after::jsonb->>'memberName'=m.name
  AND a.after::jsonb->'actorIdentity'->>'version'='1' AND a.after::jsonb->'actorIdentity'->>'role'='super_admin'
  AND a.after::jsonb->'actorIdentity'->>'email'=lower(trim(a.user_email))
  AND a.after::jsonb->'operatorApprovalGranted'='false'::jsonb AND a.after::jsonb->'commandDispatched'='false'::jsonb;
 IF f IS NULL THEN RAISE EXCEPTION 'PREP_ISSUER_FACTS_DENIED' USING ERRCODE='42501'; END IF;
 RETURN f; -- Fresh Google proof is supplied only by independent verified session, never DB or request.
END $facts$;

CREATE FUNCTION gpt02_stage.issue_prepare_evidence(p jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $issue$
DECLARE f jsonb; gid uuid; task integer;
BEGIN
 IF session_user<>'dev_gpt02_prepare_issuer' OR current_setting('transaction_isolation')<>'serializable'
 OR p IS NULL OR jsonb_typeof(p)<>'object' THEN
  RAISE EXCEPTION 'PREP_ISSUER_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>16 OR NOT p ?& ARRAY[
  'grant_id','request_id','nonce_digest','claims_sha256','owner_signature_sha256','issuer_signature_sha256',
  'project_ref','purpose','company_id','task_id','pic_id','pic_audit_id','instruction_sha256','owner_subject','issued_at','expires_at']
 OR p->>'project_ref' IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw' OR p->>'purpose' IS DISTINCT FROM 'prepare-only'
 OR p->>'company_id' IS DISTINCT FROM 'default' THEN RAISE EXCEPTION 'PREP_ISSUER_EVIDENCE_SHAPE'; END IF;
 task:=(p->>'task_id')::integer; gid:=(p->>'grant_id')::uuid;
 f:=gpt02_stage.prepare_issuer_facts(task,p->>'owner_subject');
 IF f->>'picId' IS DISTINCT FROM p->>'pic_id' OR f->>'picAuditId' IS DISTINCT FROM p->>'pic_audit_id'
 OR f->>'status' IS DISTINCT FROM 'new_inquiry' OR f->>'source' IS DISTINCT FROM 'manual'
 OR f->>'existingExecutionCount' IS DISTINCT FROM '0' OR f->>'existingPreparationCount' IS DISTINCT FROM '0'
 OR length(btrim(f->>'title'))=0 OR f->>'title' ~* '^\s*AI Core bridge command'
 OR length(f->>'instruction') NOT BETWEEN 12 AND 2000 OR f->>'instruction' ~ '[[:cntrl:]]'
 OR f->>'instruction' ~* '^\s*(AI Core bridge command|bridge-command:)'
 OR f->>'instruction' ~* '\m(057d9f3[cd]|TASK167_LOCALCACHE_FINAL)\M'
 OR encode(sha256(convert_to(f->>'instruction','UTF8')),'hex') IS DISTINCT FROM p->>'instruction_sha256'
 THEN RAISE EXCEPTION 'PREP_ISSUER_PERSISTED_FACTS_MISMATCH' USING ERRCODE='42501'; END IF;
 -- No raw signature verification in SQL; only a dedicated authenticated issuer
 -- that verified both Ed25519 signatures may call this function. Ledger trigger
 -- enforces closed preparer, TTL; unique indexes reject nonce/task concurrency.
 INSERT INTO gpt02_stage.preparation_grants(grant_id,request_id,nonce_digest,claims_sha256,
  owner_signature_sha256,issuer_signature_sha256,project_ref,purpose,company_id,task_id,pic_id,pic_audit_id,
  instruction_sha256,owner_subject,issued_at,expires_at)
 VALUES(gid,(p->>'request_id')::uuid,p->>'nonce_digest',p->>'claims_sha256',p->>'owner_signature_sha256',
 p->>'issuer_signature_sha256',p->>'project_ref',p->>'purpose',p->>'company_id',task,(p->>'pic_id')::integer,
 (p->>'pic_audit_id')::integer,p->>'instruction_sha256',p->>'owner_subject',
 (p->>'issued_at')::timestamptz,(p->>'expires_at')::timestamptz);
 RETURN gid;
END $issue$;
ALTER FUNCTION gpt02_stage.prepare_issuer_facts(integer,text) OWNER TO gpt02_prepare_issuer_owner;
ALTER FUNCTION gpt02_stage.issue_prepare_evidence(jsonb) OWNER TO gpt02_prepare_issuer_owner;
REVOKE CREATE ON SCHEMA gpt02_stage FROM gpt02_prepare_issuer_owner;
SET LOCAL ROLE gpt02_prepare_issuer_owner;
REVOKE ALL ON FUNCTION gpt02_stage.prepare_issuer_facts(integer,text),gpt02_stage.issue_prepare_evidence(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION gpt02_stage.prepare_issuer_facts(integer,text),gpt02_stage.issue_prepare_evidence(jsonb) TO dev_gpt02_prepare_issuer;
RESET ROLE;
-- Hosted function-owner and policy definitions; service LOGIN credentials are provisioned separately.
GRANT USAGE ON SCHEMA gpt02_stage TO dev_gpt02_decision_writer,dev_gpt02_decision_owner_reader,dev_gpt02_decision_issuer_reader,gpt02_decision_function_owner;





GRANT SELECT (company_id,hub_task_id) ON gpt02_stage.core_preparations TO gpt02_decision_function_owner;





CREATE POLICY prep_decision_preparation_read ON gpt02_stage.core_preparations FOR SELECT TO gpt02_decision_function_owner
 USING(session_user IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader') AND company_id='default' AND hub_task_id>139);
GRANT CREATE ON SCHEMA gpt02_stage TO gpt02_decision_function_owner;
CREATE FUNCTION gpt02_stage.prepare_decision_facts(p_task integer,p_subject text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $facts$
DECLARE f jsonb;
BEGIN
 IF session_user NOT IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader') OR p_task IS NULL OR p_task<=139
 OR p_subject IS NULL OR p_subject !~ '^[-A-Za-z0-9_.:@]{1,180}$'
 OR current_setting('transaction_isolation')<>'serializable'
 THEN RAISE EXCEPTION 'PREP_DECISION_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('default:'||p_task::text,0));
 SELECT jsonb_build_object('companyId',t.company_id,'taskId',t.id,'status',t.status,'source',t.source,
  'title',t.title,'instruction',t.description,'picId',m.id,'picAuditId',a.id,'ownerSubject',u.id,'picActive',m.is_active,
  'existingExecutionCount',(SELECT count(*) FROM public.ai_execution_jobs e WHERE e.company_id=t.company_id AND e.task_id=t.id),
  'existingPreparationCount',(SELECT count(*) FROM gpt02_stage.core_preparations e WHERE e.company_id=t.company_id AND e.hub_task_id=t.id))
 INTO f FROM public.ai_tasks t
 JOIN public.team_members m ON m.id=t.assigned_to_id AND m.company_id=t.company_id AND m.is_active AND m.name=t.assigned_to
 JOIN LATERAL (SELECT x.id,x.after,x.user_email FROM public.audit_logs x
  WHERE x.company_id=t.company_id AND x.entity_id=t.id::text AND x.action='gpt02_pic_assigned'
  ORDER BY x.id DESC LIMIT 1) a ON true
 JOIN public.users u ON u.id=p_subject AND u.id=a.after::jsonb->'actorIdentity'->>'id'
  AND u.company_id IS NULL AND u.is_active AND u.role='super_admin'
  AND lower(trim(u.email))=lower(trim(a.user_email))
 WHERE t.id=p_task AND t.company_id='default'
  AND a.after::jsonb->>'taskId'=t.id::text AND a.after::jsonb->>'companyId'=t.company_id
  AND a.after::jsonb->>'memberId'=m.id::text AND a.after::jsonb->>'memberName'=m.name
  AND a.after::jsonb->'actorIdentity'->>'version'='1' AND a.after::jsonb->'actorIdentity'->>'role'='super_admin'
  AND a.after::jsonb->'actorIdentity'->>'email'=lower(trim(a.user_email))
  AND a.after::jsonb->'operatorApprovalGranted'='false'::jsonb AND a.after::jsonb->'commandDispatched'='false'::jsonb;
 IF f IS NULL THEN RAISE EXCEPTION 'PREP_DECISION_FACTS_DENIED' USING ERRCODE='42501'; END IF;
 RETURN f; -- Fresh Google proof is supplied only by independent verified session, never DB or request.
END $facts$;

ALTER FUNCTION gpt02_stage.prepare_decision_facts(integer,text) OWNER TO gpt02_decision_function_owner;
SET LOCAL ROLE gpt02_decision_function_owner;
REVOKE ALL ON FUNCTION gpt02_stage.prepare_decision_facts(integer,text) FROM PUBLIC,anon,authenticated,service_role;
RESET ROLE;
-- Append-only decision evidence: one approval and at most one revocation per
-- request. Revocation never rewrites or deletes the original decision.
CREATE TABLE gpt02_stage.prepare_owner_decisions(
 id uuid PRIMARY KEY, request_id uuid NOT NULL, grant_id uuid NOT NULL,
 task_id integer NOT NULL CHECK(task_id>139), owner_subject text NOT NULL,
 claims_sha256 text NOT NULL CHECK(claims_sha256 ~ '^[a-f0-9]{64}$'),
 action text NOT NULL CHECK(action IN ('APPROVE_PREPARE_ONLY','REVOKE_PREPARE_ONLY')),
 google_verified_ms bigint NOT NULL, decided_ms bigint NOT NULL, expires_ms bigint NOT NULL,
 approval_id uuid REFERENCES gpt02_stage.prepare_owner_decisions(id),
 UNIQUE(request_id,action), UNIQUE(grant_id,action), UNIQUE(claims_sha256,action),
 CHECK(request_id<>grant_id AND google_verified_ms<=decided_ms AND decided_ms<expires_ms AND decided_ms-google_verified_ms<=600000),
 CHECK((action='APPROVE_PREPARE_ONLY' AND approval_id IS NULL) OR (action='REVOKE_PREPARE_ONLY' AND approval_id IS NOT NULL)));
-- One approval per task, even after an expired/revoked attempt. This is a
-- one-shot Task lifecycle: a second request must be independently dispositioned,
-- not silently mint a new grant after a lost signer response.
CREATE UNIQUE INDEX gpt02_one_owner_approval_per_task
 ON gpt02_stage.prepare_owner_decisions(task_id)
 WHERE action='APPROVE_PREPARE_ONLY';
ALTER TABLE gpt02_stage.prepare_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gpt02_stage.prepare_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON gpt02_stage.prepare_owner_decisions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON gpt02_stage.prepare_owner_decisions TO gpt02_decision_function_owner;
CREATE POLICY decision_read ON gpt02_stage.prepare_owner_decisions FOR SELECT TO gpt02_decision_function_owner USING(session_user IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader','dev_gpt02_prepare_issuer'));
-- Hosted grant ledger is created earlier in this same transaction; scope this policy to the new function owner only.
GRANT SELECT (request_id,grant_id) ON gpt02_stage.preparation_grants TO gpt02_decision_function_owner;
CREATE POLICY decision_issued_read ON gpt02_stage.preparation_grants FOR SELECT TO gpt02_decision_function_owner USING(session_user='dev_gpt02_decision_writer');
CREATE POLICY decision_insert ON gpt02_stage.prepare_owner_decisions FOR INSERT TO gpt02_decision_function_owner WITH CHECK(session_user='dev_gpt02_decision_writer');
CREATE FUNCTION gpt02_stage.prevent_prepare_decision_rewrite() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN RAISE EXCEPTION 'PREP_DECISION_APPEND_ONLY'; END $$;
REVOKE ALL ON FUNCTION gpt02_stage.prevent_prepare_decision_rewrite() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER decision_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON gpt02_stage.prepare_owner_decisions FOR EACH STATEMENT EXECUTE FUNCTION gpt02_stage.prevent_prepare_decision_rewrite();
CREATE FUNCTION gpt02_stage.record_prepare_owner_decision(p_claims text,p_action text,p_id uuid,p_google bigint,p_digest text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; f jsonb; nowms bigint; prev uuid; expiry bigint; task integer; req uuid; gid uuid; actor text;
BEGIN
 IF session_user<>'dev_gpt02_decision_writer' OR current_setting('transaction_isolation')<>'serializable' OR p_claims IS NULL OR length(p_claims)>4096 OR p_action IS NULL OR p_action NOT IN ('APPROVE_PREPARE_ONLY','REVOKE_PREPARE_ONLY') OR p_id IS NULL OR p_google IS NULL OR p_digest IS DISTINCT FROM encode(sha256(convert_to(p_claims,'UTF8')),'hex') THEN RAISE EXCEPTION 'PREP_DECISION_WRITE_DENIED'; END IF;
 c:=p_claims::jsonb; nowms:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF jsonb_typeof(c)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(c))<>15 OR NOT c ?& ARRAY['v','environment','project','purpose','companyId','taskId','picId','picAuditId','instructionSha256','ownerSubject','requestId','grantId','nonceDigest','issuedAtMs','expiresAtMs'] OR c->>'v' IS DISTINCT FROM '1' OR c->>'environment' IS DISTINCT FROM 'DEV' OR c->>'project' IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw' OR c->>'purpose' IS DISTINCT FROM 'prepare-only' OR c->>'companyId' IS DISTINCT FROM 'default' OR c->>'nonceDigest' !~ '^[a-f0-9]{64}$' OR c->>'requestId' !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' OR c->>'grantId' !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' THEN RAISE EXCEPTION 'PREP_DECISION_SCOPE_DENIED'; END IF;
 task:=(c->>'taskId')::integer; req:=(c->>'requestId')::uuid; gid:=(c->>'grantId')::uuid; actor:=c->>'ownerSubject'; expiry:=(c->>'expiresAtMs')::bigint;
 IF task IS NULL OR req IS NULL OR gid IS NULL OR req=gid OR actor IS NULL OR expiry IS NULL OR (c->>'issuedAtMs') IS NULL OR (c->>'issuedAtMs')::bigint>nowms OR expiry<=nowms OR expiry-(c->>'issuedAtMs')::bigint>180000 OR p_google>nowms OR nowms-p_google>600000 THEN RAISE EXCEPTION 'PREP_DECISION_WINDOW_DENIED'; END IF;
 f:=gpt02_stage.prepare_decision_facts(task,actor);
 IF f->>'picId' IS DISTINCT FROM c->>'picId' OR f->>'picAuditId' IS DISTINCT FROM c->>'picAuditId' OR f->>'status' IS DISTINCT FROM 'new_inquiry' OR f->>'source' IS DISTINCT FROM 'manual' OR f->>'existingExecutionCount' IS DISTINCT FROM '0' OR f->>'existingPreparationCount' IS DISTINCT FROM '0' OR length(btrim(f->>'title'))=0 OR f->>'title' ~* '^\s*AI Core bridge command' OR length(f->>'instruction') NOT BETWEEN 12 AND 2000 OR f->>'instruction' ~ '[[:cntrl:]]' OR f->>'instruction' ~* '^\s*(AI Core bridge command|bridge-command:)' OR f->>'instruction' ~* '\m(057d9f3[cd]|TASK167_LOCALCACHE_FINAL)\M' OR encode(sha256(convert_to(f->>'instruction','UTF8')),'hex') IS DISTINCT FROM c->>'instructionSha256' THEN RAISE EXCEPTION 'PREP_DECISION_FACTS_DENIED'; END IF;
 -- Revocation intentionally reuses the exact original canonical approval claims
 -- (same request/grant IDs, nonce and claims digest); only the fresh Google
 -- verification timestamp and decision event ID are new. This is a short-lived
 -- pre-issuance revocation window. A newly minted claims envelope cannot revoke
 -- this approval. Once a grant exists, use the grant lifecycle instead.
 IF p_action='REVOKE_PREPARE_ONLY' THEN
  SELECT id INTO prev FROM gpt02_stage.prepare_owner_decisions WHERE request_id=req AND grant_id=gid AND task_id=task AND owner_subject=actor AND claims_sha256=p_digest AND action='APPROVE_PREPARE_ONLY';
  IF prev IS NULL THEN RAISE EXCEPTION 'PREP_DECISION_APPROVAL_MISSING'; END IF;
  -- Once issued, use the reviewed grant relock/revocation lifecycle, not this pre-issuance event.
  IF EXISTS(SELECT 1 FROM gpt02_stage.preparation_grants WHERE request_id=req OR grant_id=gid) THEN RAISE EXCEPTION 'PREP_DECISION_ALREADY_ISSUED'; END IF;
 END IF;
 INSERT INTO gpt02_stage.prepare_owner_decisions VALUES(p_id,req,gid,task,actor,p_digest,p_action,p_google,nowms,expiry,prev);
 RETURN p_id;
END $$;
CREATE FUNCTION gpt02_stage.read_prepare_owner_decision(p_task integer,p_actor text,p_request uuid,p_grant uuid,p_digest text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d gpt02_stage.prepare_owner_decisions%ROWTYPE; f jsonb; nowms bigint;
BEGIN
 IF session_user NOT IN ('dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader') OR current_setting('transaction_isolation')<>'serializable' THEN RAISE EXCEPTION 'PREP_DECISION_READER_DENIED'; END IF;
 f:=gpt02_stage.prepare_decision_facts(p_task,p_actor);
 SELECT * INTO d FROM gpt02_stage.prepare_owner_decisions WHERE task_id=p_task AND owner_subject=p_actor AND request_id=p_request AND grant_id=p_grant AND claims_sha256=p_digest AND action='APPROVE_PREPARE_ONLY';
 nowms:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF d.id IS NULL OR d.expires_ms<=nowms OR nowms-d.google_verified_ms>600000 OR EXISTS(SELECT 1 FROM gpt02_stage.prepare_owner_decisions WHERE approval_id=d.id) THEN RAISE EXCEPTION 'PREP_DECISION_NOT_ACTIVE'; END IF;
 RETURN jsonb_build_object('decision',jsonb_build_object('decisionId',d.id,'decision',d.action,'environment','DEV','companyId','default','taskId',d.task_id,'ownerSubject',d.owner_subject,'claimsSha256',d.claims_sha256,'roleAtDecision','super_admin','authMethod','supabase_google_identity','googleVerifiedAtMs',d.google_verified_ms,'decidedAtMs',d.decided_ms,'expiresAtMs',d.expires_ms),'facts',f||jsonb_build_object('freshGoogleSuperAdmin',true));
END $$;
ALTER FUNCTION gpt02_stage.record_prepare_owner_decision(text,text,uuid,bigint,text) OWNER TO gpt02_decision_function_owner;
ALTER FUNCTION gpt02_stage.read_prepare_owner_decision(integer,text,uuid,uuid,text) OWNER TO gpt02_decision_function_owner;
SET LOCAL ROLE gpt02_decision_function_owner;
REVOKE ALL ON FUNCTION gpt02_stage.record_prepare_owner_decision(text,text,uuid,bigint,text),gpt02_stage.read_prepare_owner_decision(integer,text,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION gpt02_stage.record_prepare_owner_decision(text,text,uuid,bigint,text) TO dev_gpt02_decision_writer;
GRANT EXECUTE ON FUNCTION gpt02_stage.read_prepare_owner_decision(integer,text,uuid,uuid,text) TO dev_gpt02_decision_owner_reader,dev_gpt02_decision_issuer_reader;
RESET ROLE;
-- Atomic decision gate on the hosted Task #200 grant ledger. The
-- issuer transaction and decision event writer must both remain SERIALIZABLE.
-- Revocation reads the grant ledger and issuance reads the revocation predicate;
-- concurrent conflicting transactions must serialize or abort, never retry blindly.
CREATE FUNCTION gpt02_stage.require_active_prepare_decision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d gpt02_stage.prepare_owner_decisions%ROWTYPE; nowms bigint;
BEGIN
 IF session_user<>'dev_gpt02_prepare_issuer' OR current_setting('transaction_isolation')<>'serializable' THEN RAISE EXCEPTION 'PREP_DECISION_ISSUER_SCOPE'; END IF;
 SELECT * INTO d FROM gpt02_stage.prepare_owner_decisions WHERE request_id=NEW.request_id AND grant_id=NEW.grant_id AND task_id=NEW.task_id AND owner_subject=NEW.owner_subject AND claims_sha256=NEW.claims_sha256 AND action='APPROVE_PREPARE_ONLY';
 nowms:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF d.id IS NULL OR d.expires_ms<=nowms OR nowms-d.google_verified_ms>600000 OR d.expires_ms<>floor(extract(epoch FROM NEW.expires_at)*1000)::bigint OR EXISTS(SELECT 1 FROM gpt02_stage.prepare_owner_decisions WHERE approval_id=d.id) THEN RAISE EXCEPTION 'PREP_DECISION_ISSUANCE_DENIED'; END IF;
 RETURN NEW;
END $$;
ALTER FUNCTION gpt02_stage.require_active_prepare_decision() OWNER TO gpt02_decision_function_owner;
REVOKE CREATE ON SCHEMA gpt02_stage FROM gpt02_decision_function_owner;
SET LOCAL ROLE gpt02_decision_function_owner;
REVOKE ALL ON FUNCTION gpt02_stage.require_active_prepare_decision() FROM PUBLIC,anon,authenticated,service_role;
RESET ROLE;
-- The table owner creates the trigger. The function owner temporarily
-- grants EXECUTE to that table owner for this DDL statement, then revokes it.
-- This avoids assuming the hosted migration executor is a PostgreSQL superuser.
SET LOCAL ROLE gpt02_decision_function_owner;
GRANT EXECUTE ON FUNCTION gpt02_stage.require_active_prepare_decision() TO gpt02_core_prep_owner;
RESET ROLE;
SET LOCAL ROLE gpt02_core_prep_owner;
CREATE TRIGGER prep_decision_active_gate BEFORE INSERT ON gpt02_stage.preparation_grants FOR EACH ROW EXECUTE FUNCTION gpt02_stage.require_active_prepare_decision();
RESET ROLE;
SET LOCAL ROLE gpt02_decision_function_owner;
REVOKE EXECUTE ON FUNCTION gpt02_stage.require_active_prepare_decision() FROM gpt02_core_prep_owner;
RESET ROLE;
-- Hosted Task #200 wrapper; it remains preparation-only and returns dispatch_permitted=false.
-- Reuses the existing restricted Core preparation transaction; Task #190
-- wrapper and its catalog lease comment remain unchanged.
CREATE FUNCTION gpt02_stage.prepare_core_task200(
 p_company text,p_project text,p_repo text,p_branch text,p_instruction text
) RETURNS TABLE(core_task_id uuid,command_candidate_id uuid,attempt_id uuid,
 hub_execution_id uuid,created boolean,dispatch_permitted boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $task200$
DECLARE g record; result record; changed integer;
BEGIN
 IF session_user<>'gpt02_core_prep_login'
 OR p_company IS DISTINCT FROM 'default'
 OR p_project IS DISTINCT FROM 'GPT02 DEV coding lifecycle'
 OR p_repo IS DISTINCT FROM 'Travelintrips/Core-AI-Foundation'
 OR p_branch IS DISTINCT FROM 'develop'
 OR p_instruction IS NULL OR length(p_instruction) NOT BETWEEN 12 AND 2000
 OR p_instruction ~ '[[:cntrl:]]'
 OR p_instruction ~* '^\s*(AI Core bridge command|bridge-command:)'
 OR p_instruction ~* '\m(057d9f3[cd]|TASK167_LOCALCACHE_FINAL)\M'
 THEN RAISE EXCEPTION 'TASK200_PREPARATION_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 -- Exact task ID: this function can never prepare another task.
 PERFORM pg_advisory_xact_lock(hashtextextended('default:200',0));
 SELECT * INTO g FROM gpt02_stage.preparation_grants q
 WHERE q.company_id='default' AND q.task_id=200 AND q.state='issued'
 AND q.project_ref='xssrfshdrtdfupgqwfdw' AND q.purpose='prepare-only'
 AND q.issued_at<=clock_timestamp() AND q.expires_at>clock_timestamp()
 FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'TASK200_GRANT_NOT_ACTIVE' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname=session_user AND r.rolcanlogin
 AND r.rolconnlimit=1 AND r.rolvaliduntil>clock_timestamp()
 AND r.rolvaliduntil<=g.expires_at
 AND r.rolvaliduntil<=clock_timestamp()+interval '180 seconds'
 AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolinherit)
 AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid))
 THEN RAISE EXCEPTION 'TASK200_PREPARER_LEASE_DENIED' USING ERRCODE='42501'; END IF;
 IF g.instruction_sha256 IS DISTINCT FROM encode(sha256(convert_to(p_instruction,'UTF8')),'hex')
 OR NOT EXISTS(SELECT 1 FROM public.ai_tasks t WHERE t.id=200 AND t.company_id='default'
 AND t.status='new_inquiry' AND t.source='manual' AND t.assigned_to_id=g.pic_id
 AND t.description=p_instruction AND t.title IS NOT NULL AND length(btrim(t.title))>0
 AND t.title !~* '^\s*AI Core bridge command')
 OR NOT EXISTS(SELECT 1 FROM public.audit_logs a WHERE a.company_id='default'
 AND a.entity_id='200' AND a.action='gpt02_pic_assigned' AND a.id=g.pic_audit_id
 AND a.id=(SELECT max(b.id) FROM public.audit_logs b WHERE b.company_id='default'
 AND b.entity_id='200' AND b.action='gpt02_pic_assigned')
 AND a.after::jsonb->'actorIdentity'->>'id'=g.owner_subject
 AND a.after::jsonb->>'memberId'=g.pic_id::text
 AND a.after::jsonb->>'taskId'='200' AND a.after::jsonb->>'companyId'='default'
 AND a.after::jsonb->'operatorApprovalGranted'='false'::jsonb
 AND a.after::jsonb->'commandDispatched'='false'::jsonb)
 OR EXISTS(SELECT 1 FROM gpt02_stage.core_preparations p WHERE p.company_id='default' AND p.hub_task_id=200)
 OR EXISTS(SELECT 1 FROM public.ai_execution_jobs e WHERE e.company_id='default' AND e.task_id=200)
 THEN RAISE EXCEPTION 'TASK200_PERSISTED_FACTS_DENIED' USING ERRCODE='42501'; END IF;
 -- Existing internal function performs the same active PIC, latest audit,
 -- global Super Admin, idempotency and atomic Core/Hub preparation checks.
 SELECT * INTO STRICT result FROM gpt02_stage.prepare_core_task_v1_internal(
 'default',200,p_project,p_repo,p_branch,p_instruction);
 IF result.created IS DISTINCT FROM true OR result.dispatch_permitted IS DISTINCT FROM false
 OR NOT EXISTS(SELECT 1 FROM gpt02_stage.core_preparations p
 WHERE p.company_id='default' AND p.hub_task_id=200
 AND p.member_id=g.pic_id AND p.member_audit_id=g.pic_audit_id
 AND p.operator_subject=g.owner_subject AND p.core_task_id=result.core_task_id
 AND p.hub_execution_id=result.hub_execution_id
 AND p.command_candidate_id=result.command_candidate_id AND p.attempt_id=result.attempt_id)
 OR NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname=session_user AND r.rolcanlogin
 AND r.rolconnlimit=1 AND r.rolvaliduntil>clock_timestamp()
 AND r.rolvaliduntil<=g.expires_at)
 THEN RAISE EXCEPTION 'TASK200_PREPARATION_RESULT_DENIED' USING ERRCODE='42501'; END IF;
 UPDATE gpt02_stage.preparation_grants q SET state='consumed',closed_at=clock_timestamp(),
 core_task_id=result.core_task_id,hub_execution_id=result.hub_execution_id,
 command_candidate_id=result.command_candidate_id,attempt_id=result.attempt_id
 WHERE q.grant_id=g.grant_id AND q.state='issued' AND q.expires_at>clock_timestamp();
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>1 THEN RAISE EXCEPTION 'TASK200_GRANT_CONSUMPTION_FAILED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT result.core_task_id,result.command_candidate_id,result.attempt_id,
 result.hub_execution_id,true,false;
END
$task200$;
REVOKE ALL ON FUNCTION gpt02_stage.prepare_core_task200(text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gpt02_stage.prepare_core_task200(text,text,text,text,text) TO gpt02_core_prep_login;
COMMENT ON FUNCTION gpt02_stage.prepare_core_task200(text,text,text,text,text)
 IS 'GPT02 DEV Task 200 exact prepare-only grant v1';
RESET ROLE;
REVOKE gpt02_decision_function_owner,gpt02_prepare_issuer_owner FROM gpt02_core_prep_owner;
REVOKE gpt02_core_prep_owner FROM postgres;
-- Hosted postflight: roles stay NOLOGIN and ungrouped; both new ledgers force RLS;
-- all security-definer entry points have pinned search_path and no PUBLIC EXECUTE.
DO $hosted_postflight$ DECLARE bad integer; BEGIN
 IF EXISTS (
  SELECT 1 FROM pg_roles r
  WHERE r.rolname IN ('dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader',
   'dev_gpt02_decision_issuer_reader','gpt02_decision_function_owner',
   'dev_gpt02_prepare_issuer','gpt02_prepare_issuer_owner')
   AND (r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolbypassrls
    OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolconnlimit<>0
    OR EXISTS(SELECT 1 FROM pg_auth_members am WHERE am.member=r.oid))
 ) THEN RAISE EXCEPTION 'TASK200_HOSTED_ROLE_POSTFLIGHT_FAILED'; END IF;
 IF EXISTS (
  SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='gpt02_stage'
   AND c.relname IN ('preparation_grants','prepare_owner_decisions')
   AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)
 ) OR (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='gpt02_stage' AND c.relname IN ('preparation_grants','prepare_owner_decisions'))<>2
 THEN RAISE EXCEPTION 'TASK200_HOSTED_LEDGER_RLS_POSTFLIGHT_FAILED'; END IF;
 SELECT count(*) INTO bad
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='gpt02_stage'
  AND p.proname IN ('prepare_decision_facts','record_prepare_owner_decision',
   'read_prepare_owner_decision','require_active_prepare_decision',
   'prepare_issuer_facts','issue_prepare_evidence','prepare_core_task200')
  AND (NOT p.prosecdef OR NOT ('search_path=pg_catalog'=ANY(coalesce(p.proconfig,ARRAY[]::text[])))
   OR EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
     WHERE a.grantee=0 AND a.privilege_type='EXECUTE'));
 IF bad<>0 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='gpt02_stage' AND p.proname IN ('prepare_decision_facts',
    'record_prepare_owner_decision','read_prepare_owner_decision',
    'require_active_prepare_decision','prepare_issuer_facts','issue_prepare_evidence',
    'prepare_core_task200'))<>7
 THEN RAISE EXCEPTION 'TASK200_HOSTED_FUNCTION_POSTFLIGHT_FAILED'; END IF;
 IF to_regclass('gpt02_stage.core_preparations') IS NULL
  OR NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='gpt02_stage.core_preparations'::regclass)
 THEN RAISE EXCEPTION 'TASK200_HOSTED_CORE_PREPARATIONS_RLS_CHANGED'; END IF;
END $hosted_postflight$;
COMMIT;
