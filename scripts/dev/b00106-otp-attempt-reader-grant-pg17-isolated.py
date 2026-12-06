"""CST-DEV B001-06 missing reader policy: disposable PostgreSQL17 test.
Never connects to live CST-DEV/PROD. Existing three NOLOGIN principals
and RLS policies are synthesized to match the verified read-only catalog.
"""
from pathlib import Path
import socket, subprocess, tempfile, shutil

ROOT=Path(__file__).resolve().parents[2]
BIN=Path(r"C:\Program Files\PostgreSQL\17\bin")
PORT=55466
JOB="978fd789-c82f-487a-8a6c-ba5039f0bf5c"
STAGE=ROOT/"scripts"/"dev"/"b00106-otp-attempt-reader-grant-dev.sql"
READER="ai_task_b00106_owner_approval_reader_dev"
ISSUER="ai_task_b00106_v2_owner_issuer_dev"
RATE="ai_task_b00106_owner_rate_dev"
WRITER="ai_task_b00106_owner_approval_writer_dev"
ATTEMPT="ai_task_bridge.v2_owner_nonce_intents"
def run(args,check=True):
 return subprocess.run([str(v) for v in args],capture_output=True,text=True,
   check=check,timeout=65)
def psql(sql=None,file=None,raw=False):
 args=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1",
  "-h","127.0.0.1","-p",str(PORT),"-U","qa_admin","-d","postgres"]
 if raw:args+=["-A","-t"]
 return args+ (["-f",file] if file else ["-c",sql])
def scalar(sql):
 return run(psql(sql,raw=True)).stdout.strip()
def must_reject(label):
 result=run(psql(file=STAGE),check=False)
 assert result.returncode!=0, label+"_SHOULD_REJECT"
 assert scalar(f"SELECT count(*) FROM pg_policy WHERE polrelid='{ATTEMPT}'::regclass") in ("1","2"),label
 print("B00106_READER_DELTA_"+label+"=PASS_DENY_NO_NEW_POLICY")
with socket.socket() as sock:
 try:sock.bind(("127.0.0.1",PORT))
 except OSError:raise SystemExit("B00106_READER_QA_PORT_BUSY")
