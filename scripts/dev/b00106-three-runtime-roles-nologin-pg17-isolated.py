"""Disposable PostgreSQL 17 QA for three B001-06 NOLOGIN principals.
Never contacts CST-DEV or PROD and never creates a usable password/login.
"""
from pathlib import Path
import socket
import subprocess
import tempfile
import shutil

ROOT=Path(__file__).resolve().parents[2]
BIN=Path(r"C:\Program Files\PostgreSQL\17\bin")
PORT=55466
JOB="978fd789-c82f-487a-8a6c-ba5039f0bf5c"
STAGE=ROOT/"scripts"/"dev"/"b00106-three-runtime-roles-nologin-dev.sql"
NAMES=(
 "ai_task_b00106_owner_rate_dev",
 "ai_task_b00106_owner_approval_reader_dev",
 "ai_task_b00106_owner_approval_writer_dev"
)
def run(args,check=True):
 return subprocess.run([str(x) for x in args],text=True,capture_output=True,
   check=check,timeout=65)
def psql(sql=None,file=None,raw=False):
 p=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1",
    "-h","127.0.0.1","-p",str(PORT),"-U","qa_admin","-d","postgres"]
 if raw:p+=["-A","-t"]
 p+=["-f",file] if file else ["-c",sql]
 return p
def query(q):
 return run(psql(q,raw=True)).stdout.strip()
def test_rejected(label):
 r=run(psql(file=STAGE),check=False)
 assert r.returncode!=0, f"{label}: MIGRATION_UNEXPECTED_PASS"
 assert query("SELECT count(*) FROM pg_roles WHERE rolname IN ("+
  ",".join("'"+x+"'" for x in NAMES)+")")=="0",label
 print("B00106_STAGING_"+label+"=PASS_ROLLBACK_NO_ROLES")

with socket.socket() as sock:
 try:sock.bind(("127.0.0.1",PORT))
 except OSError:raise SystemExit("B00106_PG17_LOCAL_PORT_UNAVAILABLE")
