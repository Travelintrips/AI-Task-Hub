-- Only before a refresh reservation or consumption exists. Never erase history.
BEGIN;
SET LOCAL search_path=pg_catalog;
DO $guard$
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'refresh rollback: admin PG17 required'; END IF;
 IF (current_database()='b00106_refresh_qa' AND current_setting('cst.b00106_refresh_fixture',true)='DISPOSABLE_ONLY' AND inet_server_addr() IS NULL) IS NOT TRUE
 AND (current_database()='postgres' AND (SELECT system_identifier::text FROM pg_control_system())='7637214177080662943' AND current_setting('cst.verified_supabase_project_ref',true)='xssrfshdrtdfupgqwfdw' AND current_setting('cst.b00106_refresh_review',true)='EXPLICIT_CSTDEV_ROLLBACK_REVIEWED') IS NOT TRUE
 THEN RAISE EXCEPTION 'refresh rollback: exact DEV gate'; END IF;
END $guard$;
LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.b00106_replacement_refresh_consumption IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM ai_task_bridge.b00106_replacement_refresh_consumption)
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE event_id='b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819')
 THEN RAISE EXCEPTION 'refresh rollback prohibited after reservation'; END IF;
END $$;
DROP TRIGGER b00106_refresh_event_match ON ai_task_bridge.job_events;
DROP TABLE ai_task_bridge.b00106_replacement_refresh_consumption;
DROP FUNCTION ai_task_bridge.b00106_refresh_immutable();
DROP FUNCTION ai_task_bridge.b00106_refresh_match();
DO $observer_restore$ BEGIN IF current_database()='postgres' THEN EXECUTE format('ALTER ROLE %I VALID UNTIL %L','ai_task_b00106_observer_dev','2026-12-20 10:18:08.507771+00'::timestamptz); END IF; END $observer_restore$;
COMMIT;
