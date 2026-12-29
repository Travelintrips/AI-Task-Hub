-- CST-DEV only, source candidate. Apply only after exact reviewed renewal release
-- and backup/authority gate. No new task, restart, broad grants, or generic writes.
BEGIN;
DO $guard$
BEGIN
 IF current_database() <> 'postgres'
 OR (SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()) <> 5
 OR (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) IS DISTINCT FROM '7637214177080662943'
 OR current_user <> 'postgres'
 OR (SELECT count(*) FROM pg_catalog.pg_roles WHERE rolname IN ('job08_dev_hub_login','job08_dev_worker_login','job08_dev_receiver_login') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls) <> 3
 THEN RAISE EXCEPTION 'JOB08 renewal: DEV identity or closed-role gate'; END IF;
END;
$guard$;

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
