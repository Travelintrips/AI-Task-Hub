#!/usr/bin/env python3
"""Task201 SOURCE-ONLY native transaction rehearsal.

Only the existing pinned PostgreSQL fixtures are rendered. All SQL runs in
this script's unique network-none PG17 container with synthetic data; no
host mounts, credentials, published ports, hosted migrations or deployment.
The role names belong ONLY to this fixture, not an approved hosted identity.
This proves a separate fixture lane, not coexistence with the live shared
ledger/relock, actual signatures, an issuer lease, hardware ACK or dispatch.
"""
import hashlib
import pathlib
import subprocess
import time
import uuid

HERE = pathlib.Path(__file__).resolve().parent
DEV = HERE.parent.parent
ROOT = HERE.parent
DB = "gpt02_core_preparation_isolated"
LOGIN = "gpt02_sc201_fixture_login"
OWNER = "gpt02_sc201_fixture_owner"
AUDITOR = "dev_gpt02_sc201_fixture_auditor"
LEGACY = "gpt02_core_prep_login"
REPO = "Travelintrips/Sport-Center-Admin"
NAME = "gpt02-task201-fixture-" + uuid.uuid4().hex[:12]
LABEL = "cst.scope=task201-native-source-fixture"
IMAGE = "postgres:17-alpine"

# Deliberate pin to the reviewed existing fixture bytes. Reject drift instead
# of generating authorization code from an unknown source.
PINS = {
    DEV / "gpt02-core-task-preparation-isolated.sql": "66e12b074f28a260ab2902c4bedbb6e3bd95a40a1e706db9f0c5a7f66000a4a5",
    DEV / "gpt02-core-preparer-rls-candidate.sql": "a36c66659f31ac0959df06d80832116e7fc2d19f5320c1ac0aac82c85272a400",
    ROOT / "ledger.sql.in": "4eda7ac096076eeea3251377115eb40549fd84bf6310d5ab5f6493eb050cbb9c",
    ROOT / "wrapper.sql.in": "6a2fbce582f103fb1a98009b4055572e16288b2cf18d09c0dd54e9b1a24d3daa",
    ROOT / "relock.sql.in": "015c3a4b1af6dbb3dbbdcd644ab3fed7827287c0bcc99cd85cfff5324def19b9",
}