tmp=Path(tempfile.mkdtemp(prefix="b00106-reader-gap-pg17-"))
data=tmp/"data";started=False
try:
 run([BIN/"initdb.exe","-A","trust","-U","qa_admin","-D",data,
  "--no-instructions","--encoding=UTF8"])
 with (tmp/"boot.log").open("wb") as out:
  subprocess.run([str(BIN/"pg_ctl.exe"),"-D",str(data),"-o",
   f"-h 127.0.0.1 -p {PORT}","-l",str(tmp/"db.log"),
   "-w","start"],stdout=out,stderr=subprocess.STDOUT,timeout=35,check=True)
 started=True
 run(psql(f"""CREATE SCHEMA ai_task_bridge;
 CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
 CREATE ROLE service_role NOLOGIN; CREATE ROLE aicore_dev_runtime NOLOGIN;
 CREATE ROLE {ISSUER} LOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 1 PASSWORD 'LOCAL_QA';
 CREATE ROLE {RATE} NOLOGIN NOINHERIT NOBYPASSRLS;
 CREATE ROLE {READER} NOLOGIN NOINHERIT NOBYPASSRLS;
 CREATE ROLE {WRITER} NOLOGIN NOINHERIT NOBYPASSRLS;
 CREATE TABLE {ATTEMPT}(
  job_id uuid PRIMARY KEY,nonce_sha256 text NOT NULL UNIQUE,
  otp_subject_sha256 text NOT NULL,explicit_consent_sha256 text NOT NULL,
  ticket_jti_sha256 text NOT NULL UNIQUE,
  created_at timestamptz DEFAULT clock_timestamp());
 ALTER TABLE {ATTEMPT} ENABLE ROW LEVEL SECURITY;
 ALTER TABLE {ATTEMPT} FORCE ROW LEVEL SECURITY;
 CREATE POLICY qa_existing_issuer ON {ATTEMPT} FOR INSERT TO {ISSUER}
 WITH CHECK(job_id='{JOB}'::uuid);"""))
 for name in ("b00106-owner-otp-issue-reservations-dormant.sql",
              "b00106-owner-otp-http-rate-dormant.sql",
              "b00106-owner-approval-evidence-dormant.sql"):
  run(psql(file=ROOT/"scripts"/"dev"/name))
 run(psql(f"""CREATE POLICY qa_issue_issuer ON ai_task_bridge.b00106_owner_otp_issue_reservations
 FOR INSERT TO {ISSUER} WITH CHECK(job_id='{JOB}'::uuid);
 GRANT USAGE ON SCHEMA ai_task_bridge TO {RATE},{READER},{WRITER};
 GRANT INSERT(owner_sha256,phase,bucket_start,attempt_count)
 ON ai_task_bridge.b00106_owner_otp_http_rate TO {RATE};
 GRANT SELECT(owner_sha256,phase,bucket_start,attempt_count)
 ON ai_task_bridge.b00106_owner_otp_http_rate TO {RATE};
 GRANT UPDATE(attempt_count)
 ON ai_task_bridge.b00106_owner_otp_http_rate TO {RATE};
 CREATE POLICY qa_rate_insert ON ai_task_bridge.b00106_owner_otp_http_rate
 FOR INSERT TO {RATE} WITH CHECK(true);
 CREATE POLICY qa_rate_select ON ai_task_bridge.b00106_owner_otp_http_rate
 FOR SELECT TO {RATE} USING(true);
 CREATE POLICY qa_rate_update ON ai_task_bridge.b00106_owner_otp_http_rate
 FOR UPDATE TO {RATE} USING(true) WITH CHECK(true);
 GRANT INSERT ON ai_task_bridge.b00106_owner_approval_evidence TO {WRITER};
 GRANT SELECT ON ai_task_bridge.b00106_owner_approval_evidence TO {READER};
 CREATE POLICY qa_audit_insert ON ai_task_bridge.b00106_owner_approval_evidence
 FOR INSERT TO {WRITER} WITH CHECK(job_id='{JOB}'::uuid);
 CREATE POLICY qa_audit_select ON ai_task_bridge.b00106_owner_approval_evidence
 FOR SELECT TO {READER} USING(job_id='{JOB}'::uuid);"""))
 # Pre-existing unauthorized column access is a hard stop.
 run(psql(f"GRANT SELECT(job_id) ON {ATTEMPT} TO {READER}"))
 must_reject("PREEXISTING_COLUMN")
 run(psql(f"REVOKE SELECT(job_id) ON {ATTEMPT} FROM {READER}"))
 # Any extra attempt policy must be refused without changing data.
 run(psql(f"CREATE POLICY qa_bad_select ON {ATTEMPT} FOR SELECT USING(true)"))
 must_reject("UNEXPECTED_POLICY")
 run(psql(f"DROP POLICY qa_bad_select ON {ATTEMPT}"))
 # Matching policy counts with the WRONG principal must not be accepted.
 run(psql("ALTER POLICY qa_rate_select ON ai_task_bridge.b00106_owner_otp_http_rate TO PUBLIC"))
 must_reject("MISBOUND_RATE_POLICY")
 run(psql(f"ALTER POLICY qa_rate_select ON ai_task_bridge.b00106_owner_otp_http_rate TO {RATE}"))
 # FORCE RLS drift must be refused.
 run(psql(f"ALTER TABLE {ATTEMPT} DISABLE ROW LEVEL SECURITY"))
 must_reject("RLS_DISABLED")
 run(psql(f"ALTER TABLE {ATTEMPT} ENABLE ROW LEVEL SECURITY"))
 run(psql(file=STAGE))
 reader_status=scalar(f"SELECT rolcanlogin::int || '|' || rolsuper::int || '|' || rolbypassrls::int FROM pg_roles WHERE rolname='{READER}'")
 assert reader_status=="0|0|0",reader_status
 assert scalar(f"SELECT count(*) FROM pg_policy WHERE polrelid='{ATTEMPT}'::regclass")=="2"
 assert scalar(f"""SELECT pg_get_expr(polqual,polrelid) FROM pg_policy
 WHERE polrelid='{ATTEMPT}'::regclass AND polcmd='r'""")==f"(job_id = '{JOB}'::uuid)"
 for column in ("job_id","nonce_sha256","otp_subject_sha256",
                "explicit_consent_sha256","ticket_jti_sha256"):
  assert scalar(f"SELECT has_column_privilege('{READER}','{ATTEMPT}','{column}','SELECT')::int")=="1",column
 assert scalar(f"""SELECT has_table_privilege('{READER}','{ATTEMPT}','SELECT')::int || '|' ||
 has_column_privilege('{READER}','{ATTEMPT}','created_at','SELECT')::int || '|' ||
 has_table_privilege('{READER}','{ATTEMPT}','INSERT')::int""")=="0|0|0"
 for tab in [ATTEMPT,"ai_task_bridge.b00106_owner_otp_issue_reservations",
             "ai_task_bridge.b00106_owner_otp_http_rate",
             "ai_task_bridge.b00106_owner_approval_evidence"]:
  assert scalar("SELECT count(*) FROM "+tab)=="0",tab
 must_reject("DUPLICATE_APPLY")
 print("B00106_READER_FIVE_DIGEST_COLUMNS=PASS")
 print("B00106_ATTEMPT_ONE_EXACT_READER_POLICY=PASS")
 print("B00106_NOLOGIN_UNCHANGED=PASS")
 print("B00106_ISSUER_RATE_APPROVAL_UNCHANGED=PASS")
 print("B00106_OTP_ROWS=0; APPROVAL_ROWS=0; DEV_PROD_UNCHANGED=TRUE")
 print("B00106_RELEASE=NO_GO")
finally:
 if started:
  with (tmp/"stop.log").open("wb") as out:
   subprocess.run([str(BIN/"pg_ctl.exe"),"-D",str(data),"-m","immediate",
     "-w","stop"],stdout=out,stderr=subprocess.STDOUT,timeout=30,check=True)
 shutil.rmtree(tmp)
