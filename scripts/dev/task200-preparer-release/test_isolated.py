#!/usr/bin/env python3
"""Disposable PostgreSQL 17 fixture only; never connects to a hosted database."""
import hashlib, pathlib, subprocess, time, uuid, re
ROOT=pathlib.Path(__file__).resolve().parent
NAME='task200-preparer-test-'+uuid.uuid4().hex[:12]
apply=(ROOT/'apply.sql.in').read_text()
rollback=(ROOT/'rollback.sql.in').read_text()
def digest(s): return hashlib.sha256(s.encode()).hexdigest()
def definition(s):
    return re.search(r'CREATE OR REPLACE FUNCTION .*?\n\$function\$',s,re.S).group(0)+'\n'
old=definition(rollback); new=definition(apply)
assert digest(old)=='176e285dcbe9357731b54f2beb692d6254ef0c2c0d05dd4aa18a0098d9ea91fc'
assert digest(new)=='e6ebb0f018759e34c3ba8bdc8ba62e26392e0ec16574dbc3b4d855f6b7a3bc80'
def run(args, **kw): return subprocess.run(args, text=True,capture_output=True,**kw)
def sql(query, fail=None):
    p=run(['docker','exec','-i',NAME,'psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U','postgres'],input=query)
    if fail:
        assert p.returncode and fail in p.stderr, (fail,p.stdout,p.stderr)
    else:
        assert p.returncode==0,(p.stdout,p.stderr)
    return p.stdout.strip()
def owner(q): return 'SET ROLE gpt02_core_prep_owner;\n'+q
def call(task=200, instruction='synthetic instruction'):
    return "SET SESSION AUTHORIZATION gpt02_core_prep_login; SELECT created,dispatch_permitted FROM gpt02_stage.prepare_core_task('default',"+str(task)+",'GPT02 DEV coding lifecycle','Travelintrips/Core-AI-Foundation','develop','"+instruction+"');"
def locked():
    return "ALTER ROLE gpt02_core_prep_login NOLOGIN CONNECTION LIMIT 0 VALID UNTIL '2000-01-01';"
def lease():
    return "DO $$ BEGIN EXECUTE format('ALTER ROLE gpt02_core_prep_login LOGIN CONNECTION LIMIT 1 VALID UNTIL %L',clock_timestamp()+interval '120 seconds'); END $$;"
def attest():
    return sql("SELECT NOT rolcanlogin AND rolconnlimit=0 FROM pg_roles WHERE rolname='gpt02_core_prep_login';")=='t'
# No image pull, network, host mounts, ports, secrets, or hosted database.
p=run(['docker','image','inspect','postgres:17-alpine']); assert p.returncode==0,'Existing local postgres:17-alpine required'
p=run(['docker','run','--pull=never','-d','--name',NAME,'--network','none','--memory','512m','-e','POSTGRES_PASSWORD=synthetic-only','postgres:17-alpine'])
assert p.returncode==0,p.stderr
try:
    for _ in range(60):
        p=run(['docker','exec',NAME,'psql','-X','-U','postgres','-Atqc','SELECT 1'])
        logs=run(['docker','logs',NAME])
        if p.returncode==0 and 'PostgreSQL init process complete' in logs.stdout+logs.stderr: break
        time.sleep(1)
    else: raise RuntimeError('fixture not ready')
    sql("""CREATE ROLE gpt02_core_prep_owner NOLOGIN NOINHERIT;
CREATE ROLE gpt02_core_prep_login NOLOGIN NOINHERIT CONNECTION LIMIT 0 VALID UNTIL '2000-01-01';
CREATE SCHEMA gpt02_stage AUTHORIZATION gpt02_core_prep_owner;
GRANT USAGE ON SCHEMA gpt02_stage TO gpt02_core_prep_login;
CREATE TABLE public.ai_tasks(id integer,company_id text,status text,source text,description text,title text);
INSERT INTO public.ai_tasks VALUES(200,'default','new_inquiry','manual','synthetic instruction','fixture'),(190,'default','new_inquiry','manual','synthetic instruction','fixture');
GRANT SELECT ON public.ai_tasks TO gpt02_core_prep_owner;
SET ROLE gpt02_core_prep_owner;
CREATE FUNCTION gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text)
RETURNS TABLE(core_task_id uuid,command_candidate_id uuid,attempt_id uuid,hub_execution_id uuid,created boolean,dispatch_permitted boolean)
LANGUAGE sql AS $$ SELECT NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,true,false $$;
REVOKE ALL ON FUNCTION gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text) FROM PUBLIC;
"""+old+""";
REVOKE ALL ON FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) TO gpt02_core_prep_login;
COMMENT ON FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) IS 'GPT02 DEV prepare-only task 190';""")
    sql(apply,'TASK200_OWNER_REQUIRED')
    sql(owner(apply.replace('176e285dcbe9357731b54f2beb692d6254ef0c2c0d05dd4aa18a0098d9ea91fc','0'*64)),'TASK200_WRAPPER_BASELINE_OR_ACL_DRIFT')
    sql(lease()); sql(owner(apply),'TASK200_PREPARER_NOT_LOCKED'); sql(locked())
    sql(owner(apply)); assert attest()
    sql(owner(apply),'TASK200_WRAPPER_BASELINE_OR_ACL_DRIFT')
    sql(call(),'PREPARATION_LEASE_INACTIVE')
    sql(lease())
    sql(call(190),'PREPARATION_TASK_OUTSIDE_LEASE')
    sql(call(),'PREPARATION_INSTRUCTION_FINGERPRINT_MISMATCH')
    sql("SET SESSION AUTHORIZATION gpt02_core_prep_login; SELECT * FROM gpt02_stage.prepare_core_task_v1_internal('default',200,'x','x','x','x');",'permission denied')
    sql(owner(rollback),'TASK200_PREPARER_NOT_LOCKED')
    sql(locked()); sql(owner(rollback)); assert attest()
    print('PASS: exact candidate, wrong owner/hash, active role, reapply, lease, other task, wrong instruction, internal ACL, exact rollback',flush=True)
    # Exercise positive path with ONLY the instruction fingerprint substituted in this isolated fixture.
    synthetic=digest('synthetic instruction')
    new_synthetic=new.replace('e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218',synthetic)
    candidate=apply.replace('e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218',synthetic).replace('e6ebb0f018759e34c3ba8bdc8ba62e26392e0ec16574dbc3b4d855f6b7a3bc80',digest(new_synthetic))
    reverse=rollback.replace('e6ebb0f018759e34c3ba8bdc8ba62e26392e0ec16574dbc3b4d855f6b7a3bc80',digest(new_synthetic))
    sql(owner(candidate)); sql(lease())
    assert sql(call())=='t|f'
    sql("UPDATE public.ai_tasks SET description='changed' WHERE id=200;")
    sql(call(),'PREPARATION_TASK_INSTRUCTION_NOT_BOUND')
    sql("UPDATE public.ai_tasks SET description='synthetic instruction',status='assigned' WHERE id=200;")
    sql(call(),'PREPARATION_TASK_INSTRUCTION_NOT_BOUND')
    sql(locked()); sql(owner(reverse)); assert attest()
    print('PASS: synthetic positive path (stub internal), task drift, status drift, no dispatch and relock',flush=True)
finally:
    p=run(['docker','rm','-f','-v',NAME])
    assert p.returncode==0,p.stderr