def h(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

def checked(path):
    raw = path.read_bytes()
    assert hashlib.sha256(raw).hexdigest() == PINS[path], f"fixture source drift: {path.name}"
    return raw.decode("utf-8")

def replace(s, old, new):
    assert old in s, f"expected pinned template fragment missing: {old}"
    return s.replace(old, new)

def scoped(s):
    for old, new in ((LEGACY, LOGIN), ("gpt02_core_prep_owner", OWNER),
                     ("Travelintrips/Core-AI-Foundation", REPO),
                     ("dev_gpt02_relock_catalog_auditor", AUDITOR)):
        s = s.replace(old, new)
    return s

def body_hash(s, function, delim):
    start = s.index("CREATE " + function)
    begin = s.index("AS " + delim, start) + len("AS " + delim)
    end = s.index(delim + ";", begin)
    return h(s[begin:end])

# Separate complete fixture, not a migration/change to existing SQL files.
# The expected current shared role cannot be used, even in this rehearsal.
core = scoped(checked(DEV / "gpt02-core-task-preparation-isolated.sql"))
core = replace(core, f"CREATE ROLE {LOGIN} LOGIN NOINHERIT", f"CREATE ROLE {LOGIN} NOLOGIN CONNECTION LIMIT 0 NOINHERIT")
core = replace(core, "p_task<=136", "p_task IS DISTINCT FROM 201")
core = replace(core, "hub_task_id>136", "hub_task_id=201")
policies = scoped(checked(DEV / "gpt02-core-preparer-rls-candidate.sql"))
policies = replace(policies, "task_id>136", "task_id=201")
policies = replace(policies, "id>136", "id=201")
policies = replace(policies, "entity_id ~ '^[0-9]+$'", "entity_id='201'")
policies = replace(policies, "GPT02DEV-[1-9][0-9]*-", "GPT02DEV-201-")
core = replace(core, "-- GPT02_PREPARER_RLS_POLICY_INJECTION_POINT", policies)
ledger = replace(scoped(checked(ROOT / "ledger.sql.in")), "task_id>139", "task_id=201")
wrapper = replace(scoped(checked(ROOT / "wrapper.sql.in")),
                  "p_task IS NULL OR p_task<=139", "p_task IS DISTINCT FROM 201")
relock = scoped(checked(ROOT / "relock.sql.in"))
relock = replace(relock, "relock_task183_preparer", "relock_task201_fixture_preparer")
relock = replace(relock, "RELOCK_TASK183", "RELOCK_TASK201_FIXTURE")
relock = replace(relock, "TASK183_PREPARER", "TASK201_FIXTURE_PREPARER")
# Pin the exact rendered code independently before running any SQL.
pins = {
    "prepare_core_task_v1_internal": body_hash(core, "FUNCTION gpt02_stage.prepare_core_task(", "$$"),
    "prepare_core_task": body_hash(wrapper, "OR REPLACE FUNCTION gpt02_stage.prepare_core_task(", "$function$"),
}
relock = replace(relock, "b88bf54844724b53c16b093b1526f0d9c88284f918341d4546834176dea368de", pins["prepare_core_task"])
relock = replace(relock, "b18275516add255e76f31414a28732bdd900b556b10f38d42e2e4bdf9f7415d4", pins["prepare_core_task_v1_internal"])
assert all(LEGACY not in x for x in (core, ledger, wrapper, relock))

def run(args, **kw):
    return subprocess.run(args, text=True, capture_output=True, timeout=60, **kw)

def cmd(db=DB, user="postgres"):
    return ["docker", "exec", "-i", NAME, "psql", "-X", "-Atq", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db]

def sql(s, fail=None, db=DB, user="postgres"):
    p = run(cmd(db, user), input=s)
    if fail:
        assert p.returncode != 0 and fail in p.stderr, (fail, p.stdout, p.stderr)
    else:
        assert p.returncode == 0, (p.stdout, p.stderr)
    return p.stdout.strip()

def q(t=201, repo=REPO, instruction=None):
    instruction = instruction or f"Synthetic coding instruction for task {t}"
    return f"SELECT created,dispatch_permitted FROM gpt02_stage.prepare_core_task('default',{t},'GPT02 DEV coding lifecycle','{repo}','develop','{instruction}');"

def issue(t):
    # Deliberately synthetic input, not a real signature or issuer action.
    return sql(f"""INSERT INTO gpt02_stage.preparation_grants
        (grant_id,request_id,nonce_digest,claims_sha256,owner_signature_sha256,issuer_signature_sha256,project_ref,purpose,company_id,task_id,pic_id,pic_audit_id,instruction_sha256,owner_subject,issued_at,expires_at)
        SELECT gen_random_uuid(),gen_random_uuid(),encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),
        encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),
        encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),
        'xssrfshdrtdfupgqwfdw','prepare-only','default',t.id,5,3000+t.id,encode(sha256(convert_to(t.description,'UTF8')),'hex'),
        'google_fixture_super_admin',clock_timestamp()-interval '1 second',clock_timestamp()+interval '150 seconds'
        FROM public.ai_tasks t WHERE t.id={t} RETURNING grant_id;""")

def state():
    return sql("SELECT state FROM gpt02_stage.preparation_grants WHERE task_id=201;")

def counts():
    return sql("""SELECT (SELECT count(*) FROM gpt02_stage.core_preparations WHERE hub_task_id=201)
    ||'|'||(SELECT count(*) FROM public.ai_execution_jobs WHERE task_id=201)
    ||'|'||(SELECT count(*) FROM ai_platform.ai_coding_bridge_commands)
    ||'|'||(SELECT count(*) FROM public.ai_execution_jobs WHERE task_id IN (200,202));""")

def watchdog():
    return sql(f"SET SESSION AUTHORIZATION {AUDITOR}; SELECT role_locked,sessions_remaining,operational_active FROM gpt02_guard.relock_task201_fixture_preparer();")

def main():
    assert run(["docker", "image", "inspect", IMAGE]).returncode == 0, "existing PG17 fixture image required"
    p = run(["docker", "run", "--pull=never", "-d", "--name", NAME, "--label", LABEL,
             "--network", "none", "--memory", "512m", "--pids-limit", "128",
             "-e", "POSTGRES_PASSWORD=synthetic-only", IMAGE])
    assert p.returncode == 0, p.stderr
    try:
        isolation = run(["docker", "inspect", "--format", "{{.HostConfig.NetworkMode}}|{{len .HostConfig.Binds}}|{{len .HostConfig.PortBindings}}", NAME])
        assert isolation.returncode == 0 and isolation.stdout.strip() == "none|0|0", isolation.stdout
        for _ in range(60):
            p = run(cmd("postgres"), input="SELECT 1;")
            logs = run(["docker", "logs", NAME])
            if p.returncode == 0 and "PostgreSQL init process complete" in logs.stdout + logs.stderr:
                break
            time.sleep(1)
        else:
            raise RuntimeError("fixture not ready")
        sql("CREATE DATABASE " + DB + ";", db="postgres")
        sql(f"""CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
          CREATE ROLE service_role NOLOGIN BYPASSRLS;
          CREATE ROLE {AUDITOR} NOLOGIN; CREATE ROLE {LEGACY} NOLOGIN;
          CREATE SCHEMA gpt02_guard; CREATE SCHEMA gpt02_private;
          GRANT USAGE ON SCHEMA gpt02_guard TO {AUDITOR};""")
        sql(core)
        sql(f"""ALTER TABLE public.ai_tasks ADD COLUMN description text, ADD COLUMN source text NOT NULL DEFAULT 'manual';
          ALTER FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) RENAME TO prepare_core_task_v1_internal;
          REVOKE EXECUTE ON FUNCTION gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text) FROM {LOGIN};
          INSERT INTO public.ai_tasks(id,company_id,status,title,assigned_to_id,assigned_to,description,source)
          SELECT n,'default','new_inquiry','Synthetic task '||n,5,'Synthetic PIC','Synthetic coding instruction for task '||n,'manual' FROM unnest(ARRAY[200,201,202]) n;
          INSERT INTO public.audit_logs(id,company_id,entity_id,action,after,user_email)
          SELECT 3000+id,'default',id::text,'gpt02_pic_assigned',
          jsonb_build_object('taskId',id,'companyId','default','memberId',5,'memberName','Synthetic PIC','actorIdentity',
          jsonb_build_object('id','google_fixture_super_admin','version',1,'role','super_admin','email','admin@example.invalid'),
          'operatorApprovalGranted',false,'commandDispatched',false)::text,'admin@example.invalid' FROM public.ai_tasks WHERE id IN (200,201,202);
          ALTER ROLE {LOGIN} NOLOGIN CONNECTION LIMIT 0 PASSWORD NULL VALID UNTIL '2000-01-01';""")
        # Wrong-database guard: nothing is applied outside this disposable DB.
        for template in (ledger, wrapper, relock):
            sql(template, "REUSABLE_PREPARER_FIXTURE_ONLY", db="postgres")
        sql(ledger)
        sql(wrapper)
        for name, want in pins.items():
            assert sql(f"SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc WHERE oid='gpt02_stage.{name}(text,integer,text,text,text,text)'::regprocedure;") == want
        sql(relock)
        print("PASS isolation, pinned rendering, wrong-database guards and exact function hashes")
        assert sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='gpt02_stage.preparation_grants'::regclass;") == "t"
        assert sql(f"SELECT NOT rolcanlogin AND rolconnlimit=0 AND rolpassword IS NULL AND NOT rolsuper AND NOT rolbypassrls FROM pg_authid WHERE rolname='{LOGIN}';") == "t"
        for role in (LOGIN, LEGACY):
            assert sql(f"SELECT has_any_column_privilege('{role}','gpt02_stage.preparation_grants','SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege('{role}','gpt02_stage.preparation_grants','SELECT,INSERT,UPDATE,DELETE,TRUNCATE');") == "f"
            assert sql(f"SELECT has_function_privilege('{role}','gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text)','EXECUTE');") == "f"
        assert sql(f"SELECT has_function_privilege('{LEGACY}','gpt02_stage.prepare_core_task(text,integer,text,text,text,text)','EXECUTE');") == "f"
        assert watchdog() == "t|0|f"
        for t in (200,202):
            try:
                issue(t)
            except AssertionError as e:
                assert "check constraint" in str(e), e
            else:
                raise AssertionError("cross-task grant accepted")
        issue(201)
        assert state() == "issued" and counts() == "0|0|0|0"
        sql(q(), "not permitted to log in", user=LOGIN)
        print("PASS rejected other-task grants, dormant role and direct/cross-role ACL")
        # Synthetic lease: this role exists only inside the isolated container.
        sql(f"""DO $$ BEGIN EXECUTE format('ALTER ROLE {LOGIN} LOGIN PASSWORD %L CONNECTION LIMIT 1 VALID UNTIL %L',
            'synthetic-only',clock_timestamp()+interval '90 seconds'); END $$;""")
        assert watchdog() == "f|0|t"
        sql(q(200), "PREP_GRANT_SCOPE_DENIED", user=LOGIN)
        sql(q(202), "PREP_GRANT_SCOPE_DENIED", user=LOGIN)
        sql(q(repo="Travelintrips/Core-AI-Foundation"), "PREP_GRANT_SCOPE_DENIED", user=LOGIN)
        sql(q(instruction="Wrong synthetic instruction"), "PREP_GRANT_PERSISTED_SCOPE_DENIED", user=LOGIN)
        sql("SELECT * FROM gpt02_stage.preparation_grants;", "permission denied", user=LOGIN)
        sql("SELECT * FROM gpt02_stage.prepare_core_task_v1_internal('default',201,'x','x','x','x');", "permission denied", user=LOGIN)
        assert counts() == "0|0|0|0" and state() == "issued"
        print("PASS native login scope, wrong repo/task/instruction and direct access denial")
        # Real fixture transaction rollback and one successful native invocation.
        assert sql("BEGIN;" + q() + "ROLLBACK;", user=LOGIN) == "t|f"
        assert counts() == "0|0|0|0" and state() == "issued"
        assert sql(q(), user=LOGIN) == "t|f"
        assert counts() == "1|1|0|0" and state() == "consumed"
        sql(q(), "PREP_GRANT_NOT_ACTIVE", user=LOGIN)
        assert sql("SELECT count(*) FROM public.ai_execution_jobs WHERE task_id=201 AND status='prepared' AND progress=0 AND command_id IS NULL AND worker_id IS NULL AND assigned_client_id IS NULL AND callback_verified=false AND attestation_verified=false AND final_ack_verified=false;") == "1"
        print("PASS native atomic rollback, one preparation, consumption and replay denial; no dispatch/ACK")
        assert watchdog() == "t|0|f"
        assert sql(f"SELECT NOT rolcanlogin AND rolconnlimit=0 AND rolpassword IS NULL FROM pg_authid WHERE rolname='{LOGIN}';") == "t"
        sql(q(), "not permitted to log in", user=LOGIN)
        assert counts() == "1|1|0|0" and state() == "consumed"
        assert sql(f"SELECT NOT rolcanlogin FROM pg_roles WHERE rolname='{LEGACY}';") == "t"
        print("PASS independent fixture relock, no other-task execution, retained immutable result")
        print("TASK201_NATIVE_FIXTURE_PASS (isolated synthetic; not hosted authority or acceptance)")
    finally:
        p = run(["docker", "rm", "-f", "-v", NAME])
        assert p.returncode == 0, p.stderr

if __name__ == "__main__":
    main()
