-- REVIEW CANDIDATE ONLY. No automatic migration, credential or live authority.
-- Restrict the existing observer to the fixed original batch, predecessor,
-- parent, and deterministic successor identity. No new roles or functions.
-- Existing outbox callers retain their previously granted table scope.
BEGIN;
SET LOCAL lock_timeout='2500ms';
SET LOCAL statement_timeout='20s';
DO $gate$
DECLARE p record; r record;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR NOT (
  (current_database()='postgres' AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
   AND current_setting('cst.verified_supabase_project_ref',true)='xssrfshdrtdfupgqwfdw'
   AND current_setting('cst.b00106_successor_observer_approval',true)='EXPLICIT_REVIEWED_CST_DEV_SUCCESSOR_OBSERVER_ONCE')
  OR (current_database()='b00106_successor_registry_qa' AND
   current_setting('cst.b00106_successor_observer_fixture',true)='DISPOSABLE_ONLY')
 ) IS TRUE THEN RAISE EXCEPTION 'SUCCESSOR_OBSERVER_EXPLICIT_GATE_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev'
 AND rolcanlogin AND NOT(rolsuper OR rolbypassrls OR rolinherit OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles member_role ON member_role.oid=m.member WHERE member_role.rolname='ai_task_b00106_observer_dev')
 OR has_schema_privilege('ai_task_b00106_observer_dev','public','CREATE')
 OR has_schema_privilege('ai_task_b00106_observer_dev','ai_task_bridge','CREATE')
 THEN RAISE EXCEPTION 'SUCCESSOR_OBSERVER_ROLE_DRIFT'; END IF;
 FOR p IN SELECT * FROM (VALUES
  ('public','autonomous_batches','b00106_observer_batch','((id = ''cca69bba-0582-474b-aec8-1c478afbf09e''::uuid) AND (company_id = ''default''::text))'),
  ('public','autonomous_batch_jobs','b00106_observer_batch_job','((batch_id = ''cca69bba-0582-474b-aec8-1c478afbf09e''::uuid) AND (job_key = ''B001-06''::text))'),
  ('ai_task_bridge','jobs','b00106_observer_bridge','((id = ''978fd789-c82f-487a-8a6c-ba5039f0bf5c''::uuid) AND (source = ''OPENCLAW''::text) AND (external_id = ''batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06''::text))'),
  ('ai_task_bridge','job_events','b00106_observer_events','(job_id = ''978fd789-c82f-487a-8a6c-ba5039f0bf5c''::uuid)')
 ) v(sch,tab,policy,expr)
 LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_policies q WHERE q.schemaname=p.sch AND q.tablename=p.tab
    AND q.policyname=p.policy AND q.cmd='SELECT' AND q.permissive='PERMISSIVE'
    AND q.roles=ARRAY['ai_task_b00106_observer_dev'::name] AND q.qual=p.expr)
  OR (SELECT count(*) FROM pg_policies q WHERE q.schemaname=p.sch AND q.tablename=p.tab
      AND ('ai_task_b00106_observer_dev'::name=ANY(q.roles) OR 'public'::name=ANY(q.roles)))<>1
  THEN RAISE EXCEPTION 'SUCCESSOR_OBSERVER_OLD_POLICY_DRIFT'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_class c WHERE c.oid IN
 ('public.autonomous_batches'::regclass,'public.autonomous_batch_jobs'::regclass,
 'ai_task_bridge.jobs'::regclass,'ai_task_bridge.job_events'::regclass,'ai_task_bridge.sessions'::regclass)
 AND c.relrowsecurity AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname='postgres'))<>5
 OR NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid='public.autonomous_batch_dispatch_outbox'::regclass
 AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname='postgres'))
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='autonomous_batch_dispatch_outbox')
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='ai_task_bridge' AND tablename='sessions'
 AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles)))
 THEN RAISE EXCEPTION 'SUCCESSOR_OBSERVER_RLS_BASELINE_DRIFT'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c WHERE c.oid IN
 ('public.autonomous_batches'::regclass,'public.autonomous_batch_jobs'::regclass,
 'ai_task_bridge.jobs'::regclass,'ai_task_bridge.job_events'::regclass,'ai_task_bridge.sessions'::regclass,'public.autonomous_batch_dispatch_outbox'::regclass)
 AND (has_any_column_privilege('ai_task_b00106_observer_dev',c.oid,'INSERT,UPDATE,REFERENCES')
 OR has_table_privilege('ai_task_b00106_observer_dev',c.oid,'DELETE,TRUNCATE,TRIGGER')))
 OR has_any_column_privilege('ai_task_b00106_observer_dev','ai_task_bridge.sessions','SELECT')
 OR has_any_column_privilege('ai_task_b00106_observer_dev','public.autonomous_batch_dispatch_outbox','SELECT')
 THEN RAISE EXCEPTION 'SUCCESSOR_OBSERVER_EXCESS_PRIVILEGES'; END IF;
 IF current_setting('server_version_num')::int>=170000 THEN
  IF EXISTS(SELECT 1 FROM pg_class c WHERE c.oid IN
   ('public.autonomous_batches'::regclass,'public.autonomous_batch_jobs'::regclass,
    'ai_task_bridge.jobs'::regclass,'ai_task_bridge.job_events'::regclass,
    'ai_task_bridge.sessions'::regclass,'public.autonomous_batch_dispatch_outbox'::regclass)
   AND has_table_privilege('ai_task_b00106_observer_dev',c.oid,'MAINTAIN'))
  THEN RAISE EXCEPTION 'SUCCESSOR_OBSERVER_MAINTAIN_DENIED'; END IF;
 END IF;
 -- Outbox presently has no RLS. Do not silently change its behavior for
 -- an unreviewed principal. Preserve the already granted core/builtin
 -- read/write scopes and roles that inherit them; no PUBLIC policy.
 FOR r IN SELECT * FROM pg_roles WHERE NOT rolsuper AND NOT rolbypassrls
 LOOP
  IF (has_any_column_privilege(r.oid,'public.autonomous_batch_dispatch_outbox','SELECT,INSERT,UPDATE,REFERENCES')
    OR has_table_privilege(r.oid,'public.autonomous_batch_dispatch_outbox','DELETE'))
    AND NOT (pg_has_role(r.oid,'aicore_dev_runtime','USAGE')
      OR pg_has_role(r.oid,'pg_read_all_data','USAGE') OR pg_has_role(r.oid,'pg_write_all_data','USAGE'))
  THEN RAISE EXCEPTION 'SUCCESSOR_OUTBOX_UNREVIEWED_EXISTING_ROLE'; END IF;
 END LOOP;
