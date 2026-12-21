-- Disposable fixture only, no production or CST credentials.
DO $$BEGIN IF current_database()<>'job08_renewal_disposable' OR current_user<>'postgres' THEN RAISE EXCEPTION 'fixture guard'; END IF; END$$;
CREATE ROLE aicore_dev_runtime NOLOGIN;
CREATE ROLE job08_dev_hub NOLOGIN;
CREATE ROLE job08_dev_worker NOLOGIN;
CREATE ROLE job08_dev_receiver NOLOGIN;
CREATE ROLE job08_dev_hub_login NOLOGIN IN ROLE job08_dev_hub;
CREATE ROLE job08_dev_worker_login NOLOGIN IN ROLE job08_dev_worker;
CREATE ROLE job08_dev_receiver_login NOLOGIN IN ROLE job08_dev_receiver;
CREATE SCHEMA job08_dev;
REVOKE ALL ON SCHEMA job08_dev FROM PUBLIC;
GRANT USAGE ON SCHEMA job08_dev TO job08_dev_hub,job08_dev_worker,job08_dev_receiver,aicore_dev_runtime;
CREATE TABLE public.ai_tasks(id bigint PRIMARY KEY,status text NOT NULL,task_number text NOT NULL);
CREATE TABLE public.ai_execution_jobs(task_id bigint);
CREATE TABLE job08_dev.reservation(purpose text PRIMARY KEY,job_id uuid UNIQUE NOT NULL,hub_task_id bigint UNIQUE NOT NULL,
 owner_approval_ref text NOT NULL,hub_approver text NOT NULL,hub_release_sha text NOT NULL,reserved_at timestamptz NOT NULL,approval_deadline timestamptz NOT NULL);
CREATE TABLE job08_dev.source_task(job_id uuid PRIMARY KEY);
CREATE TABLE job08_dev.source_command(job_id uuid PRIMARY KEY);
CREATE TABLE job08_dev.source_event(job_id uuid PRIMARY KEY);
CREATE TABLE job08_dev.hub_ack(job_id uuid PRIMARY KEY);
CREATE FUNCTION job08_dev._assert_task_schema() RETURNS void LANGUAGE plpgsql AS $$BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.ai_tasks WHERE id=196) THEN RAISE EXCEPTION 'fixture task absent'; END IF;
END$$;
CREATE FUNCTION job08_dev._task_exact(h public.ai_tasks) RETURNS boolean LANGUAGE sql AS $$SELECT h.task_number='JOB08-M483-V1'$$;
CREATE FUNCTION job08_dev.read_singleton() RETURNS jsonb LANGUAGE sql AS $$SELECT to_jsonb(r) FROM job08_dev.reservation r$$;
INSERT INTO public.ai_tasks VALUES(196,'new_inquiry','JOB08-M483-V1');
INSERT INTO job08_dev.reservation VALUES('master483-job08-v1','a8faaa0d-a9ec-4425-b9eb-b222f2984061',196,repeat('a',64),
 'github-owner:343134351:aee1cbdd511834e48e47b508b146d3c29996e3cb4afccc0b8ef69a479e491a3e',
 '80d664d09f103aa241cd68e6f447616d2b764abd',clock_timestamp()-interval '12 minutes',clock_timestamp()-interval '2 minutes');
