#!/usr/bin/env python3
"""Disposable PG17 fixture; synthetic tables/internal function, no live access."""
import importlib.util, pathlib, subprocess, time, uuid, re, hashlib
HERE=pathlib.Path(__file__).resolve().parent
import render
NAME='task200-relock-fixture-'+uuid.uuid4().hex[:12]
def run(args,**kw): return subprocess.run(args,text=True,capture_output=True,**kw)
def sql(s,fail=None):
    p=run(['docker','exec','-i',NAME,'psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U','postgres'],input=s)
    if fail: assert p.returncode!=0 and fail in p.stderr,(p.stdout,p.stderr)
    else: assert p.returncode==0,(p.stdout,p.stderr)
    return p.stdout.strip()
def wrapper(s): return re.search(r'CREATE OR REPLACE FUNCTION .*?\n\$function\$',s,re.S).group(0)+'\n'
old=wrapper((render.WRAPPER/'rollback.sql.in').read_text())
new=wrapper((render.WRAPPER/'apply.sql.in').read_text())
oldguard=render.checked('relock-baseline.sql.in',render.OLD_GUARD)
newguard=render.checked('relock-candidate.sql.in',render.NEW_GUARD)
apply=render.pair(True); reverse=render.pair(False)
assert apply.count('BEGIN;')==1 and apply.count('COMMIT;')==1
assert reverse.count('BEGIN;')==1 and reverse.count('COMMIT;')==1
assert 'TASK200_PAIR_AUDIT_OR_TASK_DRIFT' in apply and 'TASK200_PAIR_AUDIT_OR_TASK_DRIFT' not in reverse
p=run(['docker','image','inspect','postgres:17-alpine']);assert p.returncode==0
p=run(['docker','run','--pull=never','--network','none','--memory','512m','-d','--name',NAME,'-e','POSTGRES_PASSWORD=synthetic-only','postgres:17-alpine']);assert p.returncode==0,p.stderr
try:
    for _ in range(60):
        p=run(['docker','exec',NAME,'psql','-X','-U','postgres','-Atqc','SELECT 1'])
        logs=run(['docker','logs',NAME])
        if p.returncode==0 and 'PostgreSQL init process complete' in logs.stdout+logs.stderr:break
        time.sleep(1)
    else:raise RuntimeError('fixture not ready')
    sql("""CREATE ROLE gpt02_core_prep_owner NOLOGIN NOINHERIT;
CREATE ROLE gpt02_core_prep_login NOLOGIN NOINHERIT CONNECTION LIMIT 0 VALID UNTIL '2000-01-01';
CREATE ROLE dev_gpt02_relock_catalog_auditor NOLOGIN NOINHERIT;
CREATE SCHEMA gpt02_stage AUTHORIZATION gpt02_core_prep_owner;
CREATE SCHEMA gpt02_private;
CREATE SCHEMA ai_platform;
CREATE SCHEMA gpt02_guard;
GRANT USAGE ON SCHEMA gpt02_guard TO dev_gpt02_relock_catalog_auditor;
GRANT USAGE ON SCHEMA gpt02_stage TO gpt02_core_prep_login;
CREATE TABLE public.ai_tasks(id integer, company_id text,source text,status text,assigned_to_id integer,description text);
CREATE TABLE public.audit_logs(id integer,company_id text,entity_id text,action text,after jsonb);
CREATE TABLE public.ai_execution_jobs(task_id integer,company_id text);
CREATE TABLE gpt02_stage.core_preparations(hub_task_id integer,company_id text);
CREATE TABLE public.team_members(id integer);
CREATE TABLE public.users(id integer);
CREATE TABLE ai_platform.ai_coding_tasks(id integer);
CREATE TABLE ai_platform.ai_coding_runs(id integer);
CREATE TABLE ai_platform.ai_coding_bridge_commands(id integer);
ALTER TABLE public.ai_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_execution_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE gpt02_stage.core_preparations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.ai_coding_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.ai_coding_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.ai_coding_bridge_commands ENABLE ROW LEVEL SECURITY;
SET ROLE gpt02_core_prep_owner;
CREATE FUNCTION gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text)
RETURNS TABLE(core_task_id uuid,command_candidate_id uuid,attempt_id uuid,hub_execution_id uuid,created boolean,dispatch_permitted boolean)
LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog' AS $$ SELECT NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,true,false $$;
REVOKE ALL ON FUNCTION gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text) FROM PUBLIC;
"""+old+""";
REVOKE ALL ON FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) TO gpt02_core_prep_login;
COMMENT ON FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) IS 'GPT02 DEV prepare-only task 190';
RESET ROLE;
"""+oldguard+""";
REVOKE ALL ON FUNCTION gpt02_guard.relock_task183_preparer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gpt02_guard.relock_task183_preparer() TO dev_gpt02_relock_catalog_auditor;""")
    # Actual source pair must deny missing audit before touching either definition.
    sql(apply,'TASK200_PAIR_AUDIT_OR_TASK_DRIFT')
    assert sql("SELECT encode(sha256(convert_to(pg_get_functiondef('gpt02_guard.relock_task183_preparer()'::regprocedure),'UTF8')),'hex');")==render.OLD_GUARD
    # One fixture-only substitution: synthetic audit text hash. Wrapper itself
    # stays exact because no preparation RPC is invoked in this test.
    synthetic=hashlib.sha256(b'fixture instruction').hexdigest()
    sql("""INSERT INTO public.ai_tasks VALUES(200,'default','manual','new_inquiry',5,'fixture instruction');
INSERT INTO public.audit_logs VALUES(2672,'default','200','gpt02_task200_instruction_format_normalized','{"actorIdentity":{"role":"super_admin"},"operatorApprovalGranted":false,"dispatchPermitted":false,"commandDispatched":false,"description":"fixture instruction"}');""")
    # Only change the audit gate, not the wrapper definition or its pins.
    prefix,rest=apply.split('SET LOCAL ROLE gpt02_core_prep_owner;',1)
    sql(prefix.replace('e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218',synthetic)+'SET LOCAL ROLE gpt02_core_prep_owner;'+rest)
    assert sql("SELECT encode(sha256(convert_to(pg_get_functiondef('gpt02_guard.relock_task183_preparer()'::regprocedure),'UTF8')),'hex');")==render.NEW_GUARD
    sql(reverse)
    assert sql("SELECT encode(sha256(convert_to(pg_get_functiondef('gpt02_guard.relock_task183_preparer()'::regprocedure),'UTF8')),'hex');")==render.OLD_GUARD
    # Install paired candidate again and test exact relock guard's fail-closed
    # behavior with a mismatched synthetic internal function.
    sql(prefix.replace('e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218',synthetic)+'SET LOCAL ROLE gpt02_core_prep_owner;'+rest)
    def lease():
        sql("DO $$ BEGIN EXECUTE format('ALTER ROLE gpt02_core_prep_login LOGIN PASSWORD %L CONNECTION LIMIT 1 VALID UNTIL %L','fixture-only',clock_timestamp()+interval '120 seconds'); END $$;")
    call="SET SESSION AUTHORIZATION dev_gpt02_relock_catalog_auditor; SELECT role_locked,sessions_remaining,canary_active,operational_active FROM gpt02_guard.relock_task183_preparer();"
    sql("SELECT 1;")
    lease();assert sql(call)=='t|0|f|f'
    # Only the INTERNAL fixture hash is substituted. The exact Task200 wrapper
    # and binding, role/TTL/ACL checks remain unchanged.
    internal=sql("SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc WHERE oid='gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text)'::regprocedure;")
    sql(newguard.replace('b18275516add255e76f31414a28732bdd900b556b10f38d42e2e4bdf9f7415d4',internal)+';')
    lease();assert sql(call)=='f|0|f|t'
    sql("SET ROLE gpt02_core_prep_owner; COMMENT ON FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) IS 'GPT02 DEV prepare-only task 190';")
    assert sql(call)=='t|0|f|f'
    assert sql("SELECT NOT rolcanlogin AND rolconnlimit=0 AND rolpassword IS NULL FROM pg_authid WHERE rolname='gpt02_core_prep_login';")=='t'
    print('PASS: exact paired forward/rollback, missing audit denial, exact guard rejects mismatched helper; synthetic helper positive Task200 lease, old binding forces relock')
finally:
    p=run(['docker','rm','-f','-v',NAME]);assert p.returncode==0,p.stderr
