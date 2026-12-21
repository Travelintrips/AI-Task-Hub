-- Only new replacement-path regression; no historical test replay.
CREATE TEMP TABLE expected_history AS SELECT to_jsonb(r)-'superseded_at' old_reservation,to_jsonb(a) old_audit FROM job08_dev.reservation r JOIN job08_dev.renewal_audit a USING(job_id);
DO $$BEGIN
 IF (SELECT count(*) FROM job08_dev.reservation)<>1 OR NOT EXISTS(SELECT 1 FROM job08_dev.reservation WHERE superseded_at IS NULL) THEN RAISE EXCEPTION 'unexpected prestate'; END IF;
 IF has_function_privilege('job08_dev_hub_login','job08_dev.register(uuid,text,text,text,timestamptz)','EXECUTE') OR has_function_privilege('job08_dev_hub_login','job08_dev.renew_expired_196(uuid,text,text,text,timestamptz)','EXECUTE') OR NOT has_function_privilege('job08_dev_hub_login','job08_dev.register_replacement_196(uuid,text,text,text,timestamptz)','EXECUTE')
 OR has_function_privilege('job08_dev_worker_login','job08_dev.register_replacement_196(uuid,text,text,text,timestamptz)','EXECUTE')
 OR has_function_privilege('job08_dev_receiver_login','job08_dev.register_replacement_196(uuid,text,text,text,timestamptz)','EXECUTE')
 OR has_function_privilege('aicore_dev_runtime','job08_dev.register_replacement_196(uuid,text,text,text,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'replacement ACL'; END IF;
END$$;
-- A pre-existing admission must block replacement.
BEGIN;
INSERT INTO job08_dev.source_task(job_id,core_approver,core_release_sha,admission_ref) VALUES('a8faaa0d-a9ec-4425-b9eb-b222f2984061','core-owner:1',repeat('d',40),repeat('d',64));
SET SESSION AUTHORIZATION job08_dev_hub_login;
DO $$BEGIN
 BEGIN PERFORM job08_dev.register_replacement_196('433b9984-04c3-4adc-8f0f-80c058b11153',repeat('c',64),'github-owner:343134351:'||repeat('c',64),repeat('c',40),clock_timestamp()+interval '14 minutes');
 RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'JOB08 replacement: expired unadmitted%' THEN RAISE; END IF; END;
END$$;
RESET SESSION AUTHORIZATION;
ROLLBACK;
SET SESSION AUTHORIZATION job08_dev_hub_login;
DO $$BEGIN
 BEGIN PERFORM job08_dev.register_replacement_196('a8faaa0d-a9ec-4425-b9eb-b222f2984061',repeat('c',64),'github-owner:343134351:'||repeat('c',64),repeat('c',40),clock_timestamp()+interval '14 minutes');
 RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'JOB08 replacement: exact dedicated%' THEN RAISE; END IF; END;
 BEGIN PERFORM job08_dev.register_replacement_196('433b9984-04c3-4adc-8f0f-80c058b11153',repeat('c',64),'github-owner:343134351:'||repeat('c',64),repeat('c',40),clock_timestamp()+interval '16 minutes');
 RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'JOB08 replacement: expired unadmitted%' THEN RAISE; END IF; END;
END$$;
SELECT (job08_dev.register_replacement_196('433b9984-04c3-4adc-8f0f-80c058b11153',repeat('c',64),'github-owner:343134351:'||repeat('c',64),repeat('c',40),clock_timestamp()+interval '14 minutes')->>'source_state')='RESERVED' AS registered;
DO $$BEGIN
 IF job08_dev.read_singleton()->>'job_id'<>'433b9984-04c3-4adc-8f0f-80c058b11153' THEN RAISE EXCEPTION 'active identity'; END IF;
 BEGIN PERFORM job08_dev.register_replacement_196('433b9984-04c3-4adc-8f0f-80c058b11153',repeat('d',64),'github-owner:343134351:'||repeat('d',64),repeat('d',40),clock_timestamp()+interval '14 minutes');
 RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'JOB08 replacement: expired unadmitted%' THEN RAISE; END IF; END;
END$$;
RESET SESSION AUTHORIZATION;
DO $$DECLARE h bigint; BEGIN
 SELECT hub_task_id INTO STRICT h FROM job08_dev.reservation WHERE job_id='433b9984-04c3-4adc-8f0f-80c058b11153';
 IF h<=196 OR (SELECT count(*) FROM job08_dev.reservation)<>2 OR (SELECT count(*) FROM job08_dev.reservation WHERE superseded_at IS NULL)<>1
 OR NOT EXISTS(SELECT 1 FROM job08_dev.reservation r JOIN job08_dev.renewal_audit a USING(job_id),expected_history e WHERE r.job_id='a8faaa0d-a9ec-4425-b9eb-b222f2984061'
 AND r.superseded_at IS NOT NULL AND (to_jsonb(r)-'superseded_at')=e.old_reservation AND to_jsonb(a)=e.old_audit)
 THEN RAISE EXCEPTION 'history invariant'; END IF;
 BEGIN INSERT INTO public.ai_execution_jobs(company_id,task_id) VALUES('default',h);
 RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'JOB08: generic execution linkage denied%' THEN RAISE; END IF; END;
 BEGIN UPDATE public.ai_tasks SET status='completed' WHERE id=h;
 RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'JOB08: exact synthetic task is quarantined%' THEN RAISE; END IF; END;
END$$;
SET SESSION AUTHORIZATION aicore_dev_runtime;
DO $$BEGIN
 BEGIN PERFORM job08_dev.admit('a8faaa0d-a9ec-4425-b9eb-b222f2984061',repeat('b',64),'core-owner:1',repeat('d',40),repeat('d',64));
 RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'JOB08: reservation expired or superseded%' THEN RAISE; END IF; END;
 IF (job08_dev.admit('433b9984-04c3-4adc-8f0f-80c058b11153',repeat('c',64),'core-owner:1',repeat('d',40),repeat('d',64))->>'source_state')<>'ADMITTED' THEN RAISE EXCEPTION 'new admission'; END IF;
END$$;
RESET SESSION AUTHORIZATION;
DO $$BEGIN
 IF (SELECT count(*) FROM job08_dev.source_task)<>1 OR (SELECT count(*) FROM job08_dev.source_command WHERE state='ADMITTED' AND fence=0)<>1
 OR EXISTS(SELECT 1 FROM job08_dev.hub_ack) OR EXISTS(SELECT 1 FROM public.ai_execution_jobs) THEN RAISE EXCEPTION 'unexpected execution'; END IF;
END$$;
SELECT 'JOB08_REPLACEMENT_REGRESSION=PASS';
