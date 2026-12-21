-- CST-DEV only. One reviewed replacement for expired, unadmitted #196.
-- Preserve both reservation and renewal audit; no broad table access.
BEGIN;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR (SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database())<>5
 OR (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) IS DISTINCT FROM '7637214177080662943'
 OR current_user<>'postgres'
 OR (SELECT count(*) FROM pg_catalog.pg_roles WHERE rolname IN ('job08_dev_hub_login','job08_dev_worker_login','job08_dev_receiver_login') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)<>3
 THEN RAISE EXCEPTION 'JOB08 replacement: DEV identity or closed-role gate'; END IF;
END;
$guard$;
LOCK TABLE job08_dev.reservation IN ACCESS EXCLUSIVE MODE;
DO $pre$
BEGIN
 IF (SELECT count(*) FROM job08_dev.reservation)<>1 OR NOT EXISTS(
  SELECT 1 FROM job08_dev.reservation r JOIN job08_dev.renewal_audit a USING(job_id)
  WHERE r.job_id='a8faaa0d-a9ec-4425-b9eb-b222f2984061'::uuid AND r.hub_task_id=196 AND r.purpose='master483-job08-v1'
  AND r.hub_approver='github-owner:343134351:699da4674c07d8bbe26f76f293f70a7f45cb2c0523a2bc5cbb2146c0e0cc18e9' AND r.hub_release_sha='584a0491d5f0785dd4dd214c95a29400e2533686'
  AND r.approval_deadline<=clock_timestamp() AND a.new_deadline=r.approval_deadline
  AND a.new_approver=r.hub_approver AND a.new_hub_release_sha=r.hub_release_sha
  AND a.new_ref_sha256=encode(sha256(convert_to(r.owner_approval_ref,'UTF8')),'hex'))
 OR EXISTS(SELECT 1 FROM job08_dev.source_task)
 OR EXISTS(SELECT 1 FROM job08_dev.source_command)
 OR EXISTS(SELECT 1 FROM job08_dev.source_event)
 OR EXISTS(SELECT 1 FROM job08_dev.hub_ack)
 OR EXISTS(SELECT 1 FROM public.ai_execution_jobs WHERE task_id=196)
 THEN RAISE EXCEPTION 'JOB08 replacement: exact expired precondition'; END IF;
END;
$pre$;

ALTER TABLE job08_dev.reservation ADD COLUMN superseded_at timestamptz;
ALTER TABLE job08_dev.reservation DROP CONSTRAINT reservation_pkey;
ALTER TABLE job08_dev.reservation ADD CONSTRAINT reservation_pkey PRIMARY KEY(purpose,job_id),
 ADD CONSTRAINT reservation_replacement_scope CHECK (
 (job_id='a8faaa0d-a9ec-4425-b9eb-b222f2984061'::uuid AND hub_task_id=196 AND (superseded_at IS NULL OR superseded_at>=approval_deadline))
 OR (job_id='433b9984-04c3-4adc-8f0f-80c058b11153'::uuid AND hub_task_id>196 AND superseded_at IS NULL));
CREATE UNIQUE INDEX reservation_one_active ON job08_dev.reservation(purpose) WHERE superseded_at IS NULL;

