-- LOCAL disposable fixture only, based on Core exact 5d6ed39a4e7fc531c74f12d6d36b56dbc82b5453
-- scripts/migrations/job08-onejob-DEV-only.sql and Hub #496 renewal migration.
-- Only the database identity guard is substituted here, never live migration.
DO $$BEGIN IF current_database()<>'job08_replacement_disposable' OR current_user<>'postgres' THEN RAISE EXCEPTION 'fixture identity'; END IF; END$$;
-- Disposable PostgreSQL service ONLY. This fixture does not model real Owner auth,
-- signed native SIGKILL attestation, or production integrations.
CREATE ROLE aicore_dev_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE TABLE public.ai_tasks (
  id serial PRIMARY KEY, company_id text NOT NULL DEFAULT 'default', task_number text,
  source text NOT NULL DEFAULT 'manual', title text NOT NULL, description text, category text,
  division text, priority text NOT NULL DEFAULT 'medium', status text NOT NULL DEFAULT 'new_inquiry',
  assigned_to text, assigned_to_id integer, assigned_role text, assigned_division text,
  assigned_vendor text, customer_id integer, customer_name text, customer_phone text,
  completed_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER SEQUENCE public.ai_tasks_id_seq RESTART WITH 196;
CREATE TABLE public.ai_execution_jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id text NOT NULL,task_id integer NOT NULL);

-- Candidate only: no application without reviewed DEV release and independently verified
-- project xssrfshdrtdfupgqwfdw. Database fingerprint below was read from that project.
-- Do not edit this check to fit a different instance; restore/clone requires new review.
BEGIN;
DO $guard$ BEGIN IF current_database()<>'job08_replacement_disposable' OR current_user<>'postgres' THEN RAISE EXCEPTION 'fixture identity'; END IF; END $guard$;

-- New roles intentionally NOLOGIN; no membership grants in this migration.
CREATE ROLE job08_dev_hub NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE job08_dev_receiver NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE job08_dev_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA job08_dev AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA job08_dev FROM PUBLIC;
GRANT USAGE ON SCHEMA job08_dev TO aicore_dev_runtime, job08_dev_worker, job08_dev_hub, job08_dev_receiver;

