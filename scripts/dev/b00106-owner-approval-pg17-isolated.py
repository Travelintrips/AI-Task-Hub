"""B001-06 disposable PostgreSQL17 TLS + SCRAM approval evidence candidate.
No CST-DEV/PROD connection, actual Owner approval, claim, or SMTP.
"""
from pathlib import Path
from datetime import datetime,timedelta,timezone
import socket,subprocess,tempfile,shutil,ipaddress
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import rsa
ROOT=Path(__file__).resolve().parents[2]
BIN=Path(r"C:\Program Files\PostgreSQL\17\bin")
PORT=55465
W="ai_task_b00106_owner_approval_writer_dev"
R="ai_task_b00106_owner_approval_reader_dev"
TABLE="ai_task_bridge.b00106_owner_approval_evidence"
SQL=ROOT/"scripts"/"dev"/"b00106-owner-approval-evidence-dormant.sql"
JOB="978fd789-c82f-487a-8a6c-ba5039f0bf5c"
def run(args,check=True,timeout=35):
 return subprocess.run([str(x) for x in args],capture_output=True,text=True,
  timeout=timeout,check=check)
def psql(statement=None,file=None,tuples=False):
 c=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1",
 "-h","127.0.0.1","-p",str(PORT),"-U","qa_admin","-d","postgres"]
 if tuples:c+=["-A","-t"]
 return c+(["-f",file] if file else ["-c",statement])
with socket.socket() as s:
 try:s.bind(("127.0.0.1",PORT))
 except OSError:raise SystemExit("B00106_APPROVAL_QA_PORT_BUSY")
root=Path(tempfile.mkdtemp(prefix="b00106-approval-tls-"))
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
 certpath=data/"server.crt";keypath=data/"server.key"
 certpath.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
 keypath.write_bytes(key.private_bytes(serialization.Encoding.PEM,
  serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
 hba=data/"pg_hba.conf"
 rules="".join(f"hostnossl postgres {role} 127.0.0.1/32 reject\n"
  f"hostssl postgres {role} 127.0.0.1/32 scram-sha-256\n" for role in [W,R])
 hba.write_text(rules+hba.read_text(encoding="utf8"),encoding="utf8")
 with (root/"startup.log").open("wb") as log:
  subprocess.run([str(BIN/"pg_ctl.exe"),"-D",str(data),"-o",
   f"-h 127.0.0.1 -p {PORT} -c ssl=on -c ssl_cert_file=server.crt -c ssl_key_file=server.key",
   "-l",str(root/"server.log"),"-w","start"],
   stdout=log,stderr=subprocess.STDOUT,check=True,timeout=35)
 started=True
 run(psql(f"CREATE SCHEMA ai_task_bridge; "
  f"CREATE ROLE {W} LOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 2 "
  "PASSWORD 'QA_ONLY_B00106_APPROVAL_WRITER_2026'; "
  f"CREATE ROLE {R} LOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 1 "
  "PASSWORD 'QA_ONLY_B00106_APPROVAL_READER_2026';"))
 run(psql(file=SQL))
 assert run(psql(f"SELECT (relrowsecurity AND relforcerowsecurity)::int "
  f"FROM pg_class WHERE oid='{TABLE}'::regclass",tuples=True)).stdout.strip()=="1"
 denied=run(psql(f"SELECT has_table_privilege('{W}','{TABLE}','INSERT')::int,"
   f"has_table_privilege('{R}','{TABLE}','SELECT')::int",tuples=True)).stdout.strip()
 assert denied=="0|0",denied
 run(psql(f"GRANT USAGE ON SCHEMA ai_task_bridge TO {W},{R}; "
  f"GRANT INSERT ON {TABLE} TO {W}; "
  f"GRANT SELECT ON {TABLE} TO {R}; "
  f"CREATE POLICY b00106_insert_qa ON {TABLE} FOR INSERT TO {W} "
  f"WITH CHECK(job_id='{JOB}'::uuid); "
  f"CREATE POLICY b00106_read_qa ON {TABLE} FOR SELECT TO {R} "
  f"USING(job_id='{JOB}'::uuid);"))
 # Recreate only the five digest fields already present in CST-DEV.
 # Reuse the existing approval READER identity, but only add exact
 # column SELECT and job-specific RLS for the isolated OTP attempt table.
 attempt="ai_task_bridge.v2_owner_nonce_intents"
 run(psql(f"""CREATE ROLE ai_task_b00106_v2_owner_issuer_dev NOLOGIN NOBYPASSRLS;
 CREATE TABLE {attempt}(
 job_id uuid PRIMARY KEY,
 nonce_sha256 text NOT NULL UNIQUE,
 otp_subject_sha256 text NOT NULL,
 explicit_consent_sha256 text NOT NULL,
 ticket_jti_sha256 text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp());
 ALTER TABLE {attempt} ENABLE ROW LEVEL SECURITY;
 ALTER TABLE {attempt} FORCE ROW LEVEL SECURITY;
 CREATE POLICY qa_issuer_insert ON {attempt}
  FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev
  WITH CHECK(job_id='{JOB}'::uuid);
 CREATE POLICY qa_reader_select ON {attempt}
  FOR SELECT TO {R} USING(job_id='{JOB}'::uuid);
 GRANT SELECT(job_id,nonce_sha256,otp_subject_sha256,
              explicit_consent_sha256,ticket_jti_sha256) ON {attempt} TO {R};
 INSERT INTO {attempt}(job_id,nonce_sha256,otp_subject_sha256,
                       explicit_consent_sha256,ticket_jti_sha256)
  VALUES('{JOB}',repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64));"""))
 rights=run(psql(
  f"SELECT has_table_privilege('{R}','{attempt}','SELECT')::int,"
  f"has_column_privilege('{R}','{attempt}','created_at','SELECT')::int,"
  f"has_column_privilege('{R}','{attempt}','nonce_sha256','SELECT')::int",
  tuples=True)).stdout.strip()
 assert rights=="0|0|1",rights
 node=run(["node",ROOT/"artifacts"/"api-server"/"src"/"lib"/
  "b00106-owner-approval-pg17-qa.mjs",certpath,str(PORT)],timeout=45,check=False)
 if node.returncode!=0:
  print("B00106_APPROVAL_PG17_NODE_FAILURE="+node.stderr[-1200:].replace(
   "QA_ONLY_B00106_APPROVAL_WRITER_2026","[REDACTED]").replace(
   "QA_ONLY_B00106_APPROVAL_READER_2026","[REDACTED]"))
  raise AssertionError("B00106_APPROVAL_PG17_NODE_FAILED")
 assert "B00106_APPROVAL_PG17_TLS_SCRAM_RLS=PASS" in node.stdout,node.stdout
 assert "OTP_ATTEMPT_INDEPENDENT_READBACK=PASS" in node.stdout,node.stdout
 assert run(psql(f"SELECT count(*) FROM {TABLE}",tuples=True)).stdout.strip()=="1"
 assert run(psql(f"SELECT count(*) FROM {attempt}",tuples=True)).stdout.strip()=="1"
 print(node.stdout.strip())
 print("PG17_TABLE_ROWS=1; IMMUTABLE_ROLE_PERMISSIONS=PASS; RELEASE=NO_GO")
finally:
 if started:
  with (root/"shutdown.log").open("wb") as log:
   subprocess.run([str(BIN/"pg_ctl.exe"),"-D",str(data),"-m","immediate",
    "-w","stop"],stdout=log,stderr=subprocess.STDOUT,timeout=30,check=True)
 shutil.rmtree(root)
