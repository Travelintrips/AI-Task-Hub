"""CST-DEV B001-06 disposable PostgreSQL 17 native concurrency test.
Local-only temporary cluster; never connects to Supabase, VPS, or PROD.
"""
from pathlib import Path
import os, shutil, socket, subprocess, tempfile

BIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
PORT = 55461
ROLE = "ai_task_b00106_v2_owner_issuer_dev"
JOB = "978fd789-c82f-487a-8a6c-ba5039f0bf5c"

with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
    try:
        sock.bind(("127.0.0.1", PORT))
    except OSError:
        raise SystemExit("NO_GO_PORT_ALREADY_IN_USE")

def execute(*args, timeout=30, capture=True):
    return subprocess.run([str(x) for x in args], timeout=timeout,
                          capture_output=capture, text=True, check=True)

def psql(*parts, user="qa_admin"):
    return [BIN / "psql.exe", "-X", "-w", "-v", "ON_ERROR_STOP=1",
            "-h", "127.0.0.1", "-p", str(PORT), "-U", user, "-d", "postgres", *parts]

setup = f"""
CREATE SCHEMA ai_task_bridge;
CREATE ROLE {ROLE} LOGIN NOINHERIT NOBYPASSRLS;
CREATE TABLE ai_task_bridge.v2_owner_nonce_intents(
 job_id uuid PRIMARY KEY,
 nonce_sha256 text NOT NULL UNIQUE,
 otp_subject_sha256 text NOT NULL,
 explicit_consent_sha256 text NOT NULL,
 ticket_jti_sha256 text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE ai_task_bridge.v2_owner_nonce_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.v2_owner_nonce_intents FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA ai_task_bridge TO {ROLE};
GRANT INSERT (job_id,nonce_sha256,otp_subject_sha256,explicit_consent_sha256,ticket_jti_sha256)
 ON ai_task_bridge.v2_owner_nonce_intents TO {ROLE};
CREATE POLICY only_b00106 ON ai_task_bridge.v2_owner_nonce_intents
 FOR INSERT TO {ROLE} WITH CHECK (job_id='{JOB}'::uuid);
"""
statement = (
    "INSERT INTO ai_task_bridge.v2_owner_nonce_intents "
    "(job_id,nonce_sha256,otp_subject_sha256,explicit_consent_sha256,ticket_jti_sha256) "
    f"VALUES ('{JOB}',repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64)) "
    "ON CONFLICT DO NOTHING;"
)
root = Path(tempfile.mkdtemp(prefix="b00106-otp-pg17-isolated-"))
data = root / "data"
started = False
try:
    with (root / "initdb.log").open("wb") as log:
        subprocess.run([BIN / "initdb.exe", "-A", "trust", "-U", "qa_admin",
                        "-D", data, "--no-instructions", "--encoding=UTF8"],
                       stdout=log, stderr=subprocess.STDOUT,
                       timeout=40, check=True)
    with (root / "start.log").open("wb") as log:
        subprocess.run([BIN / "pg_ctl.exe", "-D", data,
                        "-o", f"-h 127.0.0.1 -p {PORT}",
                        "-l", root / "postgres.log", "-w", "start"],
                       stdout=log, stderr=subprocess.STDOUT,
                       timeout=25, check=True)
    started = True
    sql = root / "schema.sql"
    sql.write_text(setup, encoding="utf-8")
    execute(*psql("-f", sql))
    a = subprocess.Popen([str(x) for x in psql("-c", statement, user=ROLE)],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    b = subprocess.Popen([str(x) for x in psql("-c", statement, user=ROLE)],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    ao, ae = a.communicate(timeout=25)
    bo, be = b.communicate(timeout=25)
    if a.returncode != 0 or b.returncode != 0:
        raise RuntimeError(f"psql rejected: {ae[:150]} / {be[:150]}")
    results = sorted((ao.strip(), bo.strip()))
    if results != ["INSERT 0 0", "INSERT 0 1"]:
        raise RuntimeError(f"Atomic insert unexpected: {results!r}")
    count = execute(*psql("-A", "-t", "-c",
                            "SELECT count(*) FROM ai_task_bridge.v2_owner_nonce_intents")).stdout.strip()
    if count != "1":
        raise RuntimeError(f"DB row count {count}")
    print("B00106_SINGLE_OWNER_PG17_REAL_RACE=PASS")
    print("FIRST_INSERT=1, DUPLICATE=0, ROWS=1, LOCAL_ONLY=TRUE")
    print("REAL_DEV_DB_MODIFIED=FALSE, CLAIM=FALSE, RELEASE=NO_GO")
finally:
    if started:
        try:
            with (root / "stop.log").open("wb") as log:
                subprocess.run([BIN / "pg_ctl.exe", "-D", data, "-m", "immediate", "-w", "stop"],
                               stdout=log, stderr=subprocess.STDOUT, timeout=25, check=True)
        except Exception:
            print("WARNING: temporary cluster shutdown not confirmed")
            raise
    shutil.rmtree(root, ignore_errors=False)
