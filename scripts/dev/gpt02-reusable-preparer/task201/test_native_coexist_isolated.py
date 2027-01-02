#!/usr/bin/env python3
"""Source-only joint rehearsal of legacy and Task201 lanes in one disposable PG17.
This is a proposed fixture contract, not a hosted migration or role assignment.
Old SQL files and live services remain untouched. Synthetic records only.
"""
import hashlib
import re
import subprocess
import uuid
import time
import test_native_role_isolated as n

n.NAME = "gpt02-task201-coexist-" + uuid.uuid4().hex[:12]
n.LABEL = "cst.scope=task201-coexist-source-fixture"
OLD = n.LEGACY
OLDOWNER = "gpt02_core_prep_owner"
OLDAUD = "dev_gpt02_relock_catalog_auditor"
NEW = n.LOGIN
NEWOWNER = n.OWNER
NEWAUD = n.AUDITOR
NEW_WRAP = "prepare_core_task201_fixture"
NEW_INNER = NEW_WRAP + "_internal"
NEW_LOCK = "relock_task201_fixture_preparer"
OLD_LOCK = "relock_task183_preparer"
sql=n.sql
run=n.run

def take(s, start, end):
    i=s.index(start)
    j=s.index(end,i)+len(end)
    return s[i:j]

def h(s): return hashlib.sha256(s.encode()).hexdigest()

old_core=n.checked(n.DEV/"gpt02-core-task-preparation-isolated.sql")
old_policies=n.checked(n.DEV/"gpt02-core-preparer-rls-candidate.sql")
old_core=n.replace(old_core,"-- GPT02_PREPARER_RLS_POLICY_INJECTION_POINT",old_policies)
old_ledger=n.checked(n.ROOT/"ledger.sql.in")
old_wrapper=n.checked(n.ROOT/"wrapper.sql.in")
old_relock=n.checked(n.ROOT/"relock.sql.in")

# Native functions for the new owner are derived from the pinned standalone
# fixture. The legacy function names, source bodies and ACLs are preserved.
inner=take(n.core,"CREATE FUNCTION gpt02_stage.prepare_core_task(","END $$;")
inner=n.replace(inner,"gpt02_stage.prepare_core_task(",f"gpt02_stage.{NEW_INNER}(")
wrapper=take(n.wrapper,"CREATE OR REPLACE FUNCTION gpt02_stage.prepare_core_task(","$function$;\nREVOKE")
wrapper=wrapper.removesuffix("\nREVOKE")
wrapper=n.replace(wrapper,"gpt02_stage.prepare_core_task(",f"gpt02_stage.{NEW_WRAP}(")
wrapper=n.replace(wrapper,"gpt02_stage.prepare_core_task_v1_internal(",f"gpt02_stage.{NEW_INNER}(")
wrapper=n.replace(wrapper,"CREATE OR REPLACE FUNCTION","CREATE FUNCTION")
inner_pin=n.body_hash(inner,f"FUNCTION gpt02_stage.{NEW_INNER}(","$$")
wrapper_pin=n.body_hash(wrapper,f"FUNCTION gpt02_stage.{NEW_WRAP}(","$function$")

# The existing single outstanding grant stays global. Issuance requires both
# lanes dormant; consumption remains immutable and exactly role/task-bound.
guard=take(old_ledger,"CREATE FUNCTION gpt02_stage.preparation_grant_lifecycle_guard()","END\n$guard$;")
guard=n.replace(guard,"CREATE FUNCTION","CREATE OR REPLACE FUNCTION")
guard=n.replace(guard,"NOT EXISTS(SELECT 1 FROM pg_roles r WHERE rolname='gpt02_core_prep_login'","(SELECT count(*) FROM pg_roles r WHERE rolname IN ('"+OLD+"','"+NEW+"')")
guard=n.replace(guard,"AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid))","AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid))<>2")
guard=n.replace(guard,"WHERE usename='gpt02_core_prep_login'","WHERE usename IN ('"+OLD+"','"+NEW+"')")
guard=n.replace(guard,"session_user<>'gpt02_core_prep_login'","session_user IS DISTINCT FROM (CASE WHEN OLD.task_id=201 THEN '"+NEW+"' ELSE '"+OLD+"' END)::name")

