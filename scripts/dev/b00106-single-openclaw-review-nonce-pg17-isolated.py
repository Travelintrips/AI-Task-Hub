"""B001-06: isolated PostgreSQL 17 QA for single OpenClaw review nonce.
No CST-DEV/PROD connection. No Owner approval, OTP, event13, claim, or ACK.
"""
from pathlib import Path
import shutil
import json
import socket
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor

BIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
ROOT = Path(__file__).resolve().parents[2]
MIGRATION = ROOT / "scripts" / "dev" / "b00106-single-openclaw-review-nonce-proposal.sql"
LOGIN_MIGRATION = ROOT / "scripts" / "dev" / "b00106-single-openclaw-review-login-proposal.sql"
ROLE = "ai_task_b00106_openclaw_review_writer_dev"
LOGIN = "ai_task_b00106_openclaw_review_login_dev"
TABLE = "ai_task_bridge.b00106_openclaw_review_consumptions"
JOB = "978fd789-c82f-487a-8a6c-ba5039f0bf5c"
RUN = "4b311293-aef8-432e-827a-a74813b2f18b"
REVIEW2 = "5c311293-aef8-432e-827a-a74813b2f18b"
HEX = "a" * 64
NONCE = "b" * 64

def run(*args, check=True, timeout=40, quiet=False):
    opts = {"check": check, "timeout": timeout}
    if quiet:
        opts.update(stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        opts.update(capture_output=True, text=True)
    return subprocess.run([str(a) for a in args], **opts)

def sql(query=None, *, role=None, file=None, check=True, tuples=False):
    args = [BIN / "psql.exe", "-X", "-w", "-v", "ON_ERROR_STOP=1",
            "-h", "127.0.0.1", "-p", str(port), "-U", "qa_admin", "-d", "postgres"]
    if tuples:
        args += ["-At"]
    if file:
        args += ["-f", file]
    else:
        args += ["-c", f"SET ROLE {role}; {query}" if role else query]
    return run(*args, check=check)

def expect_denied(query, role=ROLE):
    result = sql(query, role=role, check=False)
    assert result.returncode != 0, f"unexpected approval: {role}: {query[:60]}"

def insert(nonce=NONCE, review=RUN, job=JOB,
           issue="transaction_timestamp()-interval '1 second'",
           expiry="transaction_timestamp()+interval '89 seconds'", role=ROLE):
    return sql(f"""INSERT INTO {TABLE}
        (job_id,nonce_sha256,source_sha256,review_run_id,issued_at,expires_at)
        VALUES ('{job}'::uuid,'{nonce}','{HEX}','{review}'::uuid,{issue},{expiry})
        ON CONFLICT DO NOTHING""", role=role, check=False)

for prog in ["initdb.exe", "pg_ctl.exe", "psql.exe"]:
    assert (BIN / prog).is_file(), f"PostgreSQL 17 required: {prog}"
assert MIGRATION.is_file()
with socket.socket() as listener:
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]
tmp = Path(tempfile.mkdtemp(prefix="b00106-one-review-nonce-qa-"))
db = tmp / "data"
started = False
try:
    run(BIN / "initdb.exe", "-A", "trust", "-U", "qa_admin", "-D",
        db, "--encoding=UTF8", "--no-instructions")
    run(BIN / "pg_ctl.exe", "-D", db, "-o",
        f"-h 127.0.0.1 -p {port}", "-l", tmp / "server.log",
        "-w", "start", timeout=35, quiet=True)
    started = True
    sql("""CREATE SCHEMA ai_task_bridge;
        CREATE ROLE anon NOLOGIN;
        CREATE ROLE authenticated NOLOGIN;
        CREATE ROLE service_role NOLOGIN;
        CREATE ROLE aicore_dev_runtime NOLOGIN;
        CREATE ROLE ai_task_b00106_owner_approval_reader_dev
          NOLOGIN NOINHERIT NOBYPASSRLS;""")
    sql(file=MIGRATION)
    sql(file=LOGIN_MIGRATION)
    # Reproduce CST-DEV: a distinct Owner reader legitimately has a SELECT
    # RLS policy, but its privileges must never be attributed to the
    # dedicated OpenClaw LOGIN nonce writer.
    sql(f"""CREATE POLICY qa_owner_separate_reader ON {TABLE}
       FOR SELECT TO ai_task_b00106_owner_approval_reader_dev
       USING(job_id='{JOB}'::uuid);
       GRANT USAGE ON SCHEMA ai_task_bridge
         TO ai_task_b00106_owner_approval_reader_dev;
       GRANT SELECT ON {TABLE}
         TO ai_task_b00106_owner_approval_reader_dev;""")
    role = sql(f"""SELECT (NOT rolcanlogin AND NOT rolinherit AND
        NOT rolsuper AND NOT rolbypassrls AND rolconnlimit=0)::int
        FROM pg_roles WHERE rolname='{ROLE}'""", tuples=True).stdout.strip()
    assert role == "1", role
    security = sql(f"""SELECT c.relrowsecurity::int,c.relforcerowsecurity::int,
        (SELECT count(*) FROM pg_policy WHERE polrelid=c.oid)
        FROM pg_class c WHERE c.oid='{TABLE}'::regclass""", tuples=True).stdout.strip()
    assert security == "1|1|3", security
    permission = sql(f"""SELECT
       has_table_privilege('{ROLE}','{TABLE}','INSERT')::int,
       has_any_column_privilege('{ROLE}','{TABLE}','INSERT')::int,
       has_column_privilege('{ROLE}','{TABLE}','nonce_sha256','INSERT')::int,
       has_column_privilege('{ROLE}','{TABLE}','consumed_at','INSERT')::int,
       has_table_privilege('{ROLE}','{TABLE}','SELECT')::int,
       has_table_privilege('{ROLE}','{TABLE}','UPDATE')::int,
       has_table_privilege('anon','{TABLE}','INSERT')::int,
       has_table_privilege('authenticated','{TABLE}','INSERT')::int
       """, tuples=True).stdout.strip()
    assert permission == "0|1|1|0|0|0|0|0", permission
    # Exercise the real JS role introspection SQL against isolated PG17.
    js = ("import {B00106_SINGLE_REVIEW_NONCE_ROLE_SQL as q} from "
          "'./artifacts/api-server/src/lib/b00106-single-openclaw-review-nonce.mjs';"
          "console.log(q)")
    role_sql = run("node", "--input-type=module", "-e", js).stdout.strip()
    probe = sql(f"SELECT row_to_json(q) FROM ({role_sql}) q",
                role=ROLE, tuples=True).stdout.strip()
    info = json.loads(probe.splitlines()[-1])
    assert info["actor"] == ROLE and info["login"] == "qa_admin", info
    assert info["can_insert"] and not info["broad_insert"], info
    assert not info["can_login"] and info["force_rls"], info
    assert info["insert_nonce_sha256"] and not info["insert_consumed_at"], info
    assert info["insert_policy_count"] == 1 and info["other_policy_count"] == 0, info
    # A PUBLIC read policy is in scope (even if a separate grant is missing).
    # Conservatively reject it before any nonce insert.
    sql(f"CREATE POLICY qa_public_read_denied ON {TABLE} "
        "FOR SELECT TO PUBLIC USING (true)")
    public_probe=sql(f"SELECT row_to_json(q) FROM ({role_sql}) q",
        role=ROLE,tuples=True).stdout.strip()
    assert json.loads(public_probe.splitlines()[-1])["other_policy_count"]==1
    sql(f"DROP POLICY qa_public_read_denied ON {TABLE}")
    denied_login = run(BIN / "psql.exe", "-X", "-w", "-h", "127.0.0.1",
                       "-p", str(port), "-U", ROLE, "-d", "postgres",
                       "-c", "SELECT 1", check=False)
    assert denied_login.returncode != 0

    first = insert()
    assert first.returncode == 0 and "INSERT 0 1" in first.stdout, first.stderr
    replay = insert()
    assert replay.returncode == 0 and "INSERT 0 0" in replay.stdout
    new_nonce_same_run = insert(nonce="c"*64)
    assert new_nonce_same_run.returncode == 0 and "INSERT 0 0" in new_nonce_same_run.stdout
    expect_denied(f"SELECT * FROM {TABLE}")
    expect_denied(f"UPDATE {TABLE} SET source_sha256='{HEX}'")
    expect_denied(f"DELETE FROM {TABLE}")
    expect_denied(f"TRUNCATE {TABLE}")
    for blocked in ["anon", "authenticated", "aicore_dev_runtime"]:
        expect_denied(f"INSERT INTO {TABLE} (nonce_sha256) VALUES ('{'d'*64}')",
                      role=blocked)
    assert insert(nonce="e"*64, review=REVIEW2,
                  job="11111111-1111-4111-8111-111111111111").returncode != 0
    assert insert(nonce="f"*64, review=REVIEW2,
                  issue="transaction_timestamp()-interval '4 minutes'",
                  expiry="transaction_timestamp()-interval '150 seconds'").returncode != 0
    assert insert(nonce="f"*64, review=REVIEW2,
                  issue="transaction_timestamp()+interval '4 minutes'",
                  expiry="transaction_timestamp()+interval '330 seconds'").returncode != 0
    assert insert(nonce="x"*64, review=REVIEW2).returncode != 0
    count = sql(f"SELECT count(*) FROM {TABLE}", tuples=True).stdout.strip()
    assert count == "1", count
    # Exactly one authenticated LOGIN principal, no SET ROLE or role inheritance.
    membership = sql(f"""SELECT (NOT pg_has_role('{LOGIN}','{ROLE}','SET')
      AND NOT pg_has_role('{LOGIN}','{ROLE}','USAGE'))::int""", tuples=True).stdout.strip()
    assert membership == "1", membership
    direct = sql(f"""SET SESSION AUTHORIZATION {LOGIN};
      SELECT row_to_json(q) FROM ({role_sql}) q;
      INSERT INTO {TABLE} (job_id,nonce_sha256,source_sha256,
        review_run_id,issued_at,expires_at)
      VALUES ('{JOB}','{'9'*64}','{HEX}',
        '8b311293-aef8-432e-827a-a74813b2f18b',
        transaction_timestamp(),transaction_timestamp()+interval '90 seconds');""",
      check=False)
    assert direct.returncode == 0 and 'INSERT 0 1' in direct.stdout, direct.stderr
    assert f'"actor":"{LOGIN}"' in direct.stdout, direct.stdout
    assert f'"login":"{LOGIN}"' in direct.stdout, direct.stdout
    denied = sql(f"""SET SESSION AUTHORIZATION {LOGIN};
      SELECT * FROM {TABLE}""", check=False)
    assert denied.returncode != 0
    replay = sql(f"""SET SESSION AUTHORIZATION {LOGIN};
      INSERT INTO {TABLE} (job_id,nonce_sha256,source_sha256,
        review_run_id,issued_at,expires_at)
      VALUES ('{JOB}','{'9'*64}','{HEX}',
        '8b311293-aef8-432e-827a-a74813b2f18b',
        transaction_timestamp(),transaction_timestamp()+interval '90 seconds')
      ON CONFLICT DO NOTHING""", check=False)
    assert replay.returncode == 0 and 'INSERT 0 0' in replay.stdout, replay.stderr
    final_count = sql(f"SELECT count(*) FROM {TABLE}", tuples=True).stdout.strip()
    assert final_count == "2", final_count
    print("B00106_DEDICATED_LOGIN_CURRENT_EQUALS_SESSION=PASS")
    print("SET_ROLE=ABSENT; DIRECT_COLUMN_SCOPED_INSERT=PASS; REPLAY=DENY")
    print("B00106_SINGLE_OPENCLAW_PG17=PASS")
    print("ONE_SHOT_NONCE=PASS; REPLAY=DENY; SAME_RUN_DUPLICATE=DENY")
    print("EXPIRED_FUTURE_WRONG_JOB_WRONG_ROLE=DENY")
    print("FORCE_RLS=PASS; NOLOGIN=PASS; NO_READ_UPDATE_DELETE=PASS")
    print("DEV_DATABASE_MUTATION=FALSE; PROD_MUTATION=FALSE; RELEASE=NO_GO")
finally:
    if started:
        run(BIN / "pg_ctl.exe", "-D", db, "-m", "immediate",
            "-w", "stop", check=False, timeout=30, quiet=True)
    shutil.rmtree(tmp, ignore_errors=True)
