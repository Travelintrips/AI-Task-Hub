INSERT INTO public.autonomous_batches(id,company_id,label) VALUES('cca69bba-0582-474b-aec8-1c478afbf09e','default','fixture batch'),('11111111-1111-4111-8111-111111111111','foreign','foreign batch');
INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title,status) VALUES('cca69bba-0582-474b-aec8-1c478afbf09e','B001-07','fixture pending','PENDING'),('11111111-1111-4111-8111-111111111111','B001-07','foreign','PENDING');
INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status) VALUES
('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','OPENCLAW','b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','fixture generation','BLOCKED'),
('11111111-1111-4111-8111-111111111112','OPENCLAW','foreign:job','foreign:key','unrelated','BLOCKED'),
('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','OPENCLAW','b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819','fixture R11','FAILED');
INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) VALUES('dd5bcc43-1613-4a6d-96af-26b0cd7c6f92','fixture-g3-event','JOB_CREATED','fixture'),('11111111-1111-4111-8111-111111111112','fixture-foreign-event','JOB_CREATED','fixture'),('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','fixture-r11-event','JOB_CREATED','fixture');
INSERT INTO ai_task_bridge.sessions(source,session_id,state,job_id) VALUES('OPENCLAW','fixture-g3','IDLE','dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'),('OPENCLAW','fixture-foreign','IDLE','11111111-1111-4111-8111-111111111112');
SET ROLE ai_task_b00106_observer_dev;
DO $$ BEGIN
 IF (SELECT count(*) FROM ai_task_bridge.jobs)<>2 OR (SELECT count(*) FROM ai_task_bridge.job_events)<>2 OR
 (SELECT count(job_id) FROM ai_task_bridge.sessions)<>1 OR
 (SELECT count(*) FROM public.autonomous_batch_jobs WHERE job_key='B001-07')<>1
 THEN RAISE EXCEPTION 'G3 observer scope mismatch'; END IF;
 IF has_table_privilege(current_user,'ai_task_bridge.jobs','INSERT,UPDATE,DELETE,TRUNCATE') OR has_table_privilege(current_user,'ai_task_bridge.job_events','INSERT,UPDATE,DELETE,TRUNCATE') OR
 has_table_privilege(current_user,'ai_task_bridge.sessions','SELECT') OR has_table_privilege(current_user,'public.autonomous_batch_jobs','INSERT,UPDATE,DELETE,TRUNCATE') THEN RAISE EXCEPTION 'G3 privilege drift'; END IF;
END $$;
RESET ROLE;
SELECT 'PASS G3 exact registry observer visibility, R11 preserved, foreign hidden, no new write privileges' AS result;
-- Another actual registry row deliberately collides by generation key only:
-- expose it for collision denial, but do not show its unrelated events.
DELETE FROM ai_task_bridge.sessions WHERE job_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92';
DELETE FROM ai_task_bridge.job_events WHERE job_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92';
DELETE FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92';
INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status) VALUES('11111111-1111-4111-8111-111111111113','OPENCLAW','fixture:collision','b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','collision','BLOCKED');
INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) VALUES('11111111-1111-4111-8111-111111111113','fixture-collision-unrelated-event','JOB_CREATED','fixture');
SET ROLE ai_task_b00106_observer_dev;
DO $$ BEGIN
 IF (SELECT count(*) FROM ai_task_bridge.jobs WHERE idempotency_key='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')<>1
 OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE event_id='fixture-collision-unrelated-event')
 THEN RAISE EXCEPTION 'G3 collision visibility or privacy'; END IF;
END $$;
RESET ROLE;
SELECT 'PASS foreign-key collision visible, unrelated events hidden' AS result;
SELECT count(*) AS n,encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') AS sha256
 FROM pg_catalog.pg_policies WHERE schemaname||'.'||tablename=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox']) AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