def scope_relock(s, task_pred):
    # Three separate references: expired revocation, operational grant read,
    # and final revocation. Restrict all of them to the owned lane.
    s=n.replace(s,"WHERE state='issued' AND expires_at<=clock_timestamp()","WHERE "+task_pred+" AND state='issued' AND expires_at<=clock_timestamp()")
    s=n.replace(s,"WHERE g.state='issued' AND g.project_ref", "WHERE g."+task_pred+" AND g.state='issued' AND g.project_ref")
    s=n.replace(s,"WHERE state='issued';","WHERE "+task_pred+" AND state='issued';")
    return s

old_lock=scope_relock(take(old_relock,"CREATE OR REPLACE FUNCTION gpt02_guard.relock_task183_preparer()","END $function$;"),"task_id<>201")
new_lock=take(n.relock,"CREATE OR REPLACE FUNCTION gpt02_guard.relock_task201_fixture_preparer()","END $function$;")
new_lock=scope_relock(new_lock,"task_id=201")
new_lock=n.replace(new_lock,"prepare_core_task_v1_internal",NEW_INNER)
# Replace exact wrapper names, including catalog names, retaining inner name.
new_lock=n.replace(new_lock,"prepare_core_task(text,integer",NEW_WRAP+"(text,integer")
new_lock=n.replace(new_lock,"'prepare_core_task'", "'"+NEW_WRAP+"'")
new_lock=n.replace(new_lock,n.pins["prepare_core_task"],wrapper_pin)
new_lock=n.replace(new_lock,n.pins["prepare_core_task_v1_internal"],inner_pin)
new_lock=n.replace(new_lock,"CREATE OR REPLACE FUNCTION", "CREATE FUNCTION")
new_lock=n.replace(new_lock,"GPT02 DEV reusable prepare-only grant v1","GPT02 DEV Task201 fixture prepare-only v1")

