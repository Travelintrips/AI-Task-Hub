-- SOURCE CANDIDATE ONLY — CST-DEV Task #200, not auto-executable.
-- Requires independent review, exact-head approval and a closed preparer window.
-- Does not create roles, credentials, approvals, commands, nonce, lease or dispatch.
-- Apply only as gpt02_core_prep_owner after independently verifying ACL/owner
-- and the rollback candidate against the live hosted definition.
CREATE OR REPLACE FUNCTION gpt02_stage.prepare_core_task(
  p_company text,p_task integer,p_project text,p_repo text,
  p_branch text,p_instruction text
) RETURNS TABLE (
  core_task_id uuid,command_candidate_id uuid,attempt_id uuid,
  hub_execution_id uuid,created boolean,dispatch_permitted boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $task200_prepare_only$
DECLARE
  binding text;
BEGIN
  IF session_user <> 'gpt02_core_prep_login' OR
     p_task IS DISTINCT FROM 200 OR
     p_company IS DISTINCT FROM 'default' OR
     p_project IS DISTINCT FROM 'GPT02 DEV coding lifecycle' OR
     p_repo IS DISTINCT FROM 'Travelintrips/Core-AI-Foundation' OR
     p_branch IS DISTINCT FROM 'develop' OR
     p_instruction IS NULL OR length(p_instruction) <> 1000 OR
     p_instruction ~ '[[:cntrl:]]' OR
     pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_instruction,'UTF8')),'hex')
       <> 'e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218'
  THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TASK200_PREPARATION_SCOPE_DENIED';
  END IF;

  -- A catalog comment is the one-time task binding. It cannot be supplied by
  -- session GUCs or request arguments. A different request requires review.
  binding := pg_catalog.obj_description(
    'gpt02_stage.prepare_core_task(text,integer,text,text,text,text)'::pg_catalog.regprocedure,
    'pg_proc');
  IF binding IS DISTINCT FROM
    'GPT02 DEV prepare-only task 200 instruction sha256 e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218'
  THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TASK200_PREPARATION_BINDING_MISSING';
  END IF;

  -- Only a bounded one-time login window (<=180 seconds) is accepted.
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles r
    WHERE r.rolname=session_user AND r.rolcanlogin AND NOT r.rolinherit
      AND r.rolconnlimit=1 AND r.rolvaliduntil>pg_catalog.clock_timestamp()
      AND r.rolvaliduntil<=pg_catalog.clock_timestamp()+interval '180 seconds'
      AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR
               r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
  ) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TASK200_PREPARATION_LEASE_INACTIVE';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_company || ':' || p_task::text,0));

  IF NOT EXISTS (
    SELECT 1 FROM public.ai_tasks t
    WHERE t.id=200 AND t.company_id='default'
      AND t.status='new_inquiry' AND t.source='manual'
      AND t.description=p_instruction
      AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(t.description,'UTF8')),'hex')
        = 'e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218'
      AND t.title NOT ILIKE 'AI Core bridge command%'
      AND t.description NOT ILIKE 'AI Core bridge command%'
      AND t.description NOT ILIKE 'bridge-command:%'
  ) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='TASK200_INSTRUCTION_NOT_BOUND';
  END IF;

  RETURN QUERY SELECT *
    FROM gpt02_stage.prepare_core_task_v1_internal(
      p_company,p_task,p_project,p_repo,p_branch,p_instruction);
END;
$task200_prepare_only$;