CREATE TABLE job08_dev.reservation (
  purpose text PRIMARY KEY CHECK (purpose='master483-job08-v1'),
  job_id uuid NOT NULL UNIQUE CHECK (job_id::text ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'),
  hub_task_id bigint NOT NULL UNIQUE CHECK (hub_task_id > 195),
  owner_approval_ref text NOT NULL CHECK (owner_approval_ref ~ '^[a-f0-9]{64}$'),
  hub_approver text NOT NULL CHECK (length(hub_approver) BETWEEN 1 AND 256),
  hub_release_sha text NOT NULL CHECK (hub_release_sha ~ '^[a-f0-9]{40}$'),
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approval_deadline timestamptz NOT NULL CHECK (approval_deadline > reserved_at AND approval_deadline <= reserved_at + interval '15 minutes')
);
CREATE TABLE job08_dev.source_task (
  job_id uuid PRIMARY KEY REFERENCES job08_dev.reservation(job_id),
  task_id uuid NOT NULL UNIQUE DEFAULT pg_catalog.gen_random_uuid(),
  core_approver text NOT NULL CHECK (length(core_approver) BETWEEN 1 AND 256),
  core_release_sha text NOT NULL CHECK (core_release_sha ~ '^[a-f0-9]{40}$'),
  admission_ref text NOT NULL UNIQUE CHECK (admission_ref ~ '^[a-f0-9]{64}$'),
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  manifest_a integer NOT NULL DEFAULT 53 CHECK (manifest_a=53),
  manifest_b integer NOT NULL DEFAULT 14 CHECK (manifest_b=14),
  manifest_result integer NOT NULL DEFAULT 67 CHECK (manifest_result=manifest_a+manifest_b AND manifest_result=67)
);
CREATE TABLE job08_dev.source_command (
  job_id uuid PRIMARY KEY REFERENCES job08_dev.source_task(job_id),
  command_id uuid NOT NULL UNIQUE DEFAULT pg_catalog.gen_random_uuid(),
  state text NOT NULL CHECK (state IN ('ADMITTED','A_RUNNING','A_CHECKPOINTED','B_RUNNING','COMPLETED')),
  fence bigint NOT NULL DEFAULT 0 CHECK (fence BETWEEN 0 AND 2),
  lease_until timestamptz,
  runner_a text, process_a text, pid_a integer,
  checkpoint_a integer CHECK (checkpoint_a=53), checkpoint_at timestamptz,
  runner_b text, process_b text, pid_b integer,
  exit_signal integer CHECK (exit_signal=9), exit_evidence_ref text CHECK (exit_evidence_ref ~ '^[a-f0-9]{64}$'), exit_attestation text CHECK (length(exit_attestation) BETWEEN 64 AND 8192),
  recovery_at timestamptz,
  result_id uuid UNIQUE, result_value integer CHECK (result_value=67), result_at timestamptz,
  CHECK ((pid_a IS NULL OR pid_a>1) AND (pid_b IS NULL OR pid_b>1)),
  CHECK ((state='ADMITTED' AND fence=0 AND lease_until IS NULL AND runner_a IS NULL)
    OR (state IN ('A_RUNNING','A_CHECKPOINTED') AND fence=1 AND lease_until IS NOT NULL AND runner_a IS NOT NULL AND process_a IS NOT NULL AND pid_a IS NOT NULL AND runner_b IS NULL)
    OR (state IN ('B_RUNNING','COMPLETED') AND fence=2 AND lease_until IS NOT NULL AND runner_a IS NOT NULL AND runner_b IS NOT NULL AND runner_a<>runner_b AND process_a IS NOT NULL AND process_b IS NOT NULL AND process_a<>process_b AND pid_a IS NOT NULL AND pid_b IS NOT NULL AND pid_a<>pid_b AND exit_signal=9 AND exit_evidence_ref IS NOT NULL AND exit_attestation IS NOT NULL AND recovery_at IS NOT NULL)),
  CHECK (state NOT IN ('A_CHECKPOINTED','B_RUNNING','COMPLETED') OR (checkpoint_a=53 AND checkpoint_at IS NOT NULL)),
  CHECK ((state='COMPLETED') = (result_id IS NOT NULL AND result_value IS NOT NULL AND result_at IS NOT NULL))
);
CREATE TABLE job08_dev.source_event (
  job_id uuid NOT NULL REFERENCES job08_dev.source_task(job_id),
  ordinal smallint NOT NULL,
  event_id uuid NOT NULL UNIQUE DEFAULT pg_catalog.gen_random_uuid(),
  kind text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  payload jsonb NOT NULL,
  PRIMARY KEY(job_id,ordinal),
  CHECK ((ordinal=1 AND kind='CORE_ADMITTED') OR (ordinal=2 AND kind='A_CLAIMED') OR
         (ordinal=3 AND kind='A_CHECKPOINTED') OR (ordinal=4 AND kind='B_RECOVERED') OR
         (ordinal=5 AND kind='B_COMPLETED'))
);
CREATE TABLE job08_dev.hub_ack (
  job_id uuid PRIMARY KEY REFERENCES job08_dev.reservation(job_id),
  receipt_id uuid NOT NULL UNIQUE DEFAULT pg_catalog.gen_random_uuid(),
  hub_task_id bigint NOT NULL UNIQUE CHECK (hub_task_id>195),
  result_id uuid NOT NULL UNIQUE REFERENCES job08_dev.source_command(result_id),
  source_snapshot_sha256 text NOT NULL CHECK (source_snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  acknowledged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ack_state text NOT NULL DEFAULT 'FINAL_ACK_PASS' CHECK (ack_state='FINAL_ACK_PASS')
);
-- Short-lived marker to distinguish our exact write from all ordinary ai_tasks
-- writes, including app code using its existing postgres connection. Superusers
-- can always override any database scheme; this is not a superuser sandbox.
CREATE TABLE job08_dev._hub_task_write (
  xid xid8 PRIMARY KEY,
  action text NOT NULL CHECK(action IN ('REGISTER','ACK')),
  hub_task_id bigint
);
ALTER TABLE job08_dev._hub_task_write ENABLE ROW LEVEL SECURITY;
-- All access is through explicitly granted functions, not direct table access. The
-- definer owns tables; FORCE RLS would deny the intentional function path.
ALTER TABLE job08_dev.reservation ENABLE ROW LEVEL SECURITY;
ALTER TABLE job08_dev.source_task ENABLE ROW LEVEL SECURITY;
ALTER TABLE job08_dev.source_command ENABLE ROW LEVEL SECURITY;
ALTER TABLE job08_dev.source_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE job08_dev.hub_ack ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA job08_dev FROM PUBLIC, aicore_dev_runtime, job08_dev_worker, job08_dev_hub, job08_dev_receiver;

CREATE FUNCTION job08_dev._task_marker(p_task_number text,p_title text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog
AS $$ SELECT coalesce(p_task_number='JOB08-M483-V1',false) OR coalesce(p_title='[INTERNAL-E2E] JOB-08 one-job master483-job08-v1 (CST-DEV / HOLD)',false); $$;

CREATE FUNCTION job08_dev._task_exact(h public.ai_tasks) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog
AS $$
  SELECT h.company_id='default' AND h.task_number='JOB08-M483-V1' AND h.source='manual'
      AND h.priority='medium'
      AND h.title='[INTERNAL-E2E] JOB-08 one-job master483-job08-v1 (CST-DEV / HOLD)'
      AND h.description='CST-DEV isolated one-job readiness · Master #483 · master483-job08-v1 · no generic execution'
      AND h.category IS NULL AND h.division IS NULL AND h.assigned_to IS NULL AND h.assigned_to_id IS NULL
      AND h.assigned_role IS NULL AND h.assigned_division IS NULL AND h.assigned_vendor IS NULL
      AND h.customer_id IS NULL AND h.customer_name IS NULL AND h.customer_phone IS NULL;
$$;

CREATE FUNCTION job08_dev._guard_ai_tasks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE old_mark boolean:=false; new_mark boolean:=false;
BEGIN
  IF TG_OP<>'INSERT' THEN
    old_mark := job08_dev._task_marker(OLD.task_number,OLD.title)
      OR EXISTS(SELECT 1 FROM job08_dev.reservation WHERE hub_task_id=OLD.id);
  END IF;
  IF TG_OP<>'DELETE' THEN
    new_mark := job08_dev._task_marker(NEW.task_number,NEW.title)
      OR EXISTS(SELECT 1 FROM job08_dev.reservation WHERE hub_task_id=NEW.id);
  END IF;
  IF NOT old_mark AND NOT new_mark THEN
    IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  IF TG_OP='INSERT' AND job08_dev._task_exact(NEW) IS TRUE AND NEW.status='new_inquiry'
     AND NEW.id>195 AND EXISTS(SELECT 1 FROM job08_dev._hub_task_write WHERE xid=pg_current_xact_id() AND action='REGISTER')
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND old_mark AND new_mark AND job08_dev._task_exact(NEW) IS TRUE
     AND OLD.status='new_inquiry' AND NEW.status='completed' AND NEW.completed_at IS NOT NULL
     AND (to_jsonb(OLD)-ARRAY['status','completed_at','updated_at'])=(to_jsonb(NEW)-ARRAY['status','completed_at','updated_at'])
     AND EXISTS(SELECT 1 FROM job08_dev._hub_task_write WHERE xid=pg_current_xact_id() AND action='ACK' AND hub_task_id=OLD.id)
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'JOB08: exact synthetic task is quarantined from generic writes';
END;
$$;
CREATE TRIGGER job08_dev_task_quarantine BEFORE INSERT OR UPDATE OR DELETE ON public.ai_tasks
FOR EACH ROW EXECUTE FUNCTION job08_dev._guard_ai_tasks();

CREATE FUNCTION job08_dev._guard_execution_jobs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM job08_dev.reservation WHERE hub_task_id=NEW.task_id)
   OR EXISTS(SELECT 1 FROM public.ai_tasks h WHERE h.id=NEW.task_id AND job08_dev._task_marker(h.task_number,h.title))
  THEN RAISE EXCEPTION 'JOB08: generic execution linkage denied'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER job08_dev_execution_quarantine BEFORE INSERT OR UPDATE OF task_id,company_id ON public.ai_execution_jobs
FOR EACH ROW EXECUTE FUNCTION job08_dev._guard_execution_jobs();

CREATE FUNCTION job08_dev._assert_task_schema() RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog
AS $$
BEGIN
  -- Actual DEV catalog verified zero pre-existing noninternal ai_tasks triggers.
  -- Fail closed if new side-effecting triggers or rules were introduced.
  LOCK TABLE public.ai_tasks IN ROW EXCLUSIVE MODE;
  IF EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.ai_tasks'::regclass AND NOT tgisinternal
     AND (tgname<>'job08_dev_task_quarantine' OR tgenabled<>'O'))
     OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.ai_tasks'::regclass AND NOT tgisinternal
         AND tgname='job08_dev_task_quarantine' AND tgenabled='O')
     OR EXISTS(SELECT 1 FROM pg_rewrite WHERE ev_class='public.ai_tasks'::regclass)
     THEN RAISE EXCEPTION 'JOB08: ai_tasks trigger/rule drift'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.ai_execution_jobs'::regclass AND NOT tgisinternal
     AND tgname='job08_dev_execution_quarantine' AND tgenabled='O')
     THEN RAISE EXCEPTION 'JOB08: execution quarantine missing'; END IF;
