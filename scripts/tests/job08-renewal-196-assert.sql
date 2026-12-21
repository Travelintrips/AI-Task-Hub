\set ON_ERROR_STOP on
-- The guard mechanism in the candidate is separately checked; actual exact SQL body runs here.
CREATE FUNCTION public.try_renew(ref text, release text, deadline timestamptz) RETURNS jsonb LANGUAGE sql AS $$
 SELECT job08_dev.renew_expired_196('a8faaa0d-a9ec-4425-b9eb-b222f2984061',ref,'github-owner:343134351:'||repeat('b',64),release,deadline)
$$;
REVOKE ALL ON FUNCTION public.try_renew(text,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.try_renew(text,text,timestamptz) TO job08_dev_hub,job08_dev_worker;
SET SESSION AUTHORIZATION job08_dev_worker_login;
DO $$BEGIN
 IF has_function_privilege(current_user,'job08_dev.renew_expired_196(uuid,text,text,text,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'worker renewal privilege'; END IF;
END$$;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION job08_dev_hub_login;
DO $$BEGIN
 IF has_table_privilege(current_user,'job08_dev.renewal_audit','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') THEN RAISE EXCEPTION 'audit access leaked'; END IF;
 BEGIN PERFORM public.try_renew(repeat('a',64),repeat('c',40),clock_timestamp()+interval '9 min'); RAISE EXCEPTION 'old ref accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'JOB08 renewal:%' THEN RAISE; END IF; END;
 BEGIN PERFORM public.try_renew(repeat('b',64),repeat('c',40),clock_timestamp()+interval '11 min'); RAISE EXCEPTION 'long deadline accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'JOB08 renewal:%' THEN RAISE; END IF; END;
END$$;
RESET SESSION AUTHORIZATION;
INSERT INTO job08_dev.source_task VALUES('a8faaa0d-a9ec-4425-b9eb-b222f2984061');
SET SESSION AUTHORIZATION job08_dev_hub_login;
DO $$BEGIN
 BEGIN PERFORM public.try_renew(repeat('b',64),repeat('c',40),clock_timestamp()+interval '9 min'); RAISE EXCEPTION 'admitted task renewed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'JOB08 renewal:%' THEN RAISE; END IF; END;
END$$;
RESET SESSION AUTHORIZATION;
DELETE FROM job08_dev.source_task;
INSERT INTO public.ai_execution_jobs VALUES(196);
SET SESSION AUTHORIZATION job08_dev_hub_login;
DO $$BEGIN
 BEGIN PERFORM public.try_renew(repeat('b',64),repeat('c',40),clock_timestamp()+interval '9 min'); RAISE EXCEPTION 'generic execution found but renewed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'JOB08 renewal:%' THEN RAISE; END IF; END;
END$$;
RESET SESSION AUTHORIZATION;
DELETE FROM public.ai_execution_jobs;
SET SESSION AUTHORIZATION job08_dev_hub_login;
DO $$DECLARE r jsonb; BEGIN
 r:=public.try_renew(repeat('b',64),repeat('c',40),clock_timestamp()+interval '9 min');
 IF r->>'job_id'<>'a8faaa0d-a9ec-4425-b9eb-b222f2984061' OR (r->>'hub_task_id')::bigint<>196 OR r->>'owner_approval_ref'<>repeat('b',64) THEN RAISE EXCEPTION 'same job not renewed'; END IF;
 BEGIN PERFORM public.try_renew(repeat('d',64),repeat('e',40),clock_timestamp()+interval '9 min'); RAISE EXCEPTION 'repeat accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'JOB08 renewal:%' THEN RAISE; END IF; END;
END$$;
RESET SESSION AUTHORIZATION;
DO $$BEGIN
 IF (SELECT count(*) FROM job08_dev.reservation)<>1 OR (SELECT count(*) FROM public.ai_tasks)<>1 OR (SELECT count(*) FROM job08_dev.renewal_audit)<>1
 OR EXISTS(SELECT 1 FROM job08_dev.source_task) OR EXISTS(SELECT 1 FROM job08_dev.source_command) OR EXISTS(SELECT 1 FROM job08_dev.hub_ack)
 OR NOT EXISTS(SELECT 1 FROM job08_dev.renewal_audit WHERE previous_ref_sha256=encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex') AND new_ref_sha256=encode(sha256(convert_to(repeat('b',64),'UTF8')),'hex'))
 THEN RAISE EXCEPTION 'renewal audit or singleton mismatch'; END IF;
END$$;
SELECT 'JOB08_RENEWAL_DISPOSABLE_PASS' AS result;
