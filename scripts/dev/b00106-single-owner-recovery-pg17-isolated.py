"""CST-DEV B001-06 recovery-generation dormant table QA.
Disposable local 127.0.0.1 PostgreSQL17 only. Never DEV/PROD.
"""
from pathlib import Path
import socket,subprocess,tempfile,shutil
BIN=Path(r"C:\Program Files\PostgreSQL\17\bin")
ROOT=Path(__file__).resolve().parents[2]
SQL=ROOT/"scripts"/"dev"/"b00106-single-owner-recovery-generations-dormant.sql"
PORT=55462
JOB="978fd789-c82f-487a-8a6c-ba5039f0bf5c"
ROLE="recovery_qa_only"
def run(*args, timeout=30, check=True):
    return subprocess.run([str(x) for x in args],capture_output=True,
        text=True,timeout=timeout,check=check)
def psql(sql=None,role="qa_admin",file=None,tuples=False):
    args=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1",
        "-h","127.0.0.1","-p",str(PORT),"-U",role,"-d","postgres"]
    if tuples:args+=["-A","-t"]
    return [*args,*(["-f",file] if file is not None else ["-c",sql])]
with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as sock:
    try:sock.bind(("127.0.0.1",PORT))
    except OSError:raise SystemExit("QA_PORT_IN_USE_NO_GO")
temp=Path(tempfile.mkdtemp(prefix="b00106-recovery-dormant-pg17-"))
data=temp/"data"
started=False
try:
    run(BIN/"initdb.exe","-A","trust","-U","qa_admin","-D",data,
        "--no-instructions","--encoding=UTF8",timeout=40)
    # Windows postgres child inherits stdio handles; use files, not PIPE.
    with (temp/"start.log").open("wb") as log:
        subprocess.run([BIN/"pg_ctl.exe","-D",data,"-o",f"-h 127.0.0.1 -p {PORT}",
            "-l",temp/"postgres.log","-w","start"],
            stdout=log,stderr=subprocess.STDOUT,timeout=25,check=True)
    started=True
    run(*psql(f"CREATE SCHEMA ai_task_bridge; CREATE ROLE {ROLE} LOGIN NOINHERIT NOBYPASSRLS;"))
    run(*psql(file=SQL))
    table="ai_task_bridge.b00106_owner_otp_recovery_generations"
    verified=run(*psql(
      f"SELECT (relrowsecurity AND relforcerowsecurity)::int FROM pg_class WHERE oid='{table}'::regclass",
      tuples=True)).stdout.strip()
    assert verified=="1",f"RLS NOT FORCE {verified!r}"
    allowed=run(*psql(
      f"SELECT has_table_privilege('{ROLE}','{table}','INSERT')::int",tuples=True)).stdout.strip()
    assert allowed=="0",f"DORMANT ROLE HAS INSERT {allowed}"
    insert=(f"INSERT INTO {table} "
      "(job_id,generation,previous_attempt_sha256,owner_stepup_sha256,review_sha256,nonce_sha256,ticket_jti_sha256) "
      f"VALUES ('{JOB}',2,repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64),repeat('e',64)) "
      "ON CONFLICT DO NOTHING")
    denied=run(*psql(insert,role=ROLE),check=False)
    assert denied.returncode!=0,"DORMANT ROLE UNEXPECTEDLY COULD WRITE"
    # TEST-ONLY grant and policy in disposable cluster; not in migration.
    run(*psql(f"GRANT USAGE ON SCHEMA ai_task_bridge TO {ROLE}; "
      f"GRANT INSERT ON {table} TO {ROLE}; "
      f"CREATE POLICY isolated_generation_two ON {table} FOR INSERT TO {ROLE} "
      f"WITH CHECK (job_id='{JOB}'::uuid AND generation=2);"))
    a=subprocess.Popen([str(x) for x in psql(insert,role=ROLE)],
         stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    b=subprocess.Popen([str(x) for x in psql(insert,role=ROLE)],
         stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    ao,ae=a.communicate(timeout=20);bo,be=b.communicate(timeout=20)
    assert a.returncode==b.returncode==0,(ae[:200],be[:200])
    assert sorted([ao.strip(),bo.strip()])==["INSERT 0 0","INSERT 0 1"],(ao,bo)
    count=run(*psql(f"SELECT count(*) FROM {table}",tuples=True)).stdout.strip()
    assert count=="1",count
    unauthorized=run(*psql(insert.replace("',2,", "',1,"),role=ROLE),check=False)
    assert unauthorized.returncode!=0,"GENERATION ONE WAS NOT REJECTED"
    print("B00106_RECOVERY_PG17=PASS_DORMANT_DENY_AND_ONE_CONCURRENT_INSERT")
    print("FORCE_RLS=TRUE; DEFAULT_WRITER_DENIED=TRUE; GENERATION2_ROWS=1")
    print("DEV_PROD_UNCHANGED=TRUE; CLAIM=FALSE; RELEASE=NO_GO")
finally:
    if started:
        with (temp/"stop.log").open("wb") as log:
            subprocess.run([BIN/"pg_ctl.exe","-D",data,"-m","immediate","-w","stop"],
                stdout=log,stderr=subprocess.STDOUT,timeout=25,check=True)
    shutil.rmtree(temp)