# Add only new owner policies, using exact-task versions of the pinned source.
# No old owner table ACL or legacy function grant is expanded.
new_policies="\n".join(re.findall(r"CREATE POLICY\b.*?;",n.policies,re.S))
new_policies=n.replace(new_policies,"gpt02_preparer_","gpt02_sc201_fixture_")
assert new_policies.count("CREATE POLICY")==10
install=f"""
DO $fixture$ BEGIN IF current_database()<>'{n.DB}' OR session_user<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'TASK201_COEXIST_FIXTURE_ONLY'; END IF; END $fixture$;
CREATE ROLE {NEW} NOLOGIN CONNECTION LIMIT 0 NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION VALID UNTIL '2000-01-01';
CREATE ROLE {NEWOWNER} NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE {NEWAUD} NOLOGIN;
GRANT USAGE ON SCHEMA gpt02_guard TO {NEWAUD};
GRANT USAGE ON SCHEMA public,ai_platform,extensions TO {NEWOWNER};
GRANT USAGE,CREATE ON SCHEMA gpt02_stage TO {NEWOWNER};
GRANT USAGE ON SCHEMA gpt02_stage TO {NEW};
GRANT EXECUTE ON FUNCTION extensions.digest(text,text) TO {NEWOWNER};
GRANT SELECT ON public.ai_tasks,public.team_members,public.users,public.audit_logs TO {NEWOWNER};
GRANT SELECT,INSERT ON public.ai_execution_jobs,ai_platform.ai_coding_tasks,gpt02_stage.core_preparations TO {NEWOWNER};
GRANT SELECT ON ai_platform.ai_coding_runs,ai_platform.ai_coding_bridge_commands TO {NEWOWNER};
GRANT SELECT ON gpt02_stage.preparation_grants TO {NEWOWNER};
GRANT UPDATE(state,closed_at,core_task_id,hub_execution_id,command_candidate_id,attempt_id) ON gpt02_stage.preparation_grants TO {NEWOWNER};
{new_policies}
CREATE POLICY sc201_fixture_preparation ON gpt02_stage.core_preparations TO {NEWOWNER}
 USING(company_id='default' AND hub_task_id=201) WITH CHECK(company_id='default' AND hub_task_id=201);
ALTER POLICY prep_grant_owner_read ON gpt02_stage.preparation_grants
 USING(company_id='default' AND task_id>139 AND task_id<>201 AND session_user='{OLD}');
ALTER POLICY prep_grant_owner_consume ON gpt02_stage.preparation_grants
 USING(company_id='default' AND task_id<>201 AND state='issued' AND issued_at<=clock_timestamp() AND expires_at>clock_timestamp() AND session_user='{OLD}')
 WITH CHECK(company_id='default' AND task_id<>201 AND state='consumed' AND closed_at<=expires_at AND session_user='{OLD}');
CREATE POLICY sc201_fixture_grant_read ON gpt02_stage.preparation_grants FOR SELECT TO {NEWOWNER}
 USING(company_id='default' AND task_id=201 AND session_user='{NEW}');
CREATE POLICY sc201_fixture_grant_consume ON gpt02_stage.preparation_grants FOR UPDATE TO {NEWOWNER}
 USING(company_id='default' AND task_id=201 AND state='issued' AND issued_at<=clock_timestamp() AND expires_at>clock_timestamp() AND session_user='{NEW}')
 WITH CHECK(company_id='default' AND task_id=201 AND state='consumed' AND closed_at<=expires_at AND session_user='{NEW}');
{guard}
SET LOCAL ROLE {NEWOWNER};
{inner}
{wrapper}
REVOKE ALL ON FUNCTION gpt02_stage.{NEW_INNER}(text,integer,text,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION gpt02_stage.{NEW_WRAP}(text,integer,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gpt02_stage.{NEW_WRAP}(text,integer,text,text,text,text) TO {NEW};
COMMENT ON FUNCTION gpt02_stage.{NEW_WRAP}(text,integer,text,text,text,text) IS 'GPT02 DEV Task201 fixture prepare-only v1';
RESET ROLE;
REVOKE CREATE ON SCHEMA gpt02_stage FROM {NEWOWNER};
{old_lock}
{new_lock}
REVOKE ALL ON FUNCTION gpt02_guard.{NEW_LOCK}() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gpt02_guard.{NEW_LOCK}() TO {NEWAUD};
"""

def fn(name):
    return sql(f"SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc WHERE oid='{name}'::regprocedure;")
def old_pins():
    return tuple(fn("gpt02_stage."+name+"(text,integer,text,text,text,text)") for name in ("prepare_core_task","prepare_core_task_v1_internal"))
def old_guard():
    return (fn("gpt02_stage.preparation_grant_lifecycle_guard()"),fn("gpt02_guard."+OLD_LOCK+"()"),
        sql("SELECT policyname||':'||qual||':'||coalesce(with_check,'') FROM pg_policies WHERE schemaname='gpt02_stage' AND tablename='preparation_grants' ORDER BY policyname;"))
def watchdog(aud,name):
    return sql(f"SET SESSION AUTHORIZATION {aud}; SELECT role_locked,sessions_remaining,operational_active FROM gpt02_guard.{name}();")
def state(t):
    return sql(f"SELECT state FROM gpt02_stage.preparation_grants WHERE task_id={t};")
def lease(role):
    sql(f"""DO $$ BEGIN EXECUTE format('ALTER ROLE {role} LOGIN PASSWORD %L CONNECTION LIMIT 1 VALID UNTIL %L',
       'synthetic-only',clock_timestamp()+interval '90 seconds'); END $$;""")
def q(t,which):
    repo=n.REPO if which==NEW else "Travelintrips/Core-AI-Foundation"
    name=NEW_WRAP if which==NEW else "prepare_core_task"
    return f"SELECT created,dispatch_permitted FROM gpt02_stage.{name}('default',{t},'GPT02 DEV coding lifecycle','{repo}','develop','Synthetic coding instruction for task {t}');"