CREATE OR REPLACE FUNCTION job08_dev._task_marker(p_task_number text,p_title text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(p_task_number IN ('JOB08-M483-V1','JOB08-M483-V1-R1'),false)
 OR coalesce(p_title='[INTERNAL-E2E] JOB-08 one-job master483-job08-v1 (CST-DEV / HOLD)',false);
$$;
CREATE OR REPLACE FUNCTION job08_dev._task_exact(h public.ai_tasks) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT h.company_id='default' AND h.task_number IN ('JOB08-M483-V1','JOB08-M483-V1-R1') AND h.source='manual'
 AND h.priority='medium' AND h.title='[INTERNAL-E2E] JOB-08 one-job master483-job08-v1 (CST-DEV / HOLD)'
 AND h.description='CST-DEV isolated one-job readiness · Master #483 · master483-job08-v1 · no generic execution'
 AND h.category IS NULL AND h.division IS NULL AND h.assigned_to IS NULL AND h.assigned_to_id IS NULL
 AND h.assigned_role IS NULL AND h.assigned_division IS NULL AND h.assigned_vendor IS NULL
 AND h.customer_id IS NULL AND h.customer_name IS NULL AND h.customer_phone IS NULL;
$$;
CREATE OR REPLACE FUNCTION job08_dev._live(p_job_id uuid) RETURNS job08_dev.reservation
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r job08_dev.reservation%ROWTYPE;
BEGIN
 SELECT * INTO STRICT r FROM job08_dev.reservation WHERE job_id=p_job_id FOR UPDATE;
 IF r.superseded_at IS NOT NULL OR r.approval_deadline<=clock_timestamp()
 THEN RAISE EXCEPTION 'JOB08: reservation expired or superseded'; END IF;
 RETURN r;
END;
$$;
CREATE OR REPLACE FUNCTION job08_dev.read_singleton() RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC' AS $$
 SELECT job08_dev.source_snapshot(r.job_id) || jsonb_build_object('owner_approval_ref',r.owner_approval_ref,
 'receipt',(SELECT to_jsonb(a) FROM job08_dev.hub_ack a WHERE a.job_id=r.job_id))
 FROM job08_dev.reservation r WHERE purpose='master483-job08-v1' AND superseded_at IS NULL;
$$;
-- Original registration and renewal can never run again.
REVOKE EXECUTE ON FUNCTION job08_dev.register(uuid,text,text,text,timestamptz),
 job08_dev.renew_expired_196(uuid,text,text,text,timestamptz) FROM job08_dev_hub,job08_dev_hub_login,PUBLIC;
CREATE FUNCTION job08_dev.register_replacement_196(p_job_id uuid,p_reference text,p_approver text,p_release_sha text,p_deadline timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET TimeZone='UTC' AS $replace$
DECLARE r job08_dev.reservation%ROWTYPE; t timestamptz; h_id bigint;
BEGIN
 IF session_user<>'job08_dev_hub_login' OR p_job_id IS DISTINCT FROM '433b9984-04c3-4adc-8f0f-80c058b11153'::uuid
 OR p_reference IS NULL OR p_reference !~ '^[a-f0-9]{64}$'
 OR p_approver IS NULL OR p_approver !~ '^github-owner:343134351:[a-f0-9]{64}$'
 OR p_release_sha IS NULL OR p_release_sha !~ '^[a-f0-9]{40}$' OR p_deadline IS NULL
 THEN RAISE EXCEPTION 'JOB08 replacement: exact dedicated lane'; END IF;
 PERFORM job08_dev._assert_task_schema();
 PERFORM pg_advisory_xact_lock(483,8);
 SELECT * INTO STRICT r FROM job08_dev.reservation WHERE job_id='a8faaa0d-a9ec-4425-b9eb-b222f2984061'::uuid FOR UPDATE;
 t:=clock_timestamp();
 IF (SELECT count(*) FROM job08_dev.reservation)<>1 OR r.superseded_at IS NOT NULL OR r.hub_task_id<>196
 OR r.approval_deadline>t OR p_deadline<=t+interval '2 minutes' OR p_deadline>t+interval '15 minutes'
 OR r.hub_approver<>'github-owner:343134351:699da4674c07d8bbe26f76f293f70a7f45cb2c0523a2bc5cbb2146c0e0cc18e9' OR r.hub_release_sha<>'584a0491d5f0785dd4dd214c95a29400e2533686'
 OR p_reference=r.owner_approval_ref OR p_approver=r.hub_approver OR p_release_sha=r.hub_release_sha
 OR NOT EXISTS(SELECT 1 FROM job08_dev.renewal_audit a WHERE a.job_id=r.job_id AND a.hub_task_id=196
  AND a.new_deadline=r.approval_deadline AND a.new_approver=r.hub_approver AND a.new_hub_release_sha=r.hub_release_sha
  AND a.new_ref_sha256=encode(sha256(convert_to(r.owner_approval_ref,'UTF8')),'hex'))
 OR EXISTS(SELECT 1 FROM job08_dev.source_task) OR EXISTS(SELECT 1 FROM job08_dev.source_command)
 OR EXISTS(SELECT 1 FROM job08_dev.source_event) OR EXISTS(SELECT 1 FROM job08_dev.hub_ack)
 OR EXISTS(SELECT 1 FROM public.ai_execution_jobs WHERE task_id=196)
 OR NOT EXISTS(SELECT 1 FROM public.ai_tasks h WHERE h.id=196 AND h.task_number='JOB08-M483-V1' AND job08_dev._task_exact(h) IS TRUE AND h.status='new_inquiry')
 OR EXISTS(SELECT 1 FROM public.ai_tasks h WHERE h.id<>196 AND job08_dev._task_marker(h.task_number,h.title))
 THEN RAISE EXCEPTION 'JOB08 replacement: expired unadmitted singleton required, no replay'; END IF;
 INSERT INTO job08_dev._hub_task_write(xid,action) VALUES(pg_current_xact_id(),'REGISTER');
 INSERT INTO public.ai_tasks(company_id,task_number,source,title,description,priority,status)
 VALUES('default','JOB08-M483-V1-R1','manual','[INTERNAL-E2E] JOB-08 one-job master483-job08-v1 (CST-DEV / HOLD)',
 'CST-DEV isolated one-job readiness · Master #483 · master483-job08-v1 · no generic execution','medium','new_inquiry')
 RETURNING id INTO h_id;
 IF h_id<=196 THEN RAISE EXCEPTION 'JOB08 replacement: new Hub task required'; END IF;
 DELETE FROM job08_dev._hub_task_write WHERE xid=pg_current_xact_id();
 UPDATE job08_dev.reservation SET superseded_at=t WHERE job_id=r.job_id AND superseded_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'JOB08 replacement: concurrent change'; END IF;
 INSERT INTO job08_dev.reservation(purpose,job_id,hub_task_id,owner_approval_ref,hub_approver,hub_release_sha,reserved_at,approval_deadline)
 VALUES('master483-job08-v1',p_job_id,h_id,p_reference,p_approver,p_release_sha,t,p_deadline);
 RETURN job08_dev.read_singleton();
END;
$replace$;
REVOKE ALL ON FUNCTION job08_dev.register_replacement_196(uuid,text,text,text,timestamptz) FROM PUBLIC,aicore_dev_runtime,job08_dev_worker,job08_dev_receiver;
GRANT EXECUTE ON FUNCTION job08_dev.register_replacement_196(uuid,text,text,text,timestamptz) TO job08_dev_hub;
COMMIT;
