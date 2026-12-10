"""B001-06 v2 event13: disposable PostgreSQL 17 one-shot RLS transaction QA.
NO hosted connection, OTP, real Ed25519 signer, lease, worker, result or ACK.
The dormant NOLOGIN role is exercised ONLY via local superuser session
impersonation. This is NOT proof of a Windows custodian OS identity.
"""
import json
import hashlib
import socket
import subprocess
import tempfile
import shutil
import os
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

ROOT = Path(__file__).resolve().parents[2]
BIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
MIGRATION = ROOT / "scripts" / "dev" / "b00106-v2-custodian-event13-dormant-rls.isolated.sql"
ROLE = "ai_task_b00106_v2_custodian_event_writer_dev"
DATABASE = "b00106_event13_isolated_20261207"
TABLE = "ai_task_bridge.job_events"
JOB = "978fd789-c82f-487a-8a6c-ba5039f0bf5c"
EVENT_ID = "b00106-postnative-v2-custodian:" + JOB
SCOPE = "CST-DEV-B00106-POSTNATIVE-V2"
POLICY_DIGEST = "9d410b49697885adbeef1a1ddc081cfa9113c55e7c478ea117e42be1b4d82c6c"
for prog in ("initdb.exe", "pg_ctl.exe", "psql.exe"):
    assert (BIN / prog).is_file(), "POSTGRES17_LOCAL_INSTALL_REQUIRED"
assert MIGRATION.is_file()

with socket.socket() as listening:
    listening.bind(("127.0.0.1", 0))
    PORT = listening.getsockname()[1]

def command(*args, timeout=35, check=True, env=None, quiet=False):
    output=({"stdout":subprocess.DEVNULL,"stderr":subprocess.DEVNULL}
            if quiet else {"capture_output":True,"text":True})
    return subprocess.run([str(x) for x in args],
      timeout=timeout, check=check, env=env, **output)

def psql(sql=None, *, database=DATABASE, file=None, tuples=False,
         check=True, env=None):
    args=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1",
      "-h","127.0.0.1","-p",str(PORT),"-U","qa_admin","-d",database]
    args.extend(["-v","VERBOSITY=verbose"])
    if tuples: args.extend(["-At"])
    if file:args.extend(["-f",file])
    else:args.extend(["-c",sql])
    return command(*args,check=check,env=env)

def forbidden(sql):
    outcome=psql(sql,check=False)
    assert outcome.returncode!=0, "UNAUTHORIZED_EVENT13_ALLOWED"

# Only exact hard-coded local event13 shape; no private keys, production
# credentials or user input. DB signature regex is NOT Ed25519 validation.
def event_payload(sig="A"*86, scope=SCOPE):
    return json.dumps({"scope":scope,"authProof":{"version":1,
      "nonce":"synthetic_qa_local_only_not_a_valid_production_nonce",
      "signature":sig}},separators=(",",":"))

def insert(*, event_id=EVENT_ID,kind="B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED",
           sender="cst-dev-independent-source-verifier",job=JOB,
           payload=None,role=ROLE):
    data=json.dumps(payload or json.loads(event_payload()),separators=(",",":"))
    # QA constants are JSON encoded and do not contain SQL meta characters.
    assert "'" not in data
    sql=(f"SET SESSION AUTHORIZATION {role}; "
         f"INSERT INTO {TABLE}(job_id,event_id,kind,sender,payload) "
         f"VALUES ('{job}'::uuid,'{event_id}','{kind}','{sender}',"
         f"'{data}'::jsonb);")
    return psql(sql,check=False)