END $gate$;
-- Preserve existing access to original four relations. The restrictive
-- guard remains effective even if another permissive observer policy exists.
CREATE POLICY b00106_successor_batch_job_read ON public.autonomous_batch_jobs
 FOR SELECT TO ai_task_b00106_observer_dev USING (batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND job_key IN ('B001-05','B001-06'));
CREATE POLICY b00106_successor_batch_job_guard ON public.autonomous_batch_jobs
 AS RESTRICTIVE FOR SELECT TO ai_task_b00106_observer_dev USING (batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND job_key IN ('B001-05','B001-06'));
CREATE POLICY b00106_successor_bridge_read ON ai_task_bridge.jobs
 FOR SELECT TO ai_task_b00106_observer_dev USING (source='OPENCLAW' AND ((id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06') OR (id='11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05') OR (id NOT IN ('978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid,'11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid,'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid) AND idempotency_key='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c' AND external_id='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'||id::text)));
CREATE POLICY b00106_successor_bridge_guard ON ai_task_bridge.jobs
 AS RESTRICTIVE FOR SELECT TO ai_task_b00106_observer_dev USING (source='OPENCLAW' AND ((id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06') OR (id='11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05') OR (id NOT IN ('978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid,'11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid,'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid) AND idempotency_key='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c' AND external_id='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'||id::text)));
CREATE POLICY b00106_successor_events_read ON ai_task_bridge.job_events
 FOR SELECT TO ai_task_b00106_observer_dev USING (EXISTS(SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_events.job_id AND j.source='OPENCLAW' AND ((j.id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND j.external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06') OR (j.id='11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid AND j.external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05') OR (j.id NOT IN ('978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid,'11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid,'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid) AND j.idempotency_key='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c' AND j.external_id='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'||j.id::text))));
CREATE POLICY b00106_successor_events_guard ON ai_task_bridge.job_events
 AS RESTRICTIVE FOR SELECT TO ai_task_b00106_observer_dev USING (EXISTS(SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_events.job_id AND j.source='OPENCLAW' AND ((j.id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND j.external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06') OR (j.id='11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid AND j.external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05') OR (j.id NOT IN ('978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid,'11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid,'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid) AND j.idempotency_key='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c' AND j.external_id='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'||j.id::text))));
CREATE POLICY b00106_successor_sessions_read ON ai_task_bridge.sessions
 FOR SELECT TO ai_task_b00106_observer_dev USING (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
CREATE POLICY b00106_successor_sessions_guard ON ai_task_bridge.sessions
 AS RESTRICTIVE FOR SELECT TO ai_task_b00106_observer_dev USING (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
CREATE POLICY b00106_successor_outbox_read ON public.autonomous_batch_dispatch_outbox
 FOR SELECT TO ai_task_b00106_observer_dev USING (batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND job_key IN ('B001-05','B001-06'));
CREATE POLICY b00106_successor_outbox_guard ON public.autonomous_batch_dispatch_outbox
 AS RESTRICTIVE FOR SELECT TO ai_task_b00106_observer_dev USING (batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND job_key IN ('B001-05','B001-06'));
-- Existing single-batch policy remains unchanged, and gains a restrictive guard.
CREATE POLICY b00106_successor_batch_guard ON public.autonomous_batches
 AS RESTRICTIVE FOR SELECT TO ai_task_b00106_observer_dev
 USING(id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND company_id='default');
GRANT SELECT(job_id,last_seen_at) ON ai_task_bridge.sessions TO ai_task_b00106_observer_dev;
GRANT SELECT(batch_id,job_key,status) ON public.autonomous_batch_dispatch_outbox TO ai_task_b00106_observer_dev;
CREATE POLICY b00106_outbox_keep_core ON public.autonomous_batch_dispatch_outbox
 FOR ALL TO aicore_dev_runtime USING(true) WITH CHECK(true);
CREATE POLICY b00106_outbox_keep_read_all ON public.autonomous_batch_dispatch_outbox
 FOR SELECT TO pg_read_all_data USING(true);
CREATE POLICY b00106_outbox_keep_write_all ON public.autonomous_batch_dispatch_outbox
 FOR ALL TO pg_write_all_data USING(true) WITH CHECK(true);
ALTER TABLE public.autonomous_batch_dispatch_outbox ENABLE ROW LEVEL SECURITY;
-- No write, table-wide SELECT, credential, role or schema grant to observer.
COMMIT;