def main():
    assert run(["docker","image","inspect",n.IMAGE]).returncode==0
    p=run(["docker","run","--pull=never","-d","--name",n.NAME,"--label",n.LABEL,"--network","none","--memory","512m","--pids-limit","128","-e","POSTGRES_PASSWORD=synthetic-only",n.IMAGE])
    assert p.returncode==0,p.stderr
    try:
        p=run(["docker","inspect","--format","{{.HostConfig.NetworkMode}}|{{len .HostConfig.Binds}}|{{len .HostConfig.PortBindings}}",n.NAME])
        assert p.returncode==0 and p.stdout.strip()=="none|0|0"
        for _ in range(60):
            p=run(n.cmd("postgres"),input="SELECT 1;"); logs=run(["docker","logs",n.NAME])
            if p.returncode==0 and "PostgreSQL init process complete" in logs.stdout+logs.stderr: break
            time.sleep(1)
        else: raise RuntimeError("fixture not ready")
        sql("CREATE DATABASE "+n.DB+";",db="postgres")
        sql(f"CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE {OLDAUD} NOLOGIN; CREATE SCHEMA gpt02_guard; CREATE SCHEMA gpt02_private; GRANT USAGE ON SCHEMA gpt02_guard TO {OLDAUD};")
        sql(old_core)
        sql(f"""ALTER TABLE public.ai_tasks ADD COLUMN description text, ADD COLUMN source text NOT NULL DEFAULT 'manual';
        ALTER FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) RENAME TO prepare_core_task_v1_internal;
        REVOKE EXECUTE ON FUNCTION gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text) FROM {OLD};
        INSERT INTO public.ai_tasks(id,company_id,status,title,assigned_to_id,assigned_to,description,source)
        SELECT n,'default','new_inquiry','Synthetic task '||n,5,'Synthetic PIC','Synthetic coding instruction for task '||n,'manual' FROM unnest(ARRAY[200,201,202]) n;
        INSERT INTO public.audit_logs(id,company_id,entity_id,action,after,user_email)
        SELECT 3000+id,'default',id::text,'gpt02_pic_assigned',jsonb_build_object('taskId',id,'companyId','default','memberId',5,'memberName','Synthetic PIC','actorIdentity',jsonb_build_object('id','google_fixture_super_admin','version',1,'role','super_admin','email','admin@example.invalid'),'operatorApprovalGranted',false,'commandDispatched',false)::text,'admin@example.invalid' FROM public.ai_tasks WHERE id IN(200,201,202);
        ALTER ROLE {OLD} NOLOGIN CONNECTION LIMIT 0 PASSWORD NULL VALID UNTIL '2000-01-01';""")
        sql(old_ledger);sql(old_wrapper);sql(old_relock)
        baseline_pins=old_pins();baseline_guard=old_guard()
        assert watchdog(OLDAUD,OLD_LOCK)=="t|0|f"
        sql("BEGIN;"+install+"ROLLBACK;")
        assert old_pins()==baseline_pins and old_guard()==baseline_guard
        assert sql(f"SELECT count(*) FROM pg_roles WHERE rolname IN ('{NEW}','{NEWOWNER}','{NEWAUD}');")=="0"
        print("PASS atomic proposed-install rollback, exact original legacy function/guard/policy restored")
        sql("BEGIN;"+install+"COMMIT;")
        assert old_pins()==baseline_pins
        assert fn(f"gpt02_stage.{NEW_INNER}(text,integer,text,text,text,text)")==inner_pin
        assert fn(f"gpt02_stage.{NEW_WRAP}(text,integer,text,text,text,text)")==wrapper_pin
        for role,other in ((OLD,NEW_WRAP),(NEW,"prepare_core_task")):
            assert sql(f"SELECT has_function_privilege('{role}','gpt02_stage.{other}(text,integer,text,text,text,text)','EXECUTE');")=="f"
            assert sql(f"SELECT has_any_column_privilege('{role}','gpt02_stage.preparation_grants','SELECT,INSERT,UPDATE,REFERENCES');")=="f"
        assert sql(f"SELECT has_function_privilege('{OLDAUD}','gpt02_guard.{NEW_LOCK}()','EXECUTE') OR has_function_privilege('{NEWAUD}','gpt02_guard.{OLD_LOCK}()','EXECUTE');")=="f"
        assert watchdog(OLDAUD,OLD_LOCK)=="t|0|f" and watchdog(NEWAUD,NEW_LOCK)=="t|0|f"
        print("PASS distinct catalog ACL, negative cross-execution and independent watchdog pins")
        n.issue(200);assert state(200)=="issued"
        try: n.issue(201)
        except AssertionError as e: assert "gpt02_one_issued_preparation_grant" in str(e),e
        else: raise AssertionError("simultaneous second grant accepted")
        lease(OLD)
        assert watchdog(NEWAUD,NEW_LOCK)=="t|0|f" and state(200)=="issued"
        assert watchdog(OLDAUD,OLD_LOCK)=="f|0|t"
        assert sql(q(200,OLD),user=OLD)=="t|f"
        assert state(200)=="consumed"
        try: n.issue(201)
        except AssertionError as e: assert "PREP_GRANT_REQUIRES_CLOSED_PREPARER" in str(e),e
        else: raise AssertionError("new grant accepted while legacy login open")
        assert watchdog(OLDAUD,OLD_LOCK)=="t|0|f"
        print("PASS legacy preparation with new watchdog present and single global grant invariant")
        n.issue(201);assert state(201)=="issued"
        # Synthetic identity impersonation from fixture postgres only: old
        # wrapper must reject even if a caller attempts to reach Task201.
        sql(f"SET SESSION AUTHORIZATION {OLD};"+q(201,OLD),"PREP_GRANT_NOT_ACTIVE")
        lease(NEW)
        assert watchdog(OLDAUD,OLD_LOCK)=="t|0|f" and state(201)=="issued"
        assert watchdog(NEWAUD,NEW_LOCK)=="f|0|t"
        sql(q(202,NEW),"PREP_GRANT_SCOPE_DENIED",user=NEW)
        # Interleave the old watchdog while the new lane holds an uncommitted
        # native transaction. The second native login must be rejected.
        a=subprocess.Popen(n.cmd(user=NEW),stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                           stderr=subprocess.PIPE,text=True)
        try:
            a.stdin.write("BEGIN;"+q(201,NEW)+"SELECT pg_sleep(4); ROLLBACK;\n")
            a.stdin.close()
            assert a.stdout.readline().strip()=="t|f"
            sql(q(201,NEW),"too many connections for role",user=NEW)
            assert watchdog(OLDAUD,OLD_LOCK)=="t|0|f"
            assert a.wait(timeout=12)==0,a.stderr.read()
        finally:
            if a.poll() is None: a.kill();a.wait(timeout=5)
        assert state(201)=="issued" and state(200)=="consumed"
        assert sql(q(201,NEW),user=NEW)=="t|f"
        sql(q(201,NEW),"PREP_GRANT_NOT_ACTIVE",user=NEW)
        assert watchdog(NEWAUD,NEW_LOCK)=="t|0|f"
        assert state(201)=="consumed" and state(200)=="consumed"
        assert sql("SELECT hub_task_id FROM gpt02_stage.core_preparations ORDER BY hub_task_id;")=="200\n201"
        assert sql("SELECT count(*) FROM public.ai_execution_jobs WHERE task_id IN(200,201) AND status='prepared' AND command_id IS NULL AND worker_id IS NULL AND final_ack_verified=false;")=="2"
        assert sql("SELECT count(*) FROM ai_platform.ai_coding_bridge_commands;")=="0"
        assert sql(f"SELECT count(*) FROM pg_authid WHERE rolname IN ('{OLD}','{NEW}') AND NOT rolcanlogin AND rolconnlimit=0 AND rolpassword IS NULL;")=="2"
        assert old_pins()==baseline_pins
        print("PASS Task201 rollback/atomic one-time preparation, legacy watchdog isolation, both roles relocked, no dispatch or ACK")
        print("TASK201_COEXIST_FIXTURE_PASS (proposed joint synthetic contract only)")
    finally:
        p=run(["docker","rm","-f","-v",n.NAME]);assert p.returncode==0,p.stderr

if __name__=="__main__": main()
