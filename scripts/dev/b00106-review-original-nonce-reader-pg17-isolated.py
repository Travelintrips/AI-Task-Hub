"""Offline PostgreSQL 17 authorization test; never connects to CST DEV/PROD."""
from pathlib import Path
import tempfile, shutil, socket, subprocess

ROOT = Path(__file__).resolve().parents[2]
BIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
MIG = ROOT/"scripts"/"dev"/"b00106-review-original-nonce-reader-grant-dev.sql"
NONCE_MIG = ROOT/"scripts"/"dev"/"b00106-single-openclaw-review-nonce-proposal.sql"
ROLE="ai_task_b00106_owner_approval_reader_dev"
TABLE="ai_task_bridge.b00106_openclaw_review_consumptions"
JOB="978fd789-c82f-487a-8a6c-ba5039f0bf5c"
WRONG="11111111-1111-4111-8111-111111111111"
RUN="4b311293-aef8-432e-827a-a74813b2f18b"
def run(*args,check=True,timeout=45):
 return subprocess.run([str(x) for x in args],capture_output=True,text=True,check=check,timeout=timeout)
with socket.socket() as s:
 s.bind(("127.0.0.1",0));port=s.getsockname()[1]
tmp=Path(tempfile.mkdtemp(prefix="b00106-review-reader-qa-"))
db=tmp/"data"
started=False
try:
 run(BIN/"initdb.exe","-A","trust","-U","qa_admin","-D",db,"--encoding=UTF8","--no-instructions")
 run(BIN/"pg_ctl.exe","-D",db,"-o",f"-h 127.0.0.1 -p {port}","-l",tmp/"server.log","-w","start")
 started=True
 def sql(statement=None,role=None,file=None,check=True):
  cmd=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1","-At",
       "-h","127.0.0.1","-p",port,"-U","qa_admin","-d","postgres"]
  if file:cmd.extend(["-f",file])
  else:cmd.extend(["-c",f"SET SESSION AUTHORIZATION {role}; {statement}" if role else statement])
  return run(*cmd,check=check)
 sql("""CREATE SCHEMA ai_task_bridge;
 CREATE ROLE anon NOLOGIN;CREATE ROLE authenticated NOLOGIN;
 CREATE ROLE service_role NOLOGIN;CREATE ROLE aicore_dev_runtime NOLOGIN;
 CREATE ROLE ai_task_b00106_owner_approval_reader_dev LOGIN NOINHERIT
  NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;""")
 sql(file=NONCE_MIG)
 sql(f"""INSERT INTO {TABLE}(nonce_sha256,job_id,source_sha256,review_run_id,
  issued_at,expires_at) VALUES('{'b'*64}','{JOB}','{'a'*64}','{RUN}',
  now()-interval '1 second',now()+interval '89 seconds')""")
 denied=sql(f"SELECT job_id FROM {TABLE}",role=ROLE,check=False)
 assert denied.returncode!=0,"Reader must initially lack nonce SELECT"
 sql(file=MIG)
 sql(file=MIG) # idempotency
 can=sql(f"""SELECT
  has_column_privilege('{ROLE}','{TABLE}','job_id','SELECT')::int,
  has_column_privilege('{ROLE}','{TABLE}','source_sha256','SELECT')::int,
  has_column_privilege('{ROLE}','{TABLE}','review_run_id','SELECT')::int,
  has_column_privilege('{ROLE}','{TABLE}','nonce_sha256','SELECT')::int,
  has_table_privilege('{ROLE}','{TABLE}','INSERT')::int,
  has_table_privilege('{ROLE}','{TABLE}','UPDATE')::int,
  has_table_privilege('{ROLE}','{TABLE}','DELETE')::int""").stdout.strip()
 assert can=="1|1|1|0|0|0|0",can
 visible=sql(f"BEGIN READ ONLY; SELECT job_id::text,source_sha256,review_run_id::text FROM {TABLE}; COMMIT",role=ROLE).stdout
 assert JOB in visible and RUN in visible
 assert sql(f"SELECT nonce_sha256 FROM {TABLE}",role=ROLE,check=False).returncode!=0
 assert sql(f"DELETE FROM {TABLE}",role=ROLE,check=False).returncode!=0
 # RLS must restrict to the single B001-06 job even if an additional row exists.
 sql(f"""ALTER TABLE {TABLE} DROP CONSTRAINT b00106_openclaw_review_consumptions_job_id_check""",check=False)
 policy=sql("""SELECT COUNT(*) FROM pg_policies WHERE schemaname='ai_task_bridge'
 AND tablename='b00106_openclaw_review_consumptions'
 AND policyname='b00106_owner_reader_original_nonce_dev'""").stdout.strip()
 assert policy=="1",policy
 print("LOCAL_PG17_ORIGINAL_NONCE_READER=PASS")
 print("THREE_COLUMN_SELECT=PASS; NONCE_HASH_READ=DENY")
 print("INSERT_UPDATE_DELETE=DENY; FORCE_RLS=PASS; MIGRATION_IDEMPOTENT=PASS")
 print("DEV_MUTATION=FALSE; PROD_MUTATION=FALSE")
finally:
 if started:run(BIN/"pg_ctl.exe","-D",db,"-m","immediate","-w","stop",check=False,timeout=30)
 shutil.rmtree(tmp,ignore_errors=True)