END;
$$;

CREATE FUNCTION job08_dev._snapshot(p_job_id uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SET search_path=pg_catalog SET TimeZone='UTC'
AS $$
  SELECT jsonb_build_object(
    'job_id',r.job_id,'purpose',r.purpose,'hub_task_id',r.hub_task_id,'approval_deadline',r.approval_deadline,
    'approver',r.hub_approver,'hub_approver',r.hub_approver,
    'hub_release_sha',r.hub_release_sha,'core_approver',t.core_approver,'core_release_sha',t.core_release_sha,
    'release_sha',t.core_release_sha,'task_id',t.task_id,'command_id',c.command_id,
    'source_state',coalesce(c.state,'RESERVED'),'manifest_a',53,'manifest_b',14,'manifest_result',67,
    'checkpoint_a',c.checkpoint_a,'checkpoint_at',c.checkpoint_at,
    'runner_a',c.runner_a,'process_a',c.process_a,'pid_a',c.pid_a,
    'runner_b',c.runner_b,'process_b',c.process_b,'pid_b',c.pid_b,'fence',c.fence,'lease_until',c.lease_until,
    'exit_signal',c.exit_signal,'exit_evidence_ref',c.exit_evidence_ref,'exit_attestation',c.exit_attestation,'recovery_at',c.recovery_at,
    'result_value',c.result_value,'result_id',c.result_id,'result_at',c.result_at,
    'source_events',coalesce((SELECT jsonb_agg(jsonb_build_object('ordinal',e.ordinal,'event_id',e.event_id,
        'kind',e.kind,'recorded_at',e.recorded_at,'payload',e.payload) ORDER BY e.ordinal)
        FROM job08_dev.source_event e WHERE e.job_id=r.job_id),'[]'::jsonb)
  )
  FROM job08_dev.reservation r LEFT JOIN job08_dev.source_task t USING(job_id)
  LEFT JOIN job08_dev.source_command c USING(job_id) WHERE r.job_id=p_job_id;
$$;

CREATE FUNCTION job08_dev.source_snapshot(p_job_id uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$ SELECT s.snap || jsonb_build_object('source_snapshot_sha256',encode(sha256(convert_to(s.snap::text,'UTF8')),'hex'),'db_now',clock_timestamp()) FROM (SELECT job08_dev._snapshot(p_job_id) AS snap) s; $$;

CREATE FUNCTION job08_dev.read_singleton() RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$ SELECT job08_dev.source_snapshot(r.job_id) || jsonb_build_object('owner_approval_ref',r.owner_approval_ref,'receipt',(SELECT to_jsonb(a) FROM job08_dev.hub_ack a WHERE a.job_id=r.job_id)) FROM job08_dev.reservation r WHERE purpose='master483-job08-v1'; $$;

CREATE FUNCTION job08_dev.reserve(p_job_id uuid,p_hub_task_id bigint,p_owner_approval_ref text,p_approver text,p_release_sha text,p_approval_deadline timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$
DECLARE r job08_dev.reservation%ROWTYPE;
BEGIN
  IF p_job_id IS NULL OR p_job_id::text !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    OR p_hub_task_id IS NULL OR p_hub_task_id<=195 OR p_approval_deadline IS NULL
    OR p_owner_approval_ref IS NULL OR p_owner_approval_ref !~ '^[a-f0-9]{64}$'
    OR p_approver IS NULL OR length(p_approver) NOT BETWEEN 1 AND 256
    OR p_release_sha IS NULL OR p_release_sha !~ '^[a-f0-9]{40}$'
    OR p_approval_deadline<=clock_timestamp() OR p_approval_deadline>clock_timestamp()+interval '15 minutes'
  THEN RAISE EXCEPTION 'JOB08: invalid bounded Owner reservation'; END IF;
  -- Validate exact new Hub source task, never use generic job tables or historical IDs.
  IF NOT EXISTS (SELECT 1 FROM public.ai_tasks h WHERE h.id=p_hub_task_id
       AND job08_dev._task_exact(h) IS TRUE AND h.status='new_inquiry')
  THEN RAISE EXCEPTION 'JOB08: exact new Hub task not found'; END IF;
  INSERT INTO job08_dev.reservation(purpose,job_id,hub_task_id,owner_approval_ref,hub_approver,hub_release_sha,approval_deadline)
    VALUES('master483-job08-v1',p_job_id,p_hub_task_id,p_owner_approval_ref,p_approver,p_release_sha,p_approval_deadline)
    ON CONFLICT (purpose) DO NOTHING;
  SELECT * INTO STRICT r FROM job08_dev.reservation WHERE purpose='master483-job08-v1' FOR UPDATE;
  IF (r.job_id,r.hub_task_id,r.owner_approval_ref,r.hub_approver,r.hub_release_sha,r.approval_deadline)
     IS DISTINCT FROM (p_job_id,p_hub_task_id,p_owner_approval_ref,p_approver,p_release_sha,p_approval_deadline)
  THEN RAISE EXCEPTION 'JOB08: singleton already reserved for different tuple'; END IF;
  RETURN job08_dev.source_snapshot(r.job_id) || jsonb_build_object('owner_approval_ref',r.owner_approval_ref);
END;
$$;

CREATE FUNCTION job08_dev.register(p_job_id uuid,p_owner_approval_ref text,p_approver text,p_release_sha text,p_approval_deadline timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$
DECLARE r job08_dev.reservation%ROWTYPE; h_id bigint;
BEGIN
  IF p_job_id IS NULL OR p_job_id::text !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    THEN RAISE EXCEPTION 'JOB08: preconfigured job UUIDv4 required'; END IF;
  PERFORM job08_dev._assert_task_schema();
  PERFORM pg_advisory_xact_lock(483,8);
  SELECT * INTO r FROM job08_dev.reservation WHERE purpose='master483-job08-v1';
  IF FOUND THEN
    IF (r.job_id,r.owner_approval_ref,r.hub_approver,r.hub_release_sha,r.approval_deadline)
       IS DISTINCT FROM (p_job_id,p_owner_approval_ref,p_approver,p_release_sha,p_approval_deadline)
       THEN RAISE EXCEPTION 'JOB08: singleton already bound'; END IF;
    RETURN job08_dev.read_singleton();
  END IF;
  IF EXISTS(SELECT 1 FROM public.ai_tasks h WHERE job08_dev._task_marker(h.task_number,h.title))
     THEN RAISE EXCEPTION 'JOB08: orphan or conflicting exact task marker'; END IF;
  INSERT INTO job08_dev._hub_task_write(xid,action) VALUES(pg_current_xact_id(),'REGISTER');
  INSERT INTO public.ai_tasks(company_id,task_number,source,title,description,priority,status)
  VALUES ('default','JOB08-M483-V1','manual','[INTERNAL-E2E] JOB-08 one-job master483-job08-v1 (CST-DEV / HOLD)',
      'CST-DEV isolated one-job readiness · Master #483 · master483-job08-v1 · no generic execution','medium','new_inquiry')
  RETURNING id INTO h_id;
  DELETE FROM job08_dev._hub_task_write WHERE xid=pg_current_xact_id();
  RETURN job08_dev.reserve(p_job_id,h_id,p_owner_approval_ref,p_approver,p_release_sha,p_approval_deadline);
END;
$$;

CREATE FUNCTION job08_dev._live(p_job_id uuid) RETURNS job08_dev.reservation
LANGUAGE plpgsql SET search_path=pg_catalog
AS $$
DECLARE r job08_dev.reservation%ROWTYPE;
BEGIN
  SELECT * INTO STRICT r FROM job08_dev.reservation WHERE job_id=p_job_id FOR UPDATE;
  IF r.approval_deadline<=clock_timestamp() THEN RAISE EXCEPTION 'JOB08: reservation expired'; END IF;
  RETURN r;
END;
$$;

CREATE FUNCTION job08_dev.admit(p_job_id uuid,p_owner_approval_ref text,p_approver text,p_release_sha text,p_admission_ref text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$
DECLARE r job08_dev.reservation%ROWTYPE; t job08_dev.source_task%ROWTYPE;
BEGIN
  r := job08_dev._live(p_job_id);
  IF p_owner_approval_ref IS DISTINCT FROM r.owner_approval_ref
    OR p_approver IS NULL OR length(p_approver) NOT BETWEEN 1 AND 256
    OR p_release_sha IS NULL OR p_release_sha !~ '^[a-f0-9]{40}$'
    OR p_admission_ref IS NULL OR p_admission_ref !~ '^[a-f0-9]{64}$'
    THEN RAISE EXCEPTION 'JOB08: invalid independent Core admission'; END IF;
  INSERT INTO job08_dev.source_task(job_id,core_approver,core_release_sha,admission_ref)
    VALUES(p_job_id,p_approver,p_release_sha,p_admission_ref) ON CONFLICT(job_id) DO NOTHING;
  SELECT * INTO STRICT t FROM job08_dev.source_task WHERE job_id=p_job_id;
  IF (t.core_approver,t.core_release_sha,t.admission_ref) IS DISTINCT FROM (p_approver,p_release_sha,p_admission_ref)
    THEN RAISE EXCEPTION 'JOB08: admission already bound'; END IF;
  INSERT INTO job08_dev.source_command(job_id,state) VALUES(p_job_id,'ADMITTED') ON CONFLICT(job_id) DO NOTHING;
  INSERT INTO job08_dev.source_event(job_id,ordinal,kind,payload) VALUES(p_job_id,1,'CORE_ADMITTED',
    jsonb_build_object('task_id',t.task_id,'core_release_sha',p_release_sha)) ON CONFLICT(job_id,ordinal) DO NOTHING;
  RETURN job08_dev.source_snapshot(p_job_id);
END;
$$;

CREATE FUNCTION job08_dev._validate_runner(p_runner_id text,p_process_id text,p_pid integer,p_lease_seconds integer) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog
AS $$
BEGIN
  IF p_runner_id IS NULL OR length(p_runner_id) NOT BETWEEN 1 AND 128
    OR p_process_id IS NULL OR length(p_process_id) NOT BETWEEN 1 AND 256
    OR p_pid IS NULL OR p_pid<=1 OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 5 AND 120
    THEN RAISE EXCEPTION 'JOB08: invalid runner identity or lease'; END IF;
END;
$$;

CREATE FUNCTION job08_dev.claim_a(p_job_id uuid,p_runner_id text,p_process_id text,p_pid integer,p_lease_seconds integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$
DECLARE r job08_dev.reservation%ROWTYPE; deadline timestamptz;
BEGIN
  PERFORM job08_dev._validate_runner(p_runner_id,p_process_id,p_pid,p_lease_seconds);
  r := job08_dev._live(p_job_id);
  deadline := clock_timestamp()+make_interval(secs=>p_lease_seconds);
  IF deadline>=r.approval_deadline THEN RAISE EXCEPTION 'JOB08: lease exceeds Owner deadline'; END IF;
  UPDATE job08_dev.source_command SET state='A_RUNNING',fence=1,runner_a=p_runner_id,process_a=p_process_id,pid_a=p_pid,lease_until=deadline
    WHERE job_id=p_job_id AND state='ADMITTED' AND fence=0;
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB08: A claim denied'; END IF;
  INSERT INTO job08_dev.source_event(job_id,ordinal,kind,payload) VALUES(p_job_id,2,'A_CLAIMED',
    jsonb_build_object('runner_id',p_runner_id,'process_id',p_process_id,'pid',p_pid,'fence',1,'lease_until',deadline));
  RETURN job08_dev.source_snapshot(p_job_id);
END;
$$;

CREATE FUNCTION job08_dev.checkpoint_a(p_job_id uuid,p_fence bigint,p_runner_id text,p_value integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$
BEGIN
  PERFORM job08_dev._live(p_job_id);
  IF p_value IS DISTINCT FROM 53 OR p_fence IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'JOB08: invalid A checkpoint'; END IF;
  UPDATE job08_dev.source_command SET state='A_CHECKPOINTED',checkpoint_a=53,checkpoint_at=clock_timestamp()
    WHERE job_id=p_job_id AND state='A_RUNNING' AND fence=p_fence AND runner_a=p_runner_id AND lease_until>clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB08: stale or duplicate A checkpoint'; END IF;
  INSERT INTO job08_dev.source_event(job_id,ordinal,kind,payload) VALUES(p_job_id,3,'A_CHECKPOINTED',
    jsonb_build_object('runner_id',p_runner_id,'fence',p_fence,'value',53));
  RETURN job08_dev.source_snapshot(p_job_id);
END;
$$;

CREATE FUNCTION job08_dev.recover_b(p_job_id uuid,p_runner_id text,p_process_id text,p_pid integer,p_lease_seconds integer,
  p_old_process_id text,p_old_pid integer,p_exit_signal integer,p_exit_evidence_ref text,p_exit_attestation text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$
DECLARE r job08_dev.reservation%ROWTYPE; deadline timestamptz; old_deadline timestamptz;
BEGIN
  PERFORM job08_dev._validate_runner(p_runner_id,p_process_id,p_pid,p_lease_seconds);
  r := job08_dev._live(p_job_id);
  IF p_exit_signal IS DISTINCT FROM 9 OR p_exit_evidence_ref IS NULL OR p_exit_evidence_ref !~ '^[a-f0-9]{64}$' OR p_exit_attestation IS NULL OR length(p_exit_attestation) NOT BETWEEN 64 AND 8192
    OR encode(sha256(convert_to(p_exit_attestation,'UTF8')),'hex') IS DISTINCT FROM p_exit_evidence_ref
    THEN RAISE EXCEPTION 'JOB08: actual SIGKILL evidence reference required'; END IF;
  deadline := clock_timestamp()+make_interval(secs=>p_lease_seconds);
  IF deadline>=r.approval_deadline THEN RAISE EXCEPTION 'JOB08: lease exceeds Owner deadline'; END IF;
  SELECT lease_until INTO old_deadline FROM job08_dev.source_command WHERE job_id=p_job_id AND state='A_CHECKPOINTED' FOR UPDATE;
  UPDATE job08_dev.source_command SET state='B_RUNNING',fence=2,runner_b=p_runner_id,process_b=p_process_id,pid_b=p_pid,
    lease_until=deadline,exit_signal=9,exit_evidence_ref=p_exit_evidence_ref,exit_attestation=p_exit_attestation,recovery_at=clock_timestamp()
    WHERE job_id=p_job_id AND state='A_CHECKPOINTED' AND fence=1 AND checkpoint_a=53
    AND process_a=p_old_process_id AND pid_a=p_old_pid AND pid_a<>p_pid AND runner_a<>p_runner_id AND process_a<>p_process_id
    AND lease_until<=clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB08: B recovery denied; require checkpoint, expired DB lease, and distinct runner/process'; END IF;
  INSERT INTO job08_dev.source_event(job_id,ordinal,kind,payload) VALUES(p_job_id,4,'B_RECOVERED',
    jsonb_build_object('runner_id',p_runner_id,'process_id',p_process_id,'pid',p_pid,'fence',2,'lease_until',deadline,
      'old_process_id',p_old_process_id,'old_pid',p_old_pid,'old_lease_until',old_deadline,'exit_signal',9,'exit_evidence_ref',p_exit_evidence_ref,'exit_attestation',p_exit_attestation));
  RETURN job08_dev.source_snapshot(p_job_id);
END;
$$;

CREATE FUNCTION job08_dev.complete_b(p_job_id uuid,p_fence bigint,p_runner_id text,p_value integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$
DECLARE result_uuid uuid:=pg_catalog.gen_random_uuid();
BEGIN
  PERFORM job08_dev._live(p_job_id);
  IF p_fence IS DISTINCT FROM 2 OR p_value IS DISTINCT FROM 67 THEN RAISE EXCEPTION 'JOB08: invalid B completion'; END IF;
  UPDATE job08_dev.source_command SET state='COMPLETED',result_id=result_uuid,result_value=67,result_at=clock_timestamp()
    WHERE job_id=p_job_id AND state='B_RUNNING' AND fence=p_fence AND runner_b=p_runner_id
      AND checkpoint_a=53 AND checkpoint_a+14=p_value AND lease_until>clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB08: stale or duplicate B completion'; END IF;
  INSERT INTO job08_dev.source_event(job_id,ordinal,kind,payload) VALUES(p_job_id,5,'B_COMPLETED',
    jsonb_build_object('runner_id',p_runner_id,'fence',p_fence,'result_id',result_uuid,'value',67));
  RETURN job08_dev.source_snapshot(p_job_id);
END;
$$;

-- Hub is an independent, authenticated caller. The SQL validates source persistence
-- and exact identity; it does NOT itself prove that referenced external OS evidence
-- is authentic. Hub/supervisor must independently verify the actual SIGKILL trace.
CREATE FUNCTION job08_dev.ack(p_job_id uuid,p_expected_hub_task_id bigint,p_expected_source_result_id uuid,p_expected_source_snapshot_sha256 text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$
DECLARE r job08_dev.reservation%ROWTYPE; c job08_dev.source_command%ROWTYPE; a job08_dev.hub_ack%ROWTYPE; digest text;
BEGIN
  PERFORM job08_dev._assert_task_schema();
  SELECT * INTO STRICT r FROM job08_dev.reservation WHERE job_id=p_job_id FOR UPDATE;
  IF r.hub_task_id IS DISTINCT FROM p_expected_hub_task_id THEN RAISE EXCEPTION 'JOB08: Hub task mismatch'; END IF;
  SELECT * INTO STRICT c FROM job08_dev.source_command WHERE job_id=p_job_id;
  IF c.state<>'COMPLETED' OR c.result_id IS DISTINCT FROM p_expected_source_result_id OR c.result_value<>67 OR c.checkpoint_a<>53
      OR c.fence<>2 OR c.exit_signal<>9 OR (SELECT count(*) FROM job08_dev.source_event WHERE job_id=p_job_id)<>5
    THEN RAISE EXCEPTION 'JOB08: independent source verification failed'; END IF;
  digest := encode(sha256(convert_to(job08_dev._snapshot(p_job_id)::text,'UTF8')),'hex');
  IF digest IS DISTINCT FROM p_expected_source_snapshot_sha256 THEN RAISE EXCEPTION 'JOB08: independent source digest mismatch'; END IF;
  SELECT * INTO a FROM job08_dev.hub_ack WHERE job_id=p_job_id;
  IF NOT FOUND THEN
    IF r.approval_deadline<=clock_timestamp() THEN RAISE EXCEPTION 'JOB08: Owner deadline expired before ACK'; END IF;
    INSERT INTO job08_dev._hub_task_write(xid,action,hub_task_id) VALUES(pg_current_xact_id(),'ACK',r.hub_task_id);
    UPDATE public.ai_tasks h SET status='completed',completed_at=clock_timestamp(),updated_at=clock_timestamp()
      WHERE h.id=r.hub_task_id AND h.status='new_inquiry' AND job08_dev._task_exact(h) IS TRUE;
    IF NOT FOUND THEN RAISE EXCEPTION 'JOB08: exact Hub task transition failed'; END IF;
    DELETE FROM job08_dev._hub_task_write WHERE xid=pg_current_xact_id();
    INSERT INTO job08_dev.hub_ack(job_id,hub_task_id,result_id,source_snapshot_sha256)
      VALUES(p_job_id,p_expected_hub_task_id,p_expected_source_result_id,digest) RETURNING * INTO a;
  END IF;
  IF (a.hub_task_id,a.result_id,a.source_snapshot_sha256) IS DISTINCT FROM (p_expected_hub_task_id,p_expected_source_result_id,digest)
    THEN RAISE EXCEPTION 'JOB08: ACK source changed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.ai_tasks h WHERE h.id=r.hub_task_id AND h.status='completed' AND h.completed_at IS NOT NULL AND job08_dev._task_exact(h) IS TRUE)
    THEN RAISE EXCEPTION 'JOB08: exact Hub task readback failed'; END IF;
  RETURN to_jsonb(a);
END;
$$;

CREATE FUNCTION job08_dev.read_receipt(p_job_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $$ SELECT to_jsonb(a) FROM job08_dev.hub_ack a WHERE a.job_id=p_job_id; $$;

-- Default PostgreSQL FUNCTION execute privilege includes PUBLIC: remove it
-- after all definitions, but before COMMIT. No direct table grants.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA job08_dev FROM PUBLIC, aicore_dev_runtime, job08_dev_worker, job08_dev_hub, job08_dev_receiver;
GRANT EXECUTE ON FUNCTION job08_dev.admit(uuid,text,text,text,text),job08_dev.source_snapshot(uuid) TO aicore_dev_runtime;
GRANT EXECUTE ON FUNCTION job08_dev.claim_a(uuid,text,text,integer,integer),job08_dev.checkpoint_a(uuid,bigint,text,integer),
  job08_dev.recover_b(uuid,text,text,integer,integer,text,integer,integer,text,text),
  job08_dev.complete_b(uuid,bigint,text,integer),job08_dev.source_snapshot(uuid) TO job08_dev_worker;
GRANT EXECUTE ON FUNCTION job08_dev.register(uuid,text,text,text,timestamptz),job08_dev.read_singleton() TO job08_dev_hub;
GRANT EXECUTE ON FUNCTION job08_dev.source_snapshot(uuid),job08_dev.ack(uuid,bigint,uuid,text),job08_dev.read_receipt(uuid) TO job08_dev_receiver;
COMMIT;

CREATE ROLE job08_dev_hub_login NOLOGIN IN ROLE job08_dev_hub;
CREATE ROLE job08_dev_worker_login NOLOGIN IN ROLE job08_dev_worker;
CREATE ROLE job08_dev_receiver_login NOLOGIN IN ROLE job08_dev_receiver;
-- CST-DEV only, source candidate. Apply only after exact reviewed renewal release
-- and backup/authority gate. No new task, restart, broad grants, or generic writes.
BEGIN;
DO $guard$ BEGIN IF current_database()<>'job08_replacement_disposable' OR current_user<>'postgres' THEN RAISE EXCEPTION 'fixture identity'; END IF; END $guard$;

CREATE TABLE job08_dev.renewal_audit (
 job_id uuid PRIMARY KEY REFERENCES job08_dev.reservation(job_id),
 hub_task_id bigint NOT NULL UNIQUE CHECK(hub_task_id=196),
 previous_reserved_at timestamptz NOT NULL,
 previous_deadline timestamptz NOT NULL,
 previous_approver text NOT NULL,
 previous_hub_release_sha text NOT NULL CHECK(previous_hub_release_sha ~ '^[a-f0-9]{40}$'),
 previous_ref_sha256 text NOT NULL CHECK(previous_ref_sha256 ~ '^[a-f0-9]{64}$'),
 renewed_at timestamptz NOT NULL,
 new_deadline timestamptz NOT NULL,
 new_approver text NOT NULL,
 new_hub_release_sha text NOT NULL CHECK(new_hub_release_sha ~ '^[a-f0-9]{40}$'),
 new_ref_sha256 text NOT NULL CHECK(new_ref_sha256 ~ '^[a-f0-9]{64}$'),
 CHECK(job_id='a8faaa0d-a9ec-4425-b9eb-b222f2984061'::uuid),
 CHECK(previous_reserved_at < previous_deadline AND previous_deadline <= renewed_at
   AND new_deadline > renewed_at AND new_deadline <= renewed_at + interval '10 minutes'),
 CHECK(previous_approver <> new_approver AND previous_hub_release_sha <> new_hub_release_sha AND previous_ref_sha256 <> new_ref_sha256)
);
ALTER TABLE job08_dev.renewal_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON job08_dev.renewal_audit FROM PUBLIC,aicore_dev_runtime,job08_dev_hub,job08_dev_worker,job08_dev_receiver;

CREATE FUNCTION job08_dev.renew_expired_196(p_job_id uuid,p_reference text,p_approver text,p_release_sha text,p_deadline timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC'
AS $renew$
DECLARE r job08_dev.reservation%ROWTYPE; t timestamptz;
BEGIN
 IF session_user <> 'job08_dev_hub_login'
 OR p_job_id IS DISTINCT FROM 'a8faaa0d-a9ec-4425-b9eb-b222f2984061'::uuid
 OR p_reference IS NULL OR p_reference !~ '^[a-f0-9]{64}$'
 OR p_approver IS NULL OR p_approver !~ '^github-owner:343134351:[a-f0-9]{64}$'
 OR p_release_sha IS NULL OR p_release_sha !~ '^[a-f0-9]{40}$'
 OR p_deadline IS NULL
 THEN RAISE EXCEPTION 'JOB08 renewal: exact dedicated lane required'; END IF;
 PERFORM job08_dev._assert_task_schema();
 PERFORM pg_advisory_xact_lock(483,8);
 SELECT * INTO STRICT r FROM job08_dev.reservation WHERE purpose='master483-job08-v1' FOR UPDATE;
 t:=clock_timestamp();
 IF r.job_id<>p_job_id OR r.hub_task_id<>196
 OR r.hub_approver<>'github-owner:343134351:aee1cbdd511834e48e47b508b146d3c29996e3cb4afccc0b8ef69a479e491a3e'
 OR r.hub_release_sha<>'80d664d09f103aa241cd68e6f447616d2b764abd'
 OR r.approval_deadline>t OR p_deadline<=t+interval '2 minutes' OR p_deadline>t+interval '10 minutes'
 OR p_reference=r.owner_approval_ref OR p_approver=r.hub_approver OR p_release_sha=r.hub_release_sha
 OR EXISTS(SELECT 1 FROM job08_dev.renewal_audit)
 OR EXISTS(SELECT 1 FROM job08_dev.source_task WHERE job_id=p_job_id)
 OR EXISTS(SELECT 1 FROM job08_dev.source_command WHERE job_id=p_job_id)
 OR EXISTS(SELECT 1 FROM job08_dev.source_event WHERE job_id=p_job_id)
 OR EXISTS(SELECT 1 FROM job08_dev.hub_ack WHERE job_id=p_job_id)
 OR EXISTS(SELECT 1 FROM public.ai_execution_jobs WHERE task_id=196)
 OR NOT EXISTS(SELECT 1 FROM public.ai_tasks h WHERE h.id=196 AND job08_dev._task_exact(h) IS TRUE AND h.status='new_inquiry')
 THEN RAISE EXCEPTION 'JOB08 renewal: expired unadmitted singleton required, no replay'; END IF;
 INSERT INTO job08_dev.renewal_audit(job_id,hub_task_id,previous_reserved_at,previous_deadline,previous_approver,
  previous_hub_release_sha,previous_ref_sha256,renewed_at,new_deadline,new_approver,new_hub_release_sha,new_ref_sha256)
 VALUES(r.job_id,r.hub_task_id,r.reserved_at,r.approval_deadline,r.hub_approver,r.hub_release_sha,
  encode(sha256(convert_to(r.owner_approval_ref,'UTF8')),'hex'),t,p_deadline,p_approver,p_release_sha,
  encode(sha256(convert_to(p_reference,'UTF8')),'hex'));
 UPDATE job08_dev.reservation SET owner_approval_ref=p_reference,hub_approver=p_approver,
  hub_release_sha=p_release_sha,reserved_at=t,approval_deadline=p_deadline WHERE job_id=p_job_id;
 RETURN job08_dev.read_singleton();
END;
$renew$;
REVOKE ALL ON FUNCTION job08_dev.renew_expired_196(uuid,text,text,text,timestamptz) FROM PUBLIC,aicore_dev_runtime,job08_dev_worker,job08_dev_receiver;
GRANT EXECUTE ON FUNCTION job08_dev.renew_expired_196(uuid,text,text,text,timestamptz) TO job08_dev_hub;
COMMIT;

-- Seed an expired unadmitted, once-renewed #196 on this disposable database.
SELECT job08_dev.register('a8faaa0d-a9ec-4425-b9eb-b222f2984061',repeat('a',64),'github-owner:343134351:aee1cbdd511834e48e47b508b146d3c29996e3cb4afccc0b8ef69a479e491a3e','80d664d09f103aa241cd68e6f447616d2b764abd',clock_timestamp()+interval '5 minutes') IS NOT NULL AS fixture_registered;
DO $$DECLARE t timestamptz:=clock_timestamp(); BEGIN
 UPDATE job08_dev.reservation SET reserved_at=t-interval '30 minutes',approval_deadline=t-interval '20 minutes' WHERE job_id='a8faaa0d-a9ec-4425-b9eb-b222f2984061';
 INSERT INTO job08_dev.renewal_audit(job_id,hub_task_id,previous_reserved_at,previous_deadline,previous_approver,previous_hub_release_sha,previous_ref_sha256,
 renewed_at,new_deadline,new_approver,new_hub_release_sha,new_ref_sha256)
 VALUES('a8faaa0d-a9ec-4425-b9eb-b222f2984061',196,t-interval '30 minutes',t-interval '20 minutes','github-owner:343134351:aee1cbdd511834e48e47b508b146d3c29996e3cb4afccc0b8ef69a479e491a3e','80d664d09f103aa241cd68e6f447616d2b764abd',
 encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'),t-interval '15 minutes',t-interval '5 minutes',
 'github-owner:343134351:699da4674c07d8bbe26f76f293f70a7f45cb2c0523a2bc5cbb2146c0e0cc18e9','584a0491d5f0785dd4dd214c95a29400e2533686',encode(sha256(convert_to(repeat('b',64),'UTF8')),'hex'));
 UPDATE job08_dev.reservation SET owner_approval_ref=repeat('b',64),hub_approver='github-owner:343134351:699da4674c07d8bbe26f76f293f70a7f45cb2c0523a2bc5cbb2146c0e0cc18e9',
 hub_release_sha='584a0491d5f0785dd4dd214c95a29400e2533686',reserved_at=t-interval '15 minutes',approval_deadline=t-interval '5 minutes' WHERE job_id='a8faaa0d-a9ec-4425-b9eb-b222f2984061';
END$$;