tmp=Path(tempfile.mkdtemp(prefix="b00106-inert-roles-pg17-"))
data=tmp/"data"
started=False
try:
 run([BIN/"initdb.exe","-D",data,"-A","trust","-U","qa_admin",
      "--no-instructions","--encoding=UTF8"])
 with (tmp/"startup.log").open("wb") as out:
  subprocess.run([str(BIN/"pg_ctl.exe"),"-D",str(data),"-o",
    f"-h 127.0.0.1 -p {PORT}","-l",str(tmp/"pg.log"),
    "-w","start"],stdout=out,stderr=subprocess.STDOUT,timeout=35,check=True)
 started=True
 run(psql(f"""CREATE SCHEMA ai_task_bridge;
 CREATE ROLE anon NOLOGIN;
 CREATE ROLE authenticated NOLOGIN;
 CREATE ROLE service_role NOLOGIN;
 CREATE ROLE aicore_dev_runtime NOLOGIN;
 CREATE ROLE ai_task_b00106_v2_owner_issuer_dev
  LOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 1 PASSWORD 'QA_ONLY_ISSUER_LOCAL';
 CREATE TABLE ai_task_bridge.v2_owner_nonce_intents(
  job_id uuid PRIMARY KEY,
  nonce_sha256 text NOT NULL UNIQUE,
  otp_subject_sha256 text NOT NULL,
  explicit_consent_sha256 text NOT NULL,
  ticket_jti_sha256 text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp());
 ALTER TABLE ai_task_bridge.v2_owner_nonce_intents ENABLE ROW LEVEL SECURITY;
 ALTER TABLE ai_task_bridge.v2_owner_nonce_intents FORCE ROW LEVEL SECURITY;
 CREATE POLICY qa_existing_issuer_insert ON ai_task_bridge.v2_owner_nonce_intents
 FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev
 WITH CHECK(job_id='{JOB}'::uuid);"""))
 for schema in (
  "b00106-owner-otp-issue-reservations-dormant.sql",
  "b00106-owner-otp-http-rate-dormant.sql",
  "b00106-owner-approval-evidence-dormant.sql"
 ):
  run(psql(file=ROOT/"scripts"/"dev"/schema))
 run(psql(f"""CREATE POLICY qa_existing_issue_insert
 ON ai_task_bridge.b00106_owner_otp_issue_reservations
 FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev
 WITH CHECK(job_id='{JOB}'::uuid);"""))
 # Deliberately malformed RLS baseline: migration MUST reject and roll back.
 run(psql("ALTER TABLE ai_task_bridge.v2_owner_nonce_intents DISABLE ROW LEVEL SECURITY"))
 test_rejected("RLS_OFF")
 run(psql("ALTER TABLE ai_task_bridge.v2_owner_nonce_intents ENABLE ROW LEVEL SECURITY"))
 # Deliberately unexpected policy: migration MUST reject and roll back.
 run(psql("CREATE POLICY qa_unexpected ON ai_task_bridge.b00106_owner_otp_http_rate FOR SELECT USING (true)"))
 test_rejected("POLICY_DRIFT")
 run(psql("DROP POLICY qa_unexpected ON ai_task_bridge.b00106_owner_otp_http_rate"))
 # One-stage transactional local apply. This is NOT a live DEV migration.
 run(psql(file=STAGE))
 for role in NAMES:
  status=query(f"""SELECT rolcanlogin::int || '|' ||
   rolbypassrls::int || '|' || rolsuper::int || '|' ||
   (rolpassword IS NULL)::int || '|' || rolconnlimit::text
   FROM pg_authid WHERE rolname='{role}'""")
  assert status=="0|0|0|1|1",(role,status)
 assert query("SELECT count(*) FROM pg_policy WHERE polrelid='ai_task_bridge.b00106_owner_otp_http_rate'::regclass")=="3"
 assert query("SELECT count(*) FROM pg_policy WHERE polrelid='ai_task_bridge.b00106_owner_approval_evidence'::regclass")=="2"
 assert query("SELECT count(*) FROM pg_policy WHERE polrelid='ai_task_bridge.v2_owner_nonce_intents'::regclass")=="2"
 assert query("SELECT count(*) FROM pg_policy WHERE polrelid='ai_task_bridge.b00106_owner_otp_issue_reservations'::regclass")=="1"
 # Distinct rate column rights; no broad table UPDATE or DELETE.
 rate=NAMES[0]; table="ai_task_bridge.b00106_owner_otp_http_rate"
 assert query(f"""SELECT
 has_table_privilege('{rate}','{table}','INSERT')::int || '|' ||
 has_table_privilege('{rate}','{table}','SELECT')::int || '|' ||
 has_table_privilege('{rate}','{table}','UPDATE')::int || '|' ||
 has_column_privilege('{rate}','{table}','attempt_count','UPDATE')::int || '|' ||
 has_column_privilege('{rate}','{table}','owner_sha256','UPDATE')::int""")=="0|0|0|1|0"
 reader=NAMES[1];writer=NAMES[2]
 attempt="ai_task_bridge.v2_owner_nonce_intents"
 evidence="ai_task_bridge.b00106_owner_approval_evidence"
 assert query(f"""SELECT
 has_table_privilege('{reader}','{attempt}','SELECT')::int || '|' ||
 has_column_privilege('{reader}','{attempt}','nonce_sha256','SELECT')::int || '|' ||
 has_column_privilege('{reader}','{attempt}','created_at','SELECT')::int || '|' ||
 has_table_privilege('{reader}','{evidence}','INSERT')::int || '|' ||
 has_table_privilege('{writer}','{evidence}','INSERT')::int || '|' ||
 has_table_privilege('{writer}','{evidence}','SELECT')::int""")=="0|1|0|0|1|0"
 for table in [attempt,"ai_task_bridge.b00106_owner_otp_issue_reservations",table,evidence]:
  assert query(f"SELECT count(*) FROM {table}")=="0",table
 # Duplicate invocation must not ALTER any role or grant hidden auth.
 r=run(psql(file=STAGE),check=False)
 assert r.returncode!=0,"SECOND_APPLY_MUST_DENY"
 assert query("SELECT count(*) FROM pg_roles WHERE rolname IN ("+
  ",".join("'"+x+"'" for x in NAMES)+")")=="3"
 print("B00106_THREE_INERT_PG17_ROLES=PASS_NOLOGIN_NO_PASSWORD")
 print("B00106_RATE_3_RLS_POLICIES=PASS_COLUMN_ONLY")
 print("B00106_APPROVAL_WRITER_READER=PASS_DISTINCT_PRIVILEGES")
 print("B00106_STAGING_DUPLICATE=PASS_DENY")
 print("B00106_OTP_ROWS=0; APPROVAL_ROWS=0; DEV_PROD_UNCHANGED=TRUE")
 print("B00106_RELEASE=NO_GO")
finally:
 if started:
  with (tmp/"stop.log").open("wb") as out:
   subprocess.run([str(BIN/"pg_ctl.exe"),"-D",str(data),"-m",
      "immediate","-w","stop"],stdout=out,stderr=subprocess.STDOUT,
      timeout=30,check=True)
 shutil.rmtree(tmp)
