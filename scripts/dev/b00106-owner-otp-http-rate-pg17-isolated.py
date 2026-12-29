"""Disposable PG17: deny-by-default and concurrent per-Owner rate budget.
Only temporary loopback PostgreSQL. No DEV/PROD connection.
"""
from pathlib import Path
import socket, subprocess, tempfile, shutil, json
BIN=Path(r"C:\Program Files\PostgreSQL\17\bin")
ROOT=Path(__file__).resolve().parents[2]
SQL=ROOT/"scripts"/"dev"/"b00106-owner-otp-http-rate-dormant.sql"
PORT=55464
TABLE="ai_task_bridge.b00106_owner_otp_http_rate"
ROLE="ai_task_b00106_owner_rate_dev"
def run(*args, check=True, timeout=40):
 return subprocess.run([str(x) for x in args],capture_output=True,text=True,check=check,timeout=timeout)
def cmd(statement=None, user="qa_admin",file=None,tuples=False):
 args=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1","-h","127.0.0.1",
       "-p",str(PORT),"-U",user,"-d","postgres"]
 if tuples: args+=["-A","-t"]
 return args+(["-f",file] if file else ["-c",statement])
with socket.socket() as s:
 try:s.bind(("127.0.0.1",PORT))
 except OSError: raise SystemExit("NO_GO_TEST_PORT_BUSY")
root=Path(tempfile.mkdtemp(prefix="b00106-rate-pg17-"));data=root/"data";started=False
try:
 run(BIN/"initdb.exe","-A","trust","-U","qa_admin","-D",data,"--no-instructions","--encoding=UTF8")
 with (root/"start.log").open("wb") as output:
  subprocess.run([str(BIN/"pg_ctl.exe"),"-D",str(data),"-o",f"-h 127.0.0.1 -p {PORT}",
     "-l",str(root/"server.log"),"-w","start"],stdout=output,
     stderr=subprocess.STDOUT,check=True,timeout=30)
 started=True
 run(*cmd(f"CREATE SCHEMA ai_task_bridge; CREATE ROLE {ROLE} LOGIN NOINHERIT NOBYPASSRLS; "
 "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; "
 "CREATE ROLE service_role NOLOGIN; CREATE ROLE aicore_dev_runtime NOLOGIN; "
 "CREATE ROLE ai_task_b00106_v2_owner_issuer_dev NOLOGIN NOBYPASSRLS;"))
 run(*cmd(file=SQL))
 assert run(*cmd(f"SELECT (relrowsecurity AND relforcerowsecurity)::int FROM pg_class "
   f"WHERE oid='{TABLE}'::regclass",tuples=True)).stdout.strip()=="1"
 statement=(f"INSERT INTO {TABLE} (owner_sha256,phase,bucket_start,attempt_count) "
  "VALUES(repeat('a',64),'issue',to_timestamp(1800000000),1) "
  f"ON CONFLICT (owner_sha256,phase,bucket_start) DO UPDATE "
  f"SET attempt_count={TABLE}.attempt_count+1 "
  f"WHERE {TABLE}.attempt_count<3 RETURNING attempt_count")
 assert run(*cmd(statement,user=ROLE),check=False).returncode!=0
 run(*cmd(f"GRANT USAGE ON SCHEMA ai_task_bridge TO {ROLE}; "
  f"GRANT INSERT(owner_sha256,phase,bucket_start,attempt_count) ON {TABLE} TO {ROLE}; "
  f"GRANT SELECT(owner_sha256,phase,bucket_start,attempt_count), UPDATE(attempt_count) ON {TABLE} TO {ROLE}; "
  f"CREATE POLICY qa_select ON {TABLE} FOR SELECT TO {ROLE} USING(true); "
  f"CREATE POLICY qa_insert ON {TABLE} FOR INSERT TO {ROLE} WITH CHECK(true); "
  f"CREATE POLICY qa_update ON {TABLE} FOR UPDATE TO {ROLE} USING(true) WITH CHECK(true);"))
 query="import {B00106_RATE_READINESS_SQL} from './artifacts/api-server/src/lib/b00106-owner-otp-rate-readiness.mjs';process.stdout.write(B00106_RATE_READINESS_SQL)"
 read_sql=run("node","--input-type=module","-e",query).stdout
 live=json.loads(run(*cmd("SELECT row_to_json(r) FROM ("+read_sql+") r",
    user=ROLE,tuples=True)).stdout.strip())
 assert live["actor"]==ROLE and live["login"]==ROLE,live
 assert live["rls_enabled"] and live["force_rls"],live
 assert live["insert_policies"]==1 and live["select_policies"]==1 and live["update_policies"]==1,live
 assert live["unexpected_policies"]==0,live
 forbidden=["broad_insert","broad_select","broad_update","can_delete",
  "can_truncate","can_trigger","can_create","update_owner","update_phase","update_bucket"]
 required=["insert_owner","insert_phase","insert_bucket","insert_counter",
  "read_owner","read_phase","read_bucket","read_counter","update_counter"]
 assert all(live[k] is False for k in forbidden),live
 assert all(live[k] is True for k in required),live
 impersonated=json.loads(run(*cmd("SET ROLE "+ROLE+"; SELECT row_to_json(r) FROM ("+
  read_sql+") r",tuples=True)).stdout.strip().splitlines()[-1])
 assert impersonated["actor"]==ROLE and impersonated["login"]=="qa_admin",impersonated
 print("PG17_AUTHENTICATED_ROLE_AND_COLUMN_PRIVILEGES=PASS")
 workers=[subprocess.Popen([str(x) for x in cmd(statement,user=ROLE)],
           stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True) for _ in range(12)]
 results=[p.communicate(timeout=20) for p in workers]
 assert all(p.returncode==0 for p in workers), [(i,e[:180]) for i,(o,e) in enumerate(results) if workers[i].returncode]
 accepted=sum(1 for out,_ in results if 'INSERT 0 1' in out)
 denied=sum(1 for out,_ in results if 'INSERT 0 0' in out)
 assert accepted+denied==12,[(o[:120],e[:120]) for o,e in results]
 assert accepted==3,accepted
 assert run(*cmd(f"SELECT attempt_count FROM {TABLE}",tuples=True)).stdout.strip()=="3"
 other=statement.replace("'issue'","'confirm'").replace("attempt_count<3","attempt_count<5")
 run(*cmd(other,user=ROLE))
 assert run(*cmd(f"SELECT count(*) FROM {TABLE}",tuples=True)).stdout.strip()=="2"
 assert run(*cmd(f"DELETE FROM {TABLE}",user=ROLE),check=False).returncode!=0
 assert run(*cmd(f"UPDATE {TABLE} SET owner_sha256=repeat('b',64)",user=ROLE),
  check=False).returncode!=0
 print("B00106_RATE_PG17=PASS_DEFAULT_DENY_RLS_ATOMIC_12_CONCURRENT")
 print("ISSUE_ACCEPTED=3; ISSUE_DENIED=9; CONFIRM_ISOLATED=TRUE")
 print("DEV_PROD_UNCHANGED=TRUE; RELEASE=NO_GO")
finally:
 if started:run(BIN/"pg_ctl.exe","-D",data,"-m","immediate","-w","stop")
 shutil.rmtree(root,ignore_errors=True)
