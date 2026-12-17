"""B001-06 disposable PostgreSQL17: one issue reservation before email.
No CST-DEV or PROD connection. All roles and grants are QA-local.
"""
from pathlib import Path
import socket,subprocess,tempfile,shutil,os
BIN=Path(r"C:\Program Files\PostgreSQL\17\bin")
ROOT=Path(__file__).resolve().parents[2]
SQL=ROOT/"scripts"/"dev"/"b00106-owner-otp-issue-reservations-dormant.sql"
UPGRADE=ROOT/"scripts"/"dev"/"b00106-owner-otp-issue-ttl-5min-dev.sql"
PORT=55463
JOB="978fd789-c82f-487a-8a6c-ba5039f0bf5c"
ROLE="b00106_issue_local_qa"
def run(*args,timeout=25,check=True,env=None):
    return subprocess.run([str(x) for x in args],capture_output=True,text=True,
         timeout=timeout,check=check,env=env)
def psql(statement=None,user="qa_admin",file=None,tuples=False):
    args=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1",
        "-h","127.0.0.1","-p",str(PORT),"-U",user,"-d","postgres"]
    if tuples:args+=["-A","-t"]
    return [*args,* (["-f",file] if file is not None else ["-c",statement])]
with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as sock:
    try:sock.bind(("127.0.0.1",PORT))
    except OSError:raise SystemExit("NO_GO_RESERVED_TEST_PORT")
root=Path(tempfile.mkdtemp(prefix="b00106-issue-pg17-"))
data=root/"data"
started=False
try:
    run(BIN/"initdb.exe","-A","trust","-U","qa_admin","-D",data,
        "--no-instructions","--encoding=UTF8",timeout=40)
    with (root/"start.log").open("wb") as log:
        subprocess.run([BIN/"pg_ctl.exe","-D",data,"-o",f"-h 127.0.0.1 -p {PORT}",
          "-l",root/"server.log","-w","start"],
          stdout=log,stderr=subprocess.STDOUT,timeout=25,check=True)
    started=True
    run(*psql(f"CREATE SCHEMA ai_task_bridge; CREATE ROLE {ROLE} LOGIN NOINHERIT NOBYPASSRLS; "
      "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; "
      "CREATE ROLE service_role NOLOGIN; CREATE ROLE aicore_dev_runtime NOLOGIN; "
      "CREATE ROLE ai_task_b00106_v2_owner_issuer_dev NOLOGIN NOBYPASSRLS;"))
    run(*psql(file=SQL))
    table="ai_task_bridge.b00106_owner_otp_issue_reservations"
    assert run(*psql(
      f"SELECT (relrowsecurity AND relforcerowsecurity)::int FROM pg_class WHERE oid='{table}'::regclass",
      tuples=True)).stdout.strip()=="1"
    # The old 90s constraint is retained until an explicit DEV-only
    # migration. Never silently widen PROD or bypass the role/RLS policy.
    denied_upgrade=run(*psql(file=UPGRADE),check=False)
    assert denied_upgrade.returncode!=0,"MIGRATION_MUST_FAIL_WITHOUT_DEV_ACK"
    sqlenv=os.environ.copy()
    sqlenv["PGOPTIONS"]="-c cst.b00106_otp_ttl_dev_only=B00106_DEV_APPROVED_5MIN"
    run(*psql(file=UPGRADE),env=sqlenv)
    statement=(f"INSERT INTO {table} "
      "(job_id,owner_id_sha256,owner_session_sha256,review_sha256,ticket_id_sha256,nonce_sha256,expires_at) "
      f"VALUES ('{JOB}',repeat('a',64),repeat('b',64),repeat('c',64),"
      "repeat('d',64),repeat('e',64),clock_timestamp()+interval '299 seconds') "
      "ON CONFLICT DO NOTHING")
    denied=run(*psql(statement,user=ROLE),check=False)
    assert denied.returncode!=0,"DEFAULT DENY NOT ENFORCED"
    run(*psql(f"GRANT USAGE ON SCHEMA ai_task_bridge TO {ROLE}; "
      f"GRANT INSERT ON {table} TO {ROLE}; "
      f"CREATE POLICY qa_only ON {table} FOR INSERT TO {ROLE} "
      f"WITH CHECK (job_id='{JOB}'::uuid);"))
    too_long=run(*psql(statement.replace("299 seconds","301 seconds"),user=ROLE),
      check=False)
    assert too_long.returncode!=0,"OTP_ISSUE_MUST_EXPIRE_WITHIN_5_MINUTES"
    first=subprocess.Popen([str(x) for x in psql(statement,user=ROLE)],
                           stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    second=subprocess.Popen([str(x) for x in psql(statement,user=ROLE)],
                            stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    a,ae=first.communicate(timeout=20);b,be=second.communicate(timeout=20)
    assert first.returncode==second.returncode==0,(ae[:200],be[:200])
    assert sorted([a.strip(),b.strip()])==["INSERT 0 0","INSERT 0 1"],(a,b)
    count=run(*psql(f"SELECT count(*) FROM {table}",tuples=True)).stdout.strip()
    assert count=="1",count
    # A new attempt cannot write under the same job even with a fresh ticket.
    duplicate=statement.replace("repeat('d',64)","repeat('f',64)")
    assert run(*psql(duplicate,user=ROLE)).stdout.strip()=="INSERT 0 0"
    print("B00106_ISSUE_PG17=PASS_DEFAULT_DENY_AND_ONE_RESERVATION")
    print("DEV_ONLY_5MIN_MIGRATION=PASS; 299S=ALLOW; 301S=DENY")
    print("ONE_INSERT=1; SECOND_INSERT=0; REISSUE=0; ROWS=1; NO_SMTP=TRUE")
    print("DEV_PROD_UNCHANGED=TRUE; CLAIM=FALSE; RELEASE=NO_GO")
finally:
    if started:
        with (root/"stop.log").open("wb") as log:
            subprocess.run([BIN/"pg_ctl.exe","-D",data,"-m","immediate","-w","stop"],
              stdout=log,stderr=subprocess.STDOUT,timeout=25,check=True)
    shutil.rmtree(root)
