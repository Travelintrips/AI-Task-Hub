-- Disposable PG17 only. Exact predicate is the same as reviewed route.
DO $$ BEGIN IF current_database()<>'job08_acl_disposable' THEN RAISE EXCEPTION 'disposable DB required'; END IF; END $$;
CREATE SCHEMA ai_task_bridge;
REVOKE ALL ON SCHEMA ai_task_bridge FROM PUBLIC;
CREATE TABLE ai_task_bridge.jobs(id bigint);
CREATE ROLE job08_acl_fixture NOLOGIN NOSUPERUSER NOCREATEROLE NOBYPASSRLS;
CREATE FUNCTION public.fixture_bridge_no_write() RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='ai_task_bridge' AND c.relname='jobs' AND c.relkind IN ('r','p')
        AND NOT pg_catalog.has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'));
$$;
SET ROLE job08_acl_fixture;
DO $$ BEGIN
  IF has_schema_privilege(current_user,'ai_task_bridge','USAGE') OR NOT public.fixture_bridge_no_write() THEN RAISE EXCEPTION 'isolated role guard failed'; END IF;
  BEGIN
    PERFORM has_table_privilege(current_user,'ai_task_bridge.jobs','INSERT,UPDATE,DELETE,TRUNCATE');
    RAISE EXCEPTION 'old name-based check unexpectedly resolved schema';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
GRANT INSERT ON ai_task_bridge.jobs TO job08_acl_fixture;
SET ROLE job08_acl_fixture;
DO $$ BEGIN IF public.fixture_bridge_no_write() THEN RAISE EXCEPTION 'write grant must block'; END IF; END $$;
RESET ROLE;
REVOKE INSERT ON ai_task_bridge.jobs FROM job08_acl_fixture;
ALTER TABLE ai_task_bridge.jobs RENAME TO jobs_missing;
SET ROLE job08_acl_fixture;
DO $$ BEGIN IF public.fixture_bridge_no_write() THEN RAISE EXCEPTION 'missing exact relation must block'; END IF; END $$;
RESET ROLE;
SELECT 'JOB08_PG17_BRIDGE_ACL_OID_PASS' AS result;
