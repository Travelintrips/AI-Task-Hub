"""Disposable Postgres 17 TLS + SCRAM + RLS integration for B001-06 source.
Never connects to CST-DEV or PROD, no real SMTP, claim or credentials persisted.
"""
from pathlib import Path
from datetime import datetime,timedelta,timezone
import socket,subprocess,tempfile,shutil,ipaddress,os,sys
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import rsa
ROOT=Path(__file__).resolve().parents[2]
BIN=Path(r"C:\Program Files\PostgreSQL\17\bin")
PORT=55464
ROLE="ai_task_b00106_v2_owner_issuer_dev"
APPROVAL_READER="ai_task_b00106_owner_approval_reader_dev"
APPROVAL_WRITER="ai_task_b00106_owner_approval_writer_dev"
JOB="978fd789-c82f-487a-8a6c-ba5039f0bf5c"
SQL=ROOT/"scripts"/"dev"/"b00106-owner-otp-issue-reservations-dormant.sql"
UPGRADE=ROOT/"scripts"/"dev"/"b00106-owner-otp-issue-ttl-5min-dev.sql"
APPROVAL_SQL=ROOT/"scripts"/"dev"/"b00106-owner-approval-evidence-dormant.sql"
SCENARIO=sys.argv[1] if len(sys.argv)>1 else 'correct'
if SCENARIO not in ('correct','wrong','scope-drift','extra-grant','rls-disabled'):
 raise SystemExit('B00106_EXACT_LOCAL_TEST_SCENARIO_REQUIRED')
def run(argv,timeout=35,check=True,env=None):
 return subprocess.run([str(v) for v in argv],capture_output=True,text=True,
   timeout=timeout,check=check,env=env)
def psql(statement,as_role="qa_admin",tuples=False):
 cmd=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1","-h","127.0.0.1",
      "-p",str(PORT),"-U",as_role,"-d","postgres"]
 if tuples:cmd+=["-A","-t"]
 return [*cmd,"-c",statement]
with socket.socket() as s:
 try:s.bind(("127.0.0.1",PORT))
 except OSError:raise SystemExit("NO_GO_TEST_PORT_BUSY")
