"""B001-06: source-only confirmed Owner consent table on disposable PostgreSQL 17.
No CST-DEV/PROD connection. No real Owner, OTP, SMTP, claim, worker or ACK.
The dormant schema alone MUST remain inaccessible until a separate role migration.
"""
from pathlib import Path
import os
import socket
import subprocess
import tempfile
import shutil

BIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
ROOT = Path(__file__).resolve().parents[2]
SCHEMA = ROOT / "scripts" / "dev" / "b00106-owner-confirmed-consent-dormant.sql"
JOB = "978fd789-c82f-487a-8a6c-ba5039f0bf5c"
AUDIT = "11111111-1111-4111-8111-111111111111"
EVENT = "22222222-2222-4222-8222-222222222222"
WRITER = "b00106_consent_writer_qa"
READER = "b00106_consent_reader_qa"
TABLE = "ai_task_bridge.b00106_owner_confirmed_consents"
HEX = "a" * 64

def run(*args, check=True, timeout=40):
    # pg_ctl start launches postgres children that inherit pipe handles on Windows.
    # DEVNULL avoids subprocess.communicate() waiting forever on inherited pipes.
    if Path(str(args[0])).name.lower() == "pg_ctl.exe" and "start" in args:
        return subprocess.run([str(a) for a in args], stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL, check=check, timeout=timeout)
    return subprocess.run([str(a) for a in args], capture_output=True, text=True,
                          check=check, timeout=timeout)

def sql(text=None, who="qa_admin", file=None, tuples=False):
    args = [BIN / "psql.exe", "-X", "-w", "-v", "ON_ERROR_STOP=1",
            "-h", "127.0.0.1", "-p", str(port), "-U", who, "-d", "postgres"]
    if tuples:
        args += ["-A", "-t"]
    return args + (["-f", file] if file is not None else ["-c", text])

with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
root = Path(tempfile.mkdtemp(prefix="b00106-confirmed-consent-"))
data = root / "data"
started = False
try:
    assert BIN.joinpath("initdb.exe").exists() and SCHEMA.exists()
    run(BIN / "initdb.exe", "-A", "trust", "-U", "qa_admin", "-D", data,
        "--no-instructions", "--encoding=UTF8")
    run(BIN / "pg_ctl.exe", "-D", data, "-o", f"-h 127.0.0.1 -p {port}",
        "-l", root / "server.log", "-w", "start", timeout=35)
    started = True
    run(*sql(f"""CREATE SCHEMA ai_task_bridge;
        CREATE ROLE {WRITER} LOGIN NOINHERIT NOBYPASSRLS;
        CREATE ROLE {READER} LOGIN NOINHERIT NOBYPASSRLS;
        CREATE ROLE anon NOLOGIN;
        CREATE ROLE authenticated NOLOGIN;
        CREATE ROLE service_role NOLOGIN;
        CREATE ROLE aicore_dev_runtime NOLOGIN;
        CREATE TABLE ai_task_bridge.b00106_owner_approval_evidence (
          event_id uuid NOT NULL UNIQUE, job_id uuid NOT NULL);
        INSERT INTO ai_task_bridge.b00106_owner_approval_evidence
        VALUES ('{AUDIT}'::uuid, '{JOB}'::uuid);"""))
    run(*sql(file=SCHEMA))
    state = run(*sql(f"""SELECT c.relrowsecurity::int,c.relforcerowsecurity::int,
         (SELECT count(*) FROM pg_policy WHERE polrelid=c.oid)
        FROM pg_class c WHERE c.oid='{TABLE}'::regclass""", tuples=True)).stdout.strip()
    assert state == "1|1|0", state
    perms = run(*sql(f"""SELECT has_table_privilege('{WRITER}','{TABLE}','INSERT')::int,
        has_table_privilege('{READER}','{TABLE}','SELECT')::int""", tuples=True)).stdout.strip()
    assert perms == "0|0", perms
    insert = f"""INSERT INTO {TABLE}
      (job_id,consent_event_id,audit_event_id,owner_id_sha256,owner_session_sha256,
       google_subject_sha256,review_sha256,source_sha256,command_sha256,
       otp_attempt_sha256,google_verified_at,confirmed_at)
      VALUES ('{JOB}','{EVENT}','{AUDIT}','{HEX}','{HEX}','{HEX}',
       '{HEX}','{HEX}','{HEX}','{HEX}',
       clock_timestamp()-interval '1 minute',clock_timestamp())"""
    assert run(*sql(insert, who=WRITER), check=False).returncode != 0
    run(*sql(f"""GRANT USAGE ON SCHEMA ai_task_bridge TO {WRITER},{READER};
      GRANT INSERT ON {TABLE} TO {WRITER};
      GRANT SELECT ON {TABLE} TO {READER};
      CREATE POLICY consent_writer_qa ON {TABLE} FOR INSERT TO {WRITER}
        WITH CHECK(job_id='{JOB}'::uuid);
      CREATE POLICY consent_reader_qa ON {TABLE} FOR SELECT TO {READER}
        USING(job_id='{JOB}'::uuid);"""))
    run(*sql(insert, who=WRITER))
    assert run(*sql(f"SELECT count(*) FROM {TABLE}", who=READER, tuples=True)).stdout.strip() == "1"
    assert run(*sql(f"SELECT count(*) FROM {TABLE}", who=WRITER), check=False).returncode != 0
    assert run(*sql(insert, who=READER), check=False).returncode != 0
    assert run(*sql(insert + " ON CONFLICT DO NOTHING", who=WRITER), check=True).stdout.strip().endswith("INSERT 0 0")
    invalid = insert.replace(JOB, "33333333-3333-4333-8333-333333333333")
    assert run(*sql(invalid, who=WRITER), check=False).returncode != 0
    missing = insert.replace(AUDIT, "44444444-4444-4444-8444-444444444444").replace(EVENT, "55555555-5555-4555-8555-555555555555")
    assert run(*sql(missing, who=WRITER), check=False).returncode != 0
    assert run(*sql(f"SELECT count(*) FROM {TABLE}", tuples=True)).stdout.strip() == "1"
    print("B00106_CONFIRMED_CONSENT_PG17=PASS_DEFAULT_DENY_RLS_SEPARATE_EVENT")
    print("AUDIT_FOREIGN_KEY=PASS; ONE_SHOT=PASS; WRONG_JOB=DENY; WRONG_ROLE=DENY")
    print("READER_ONLY=PASS; WRITER_NO_READ=PASS; NO_CLAIM_ACK=TRUE")
    print("DEV_PROD_UNCHANGED=TRUE; LIVE_CONSENT_RECORDED=FALSE; RELEASE=NO_GO")
finally:
    if started:
        run(BIN / "pg_ctl.exe", "-D", data, "-m", "immediate", "-w",
            "stop", check=False, timeout=25)
    shutil.rmtree(root, ignore_errors=True)