tmp=Path(tempfile.mkdtemp(prefix="b00106-v2-event13-pg17-"))
data=tmp/"data"
started=False
try:
    command(BIN/"initdb.exe","-A","trust","-U","qa_admin","-D",data,
        "--no-instructions","--encoding=UTF8",timeout=40)
    command(BIN/"pg_ctl.exe","-D",data,"-o",f"-h 127.0.0.1 -p {PORT}",
        "-l",tmp/"postgres.log","-w","start",timeout=35,quiet=True)
    started=True
    psql(f"CREATE DATABASE {DATABASE}",database="postgres")
    setup=f"""
    CREATE SCHEMA ai_task_bridge;
    CREATE ROLE qa_ack NOLOGIN;
    CREATE ROLE qa_fail NOLOGIN;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE TABLE {TABLE}(
      id uuid NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
      job_id uuid NOT NULL,
      event_id text NOT NULL UNIQUE,
      kind text NOT NULL,
      sender text NOT NULL,
      payload jsonb NOT NULL DEFAULT '{{}}'::jsonb,
      received_at timestamptz NOT NULL DEFAULT now());
    ALTER TABLE {TABLE} ENABLE ROW LEVEL SECURITY;
    ALTER TABLE {TABLE} FORCE ROW LEVEL SECURITY;
    CREATE POLICY b00106_ack_event_insert ON {TABLE}
      FOR INSERT TO qa_ack WITH CHECK (false);
    CREATE POLICY b00106_failure_nonce_insert ON {TABLE}
      FOR INSERT TO qa_fail WITH CHECK (false);
    INSERT INTO {TABLE}(job_id,event_id,kind,sender)
      SELECT '{JOB}'::uuid,'historical-'||g::text,'HISTORICAL','synthetic-archive'
      FROM generate_series(1,12) g;
    """
    psql(setup)
    pin=os.environ.copy()
    pin["PGOPTIONS"]="-c cst.b00106_isolated_admission=LOCAL_PG17_ONLY"
    psql(file=MIGRATION,env=pin)
    roles=psql(f"SELECT rolcanlogin::int,rolconnlimit FROM pg_roles "
      f"WHERE rolname='{ROLE}'",tuples=True).stdout.strip()
    assert roles=="0|0","ACTUAL_ROLE_NOT_DORMANT"
    perms=psql(f"""SELECT
      has_table_privilege('{ROLE}','{TABLE}','SELECT')::int,
      has_table_privilege('{ROLE}','{TABLE}','INSERT')::int,
      has_column_privilege('{ROLE}','{TABLE}','payload','INSERT')::int,
      has_table_privilege('{ROLE}','{TABLE}','UPDATE')::int,
      has_table_privilege('{ROLE}','{TABLE}','DELETE')::int""",
      tuples=True).stdout.strip()
    assert perms=="0|0|1|0|0",perms
    actual_policy=psql(f"""SELECT pg_get_expr(polwithcheck,polrelid)
      FROM pg_policy WHERE polrelid='{TABLE}'::regclass
      AND polname='b00106_v2_custodian_event13_insert_dev'""",
      tuples=True).stdout.strip()
    assert hashlib.sha256(actual_policy.encode()).hexdigest()==POLICY_DIGEST, (
      "PINNED_PG17_POLICY_FINGERPRINT_DRIFT")
    # Direct network LOGIN is disabled, and the SQL role has no SELECT.
    login_attempt=command(BIN/"psql.exe","-X","-w",
      "-h","127.0.0.1","-p",PORT,"-U",ROLE,"-d",DATABASE,
      "-c","SELECT 1",check=False)
    assert login_attempt.returncode!=0,"NOLOGIN_ROLE_BECAME_CONNECTABLE"
    forbidden(f"SET SESSION AUTHORIZATION {ROLE};SELECT * FROM {TABLE}")
    forbidden(f"SET SESSION AUTHORIZATION {ROLE};UPDATE {TABLE} SET kind='FORGED'")
    forbidden(f"SET SESSION AUTHORIZATION {ROLE};DELETE FROM {TABLE}")
    forbidden(f"SET SESSION AUTHORIZATION anon;"
      f"INSERT INTO {TABLE}(job_id,event_id,kind,sender,payload) "
      f"VALUES('{JOB}','{EVENT_ID}','B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED',"
      "'cst-dev-independent-source-verifier','{}')")
    for changes in [
      {"event_id":"forged-event13"},
      {"kind":"JOB_CLAIMED"},
      {"sender":"OWNER"},
      {"job":"11111111-1111-4111-8111-111111111111"},
      {"payload":json.loads(event_payload(scope="CST-PROD"))},
      {"payload":json.loads(event_payload(sig="short"))},
    ]:
        trial=insert(**changes)
        assert trial.returncode!=0,"WRONG_RLS_SCOPE_ACCEPTED"
    # Two synthetic QA sessions race ONE unique event_id.
    with ThreadPoolExecutor(max_workers=2) as pool:
        output=list(pool.map(lambda _:insert(),range(2)))
    winners=[x for x in output if x.returncode==0]
    denials=[x for x in output if x.returncode!=0]
    assert len(winners)==1 and "INSERT 0 1" in winners[0].stdout, (
      "CONCURRENT_INSERT_MUST_HAVE_ONE_WINNER")
    assert len(denials)==1 and "23505" in denials[0].stderr, (
      "CONCURRENT_DUPLICATE_MUST_RAISE_23505")
    replay=insert()
    assert replay.returncode!=0 and "23505" in replay.stderr, (
      "EVENT13_REPLAY_MUST_RAISE_23505")
    # Independently read actual row as isolated fixture's privileged QA admin.
    row=psql(f"""SELECT count(*)::int,
      count(DISTINCT event_id)::int,
      count(*) FILTER (WHERE kind='JOB_CLAIMED')::int
      FROM {TABLE} WHERE job_id='{JOB}'::uuid""",tuples=True).stdout.strip()
    assert row=="13|13|0",row
    event=psql(f"""SELECT job_id::text,event_id,kind,sender,
      (payload->>'scope'),(payload#>>'{{authProof,version}}'),
      length(payload#>>'{{authProof,signature}}')
      FROM {TABLE} WHERE event_id='{EVENT_ID}'""",tuples=True).stdout.strip()
    assert event==(f"{JOB}|{EVENT_ID}|B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED|"
      "cst-dev-independent-source-verifier|"+SCOPE+"|1|86"),event
    assert psql(f"SELECT count(*) FROM {TABLE} WHERE kind='JOB_CLAIMED'",
      tuples=True).stdout.strip()=="0"
    print("B00106_EVENT13_PG17_ATOMIC_INSERT=PASS")
    print("RLS_PIN=PASS; NOLOGIN=PASS; FIVE_COLUMNS_ONLY=PASS")
    print("WRONG_JOB_KIND_SENDER_SCOPE_SIGNATURE_FORMAT=DENIED")
    print("CONCURRENT_EVENT13_ONE_INSERT=PASS; REPLAY=DENIED; NO_CLAIM=TRUE")
    print("CRYPTOGRAPHIC_SIGNER_OS_IDENTITY=NOT_TESTED; REAL_DB_EVENT13=NOT_ISSUED")
    print("CST_DEV_PROD_DATABASE_UNCHANGED=TRUE; WORKER_ACK=NO_GO")
finally:
    if started:
        command(BIN/"pg_ctl.exe","-D",data,"-m","immediate",
          "-w","stop",timeout=30,check=False,quiet=True)
    shutil.rmtree(tmp,ignore_errors=True)