root=Path(tempfile.mkdtemp(prefix="b00106-tls-pg17-"))
data=root/"data";started=False
try:
 run([BIN/"initdb.exe","-A","trust","-U","qa_admin","-D",data,
      "--no-instructions","--encoding=UTF8"],timeout=45)
 key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
 now=datetime.now(timezone.utc)
 subject=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"localhost")])
 cert=(x509.CertificateBuilder().subject_name(subject).issuer_name(subject)
  .public_key(key.public_key()).serial_number(x509.random_serial_number())
  .not_valid_before(now-timedelta(days=1)).not_valid_after(now+timedelta(days=1))
  .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost"),
    x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]),critical=False)
  .sign(key,hashes.SHA256()))
 cert_path=data/"server.crt";key_path=data/"server.key"
 cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
 key_path.write_bytes(key.private_bytes(serialization.Encoding.PEM,
  serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
 # The first hba match forces issuer TLS + SCRAM, while admin stays local/trust.
 hba=data/"pg_hba.conf"
 hba.write_text(
   f"hostnossl postgres {ROLE} 127.0.0.1/32 reject\n"
   f"hostssl postgres {ROLE} 127.0.0.1/32 scram-sha-256\n"
   f"hostnossl postgres {APPROVAL_READER} 127.0.0.1/32 reject\n"
   f"hostssl postgres {APPROVAL_READER} 127.0.0.1/32 scram-sha-256\n"
   f"hostnossl postgres {APPROVAL_WRITER} 127.0.0.1/32 reject\n"
   f"hostssl postgres {APPROVAL_WRITER} 127.0.0.1/32 scram-sha-256\n"
   +hba.read_text(encoding="utf8"),encoding="utf8")
 with (root/"start.log").open("wb") as log:
  subprocess.run([BIN/"pg_ctl.exe","-D",data,"-o",
    f"-h 127.0.0.1 -p {PORT} -c ssl=on -c ssl_cert_file=server.crt -c ssl_key_file=server.key",
    "-l",root/"server.log","-w","start"],stdout=log,
    stderr=subprocess.STDOUT,check=True,timeout=35)
 started=True
 run(psql(f"CREATE SCHEMA ai_task_bridge; "
   "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; "
   "CREATE ROLE service_role NOLOGIN; CREATE ROLE aicore_dev_runtime NOLOGIN; "
   f"CREATE ROLE {ROLE} LOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 1 "
   "PASSWORD 'QA_ONLY_B00106_ISSUER_2026'; "
   f"CREATE ROLE {APPROVAL_WRITER} LOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 2 "
   "PASSWORD 'QA_ONLY_B00106_APPROVAL_WRITER_2026'; "
   f"CREATE ROLE {APPROVAL_READER} LOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 2 "
   "PASSWORD 'QA_ONLY_B00106_APPROVAL_READER_2026'"))
 run([BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1","-h","127.0.0.1",
  "-p",str(PORT),"-U","qa_admin","-d","postgres","-f",SQL])
 # Explicit upgrade in this disposable PG17 only; runtime constraint must
 # accept a five-minute one-shot Owner OTP without widening DB privileges.
 run([BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1","-h","127.0.0.1",
  "-p",str(PORT),"-U","qa_admin","-d","postgres","-f",UPGRADE],
  env={**os.environ,"PGOPTIONS":"-c cst.b00106_otp_ttl_dev_only=B00106_DEV_APPROVED_5MIN"})
 table="ai_task_bridge.b00106_owner_otp_issue_reservations"
 run(psql(f"GRANT USAGE ON SCHEMA ai_task_bridge TO {ROLE}; "
  f"GRANT INSERT ON {table} TO {ROLE}; "
  f"CREATE POLICY issuer_insert_qa ON {table} FOR INSERT TO {ROLE} "
  f"WITH CHECK (job_id='{JOB}'::uuid);"))
 # Recreate existing five-column B001-06 attempt table for actual one-shot
 # consumption. The real DEV role already has the same job-scoped policy.
 attempt="ai_task_bridge.v2_owner_nonce_intents"
 run(psql(f"""CREATE TABLE {attempt}(
 job_id uuid PRIMARY KEY CHECK (job_id='{JOB}'::uuid),
 nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{{64}}$'),
 otp_subject_sha256 text NOT NULL CHECK (otp_subject_sha256 ~ '^[a-f0-9]{{64}}$'),
 explicit_consent_sha256 text NOT NULL CHECK (explicit_consent_sha256 ~ '^[a-f0-9]{{64}}$'),
 ticket_jti_sha256 text NOT NULL UNIQUE CHECK (ticket_jti_sha256 ~ '^[a-f0-9]{{64}}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 ALTER TABLE {attempt} ENABLE ROW LEVEL SECURITY;
 ALTER TABLE {attempt} FORCE ROW LEVEL SECURITY;
 GRANT INSERT ON {attempt} TO {ROLE};
 CREATE POLICY issuer_attempt_insert_qa ON {attempt} FOR INSERT TO {ROLE}
 WITH CHECK (job_id='{JOB}'::uuid);"""))
 # Add an independent TLS approval reader in this DISPOSABLE database only.
 # This reader can SELECT exactly five OTP digest columns; the issuer remains
 # INSERT-only. The approval evidence table exists only for reader provenance.
 run([BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1",
  "-h","127.0.0.1","-p",str(PORT),"-U","qa_admin","-d","postgres",
  "-f",APPROVAL_SQL])
 approval="ai_task_bridge.b00106_owner_approval_evidence"
 run(psql(f"""GRANT USAGE ON SCHEMA ai_task_bridge TO {APPROVAL_READER},{APPROVAL_WRITER};
 GRANT SELECT ON {approval} TO {APPROVAL_READER};
 GRANT INSERT ON {approval} TO {APPROVAL_WRITER};
 CREATE POLICY qa_approval_reader ON {approval}
  FOR SELECT TO {APPROVAL_READER} USING(job_id='{JOB}'::uuid);
 CREATE POLICY qa_approval_writer ON {approval}
  FOR INSERT TO {APPROVAL_WRITER} WITH CHECK(job_id='{JOB}'::uuid);
 GRANT SELECT(job_id,nonce_sha256,otp_subject_sha256,
  explicit_consent_sha256,ticket_jti_sha256)
  ON {attempt} TO {APPROVAL_READER};
 CREATE POLICY qa_otp_attempt_reader ON {attempt}
  FOR SELECT TO {APPROVAL_READER} USING(job_id='{JOB}'::uuid);"""))
 # Inject each misconfiguration only in this disposable QA cluster.
 # The source reader must reject the drift, consume a correct OTP once,
 # and write zero approval evidence.
 if SCENARIO=='scope-drift':
  run(psql(f"ALTER POLICY qa_otp_attempt_reader ON {attempt} USING (true)"))
 elif SCENARIO=='extra-grant':
  run(psql(f"GRANT DELETE ON {attempt} TO {APPROVAL_READER}"))
 elif SCENARIO=='rls-disabled':
  run(psql(f"ALTER TABLE {attempt} DISABLE ROW LEVEL SECURITY"))
 # For a controlled two-connection race in this QA cluster ONLY.
 run(psql(f"ALTER ROLE {ROLE} CONNECTION LIMIT 3"))
 local_env=os.environ.copy()
 local_env.pop("PGPASSWORD",None)
 node=run(["node",ROOT/"scripts"/"dev"/"b00106-owner-otp-tls-e2e.mjs",
  cert_path,str(PORT),SCENARIO],timeout=70,env=local_env,check=False)
 if node.returncode!=0:
  print("NODE_E2E_ERROR_TAIL="+node.stderr[-1600:].replace("QA_ONLY_B00106_ISSUER_2026","[REDACTED]"))
  raise RuntimeError("NODE_E2E_FAILURE")
 print(node.stdout.strip())
 if SCENARIO=='correct':
  assert "B00106_PG17_TLS_DIRECT_ISSUER_REAL_E2E" in node.stdout
  assert '"auditCandidateIndependentlyRead":true' in node.stdout
 elif SCENARIO=='wrong':
  assert "B00106_PG17_WRONG_OTP_ONE_SHOT_BURN" in node.stdout
  assert '"oneShotAttemptBurned":true' in node.stdout
  assert '"auditCandidateRows":0' in node.stdout
 elif SCENARIO=='rls-disabled':
  assert "B00106_PG17_READER_MISCONFIG_DENIED" in node.stdout
  assert '"rejectedBeforeAttempt":true' in node.stdout
  assert '"oneShotAttemptBurned":false' in node.stdout
  assert '"auditCandidateRows":0' in node.stdout
 else:
  assert "B00106_PG17_READER_MISCONFIG_DENIED" in node.stdout
  assert '"independentReaderDenied":true' in node.stdout
  assert '"auditCandidateRows":0' in node.stdout
 count=run(psql(f"SELECT count(*) FROM {table}",tuples=True)).stdout.strip()
 assert count=="1",f"INVALID_ISSUE_ROW_COUNT_{count}"
 attempt_count=run(psql("SELECT count(*) FROM ai_task_bridge.v2_owner_nonce_intents",tuples=True)).stdout.strip()
 expected_attempt='0' if SCENARIO=='rls-disabled' else '1'
 assert attempt_count==expected_attempt,f"INVALID_ATTEMPT_ROW_COUNT_{attempt_count}"
 rights=run(psql(f"SELECT has_table_privilege('{ROLE}','{table}','SELECT')::int,"
  f"has_table_privilege('{ROLE}','{table}','UPDATE')::int,"
  f"has_table_privilege('{ROLE}','{table}','DELETE')::int",
  tuples=True)).stdout.strip()
 assert rights=="0|0|0",rights
 attempt_rights=run(psql(f"SELECT has_table_privilege('{ROLE}','ai_task_bridge.v2_owner_nonce_intents','SELECT')::int,"
  f"has_table_privilege('{ROLE}','ai_task_bridge.v2_owner_nonce_intents','UPDATE')::int,"
  f"has_table_privilege('{ROLE}','ai_task_bridge.v2_owner_nonce_intents','DELETE')::int",tuples=True)).stdout.strip()
 assert attempt_rights=="0|0|0",attempt_rights
 audit_count=run(psql(f"SELECT count(*) FROM {approval}",tuples=True)).stdout.strip()
 expected_audit='1' if SCENARIO=='correct' else '0'
 assert audit_count==expected_audit,f"INVALID_AUDIT_CANDIDATE_ROWS_{audit_count}"
 writer_rights=run(psql(f"SELECT has_table_privilege('{APPROVAL_WRITER}','{approval}','SELECT')::int,"
  f"has_table_privilege('{APPROVAL_WRITER}','{approval}','UPDATE')::int,"
  f"has_table_privilege('{APPROVAL_WRITER}','{approval}','DELETE')::int",tuples=True)).stdout.strip()
 assert writer_rights=="0|0|0",writer_rights
 reader_rights=run(psql(f"SELECT has_table_privilege('{APPROVAL_READER}','{approval}','INSERT')::int,"
  f"has_table_privilege('{APPROVAL_READER}','{approval}','UPDATE')::int,"
  f"has_table_privilege('{APPROVAL_READER}','{approval}','DELETE')::int",tuples=True)).stdout.strip()
 assert reader_rights=="0|0|0",reader_rights
 print("POSTGRES17_TLS_SCRAM_FORCE_RLS_ISSUER_AND_ATTEMPT=PASS")
 replay='N/A_ATTEMPT_BLOCKED' if SCENARIO=='rls-disabled' else 'TRUE'
 print(f"SCENARIO={SCENARIO}; ISSUE_ROWS=1; ATTEMPT_ROWS={attempt_count}; AUDIT_CANDIDATE_ROWS={audit_count}; REPLAY_DENIED={replay}; NO_SELECT_UPDATE_DELETE=TRUE; NO_REAL_EMAIL=TRUE; DEV_PROD_UNCHANGED=TRUE")
finally:
 if started:
  with (root/"stop.log").open("wb") as log:
   subprocess.run([BIN/"pg_ctl.exe","-D",data,"-m","immediate","-w","stop"],
    stdout=log,stderr=subprocess.STDOUT,timeout=30,check=True)
 shutil.rmtree(root)
