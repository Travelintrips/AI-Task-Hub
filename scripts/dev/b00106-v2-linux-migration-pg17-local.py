"""LOCAL FIRST: disposable PG17/SCRAM/TLS Linux custody migration proposal.
No hosted connection, production schema, real signer key, OTP, service or model.
This fixture proves SQL mechanics; host custody and live nonce authority remain NO_GO.
"""
from __future__ import annotations
import base64
import hashlib
import ipaddress
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ed25519, rsa
from cryptography.x509.oid import NameOID

ROOT = Path(__file__).resolve().parents[2]
DB = "b00106_linux_migration_isolated_20261209"
OPTIN = "DISPOSABLE_LOCAL_PG17_ONLY"
JOB = "978fd789-c82f-487a-8a6c-ba5039f0bf5c"
EVENT = "b00106-postnative-v2-custodian:" + JOB
KIND = "B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED"
SENDER = "cst-dev-independent-source-verifier"
SCOPE = "CST-DEV-B00106-POSTNATIVE-V2"
SOURCE = "3f4fd7d8bdfd9254e987b462eb93dc56da718299"
PURPOSE = "CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2"
WRITER = "ai_task_b00106_v2_custodian_event_writer_dev"
READER = "ai_task_b00106_observer_dev"
EVENTS = "ai_task_bridge.job_events"
NONCES = "ai_task_bridge.b00106_linux_custody_nonce_consumptions"
POLICY_SHA = "9d410b49697885adbeef1a1ddc081cfa9113c55e7c478ea117e42be1b4d82c6c"
EXE = ".exe" if os.name == "nt" else ""
BIN = Path(os.environ.get("B00106_QA_PG_BIN", r"C:\Program Files\PostgreSQL\17\bin"
                         if os.name == "nt" else "/usr/lib/postgresql/17/bin"))
NODE = os.environ.get("B00106_QA_NODE", "node")
for name in ("initdb", "pg_ctl", "psql"):
    if not (BIN / (name + EXE)).is_file():
        raise RuntimeError("DISPOSABLE_PG17_BINARIES_REQUIRED")
if os.name != "nt" and os.geteuid() == 0:
    raise RuntimeError("RUN_DISPOSABLE_INITDB_AS_UNPRIVILEGED_TEST_USER")

def canon(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
def sha(v):
    return hashlib.sha256(v.encode() if isinstance(v, str) else v).hexdigest()
def b64(v):
    return base64.urlsafe_b64encode(v).decode().rstrip("=")
def iso(v):
    return v.isoformat(timespec="milliseconds").replace("+00:00", "Z")
def lit(v):
    if isinstance(v, bool): return "true" if v else "false"
    if isinstance(v, (int, float)): return str(v)
    if v is None: return "NULL"
    return "'" + str(v).replace("'", "''") + "'"
def prepared(sql, values):
    return re.sub(r"\$([1-9][0-9]*)", lambda m: lit(values[int(m.group(1))-1]), sql)
def run(*args, stdin=None, env=None, timeout=40, check=True):
    capture = ({"stdout":subprocess.DEVNULL,"stderr":subprocess.DEVNULL}
               if Path(str(args[0])).stem.lower()=="pg_ctl"
               else {"capture_output":True})
    result = subprocess.run([str(x) for x in args], input=stdin, env=env,
                            text=True, timeout=timeout, **capture)
    if check and result.returncode:
        raise RuntimeError("DISPOSABLE_COMMAND_FAILED:" + Path(str(args[0])).name)
    return result

PLAN_URL = (ROOT / "artifacts/api-server/src/lib/b00106-v2-linux-custody-nonce-plan.mjs").as_uri()
NODE_PROBE = """
import fs from 'node:fs';
const p=await import(process.argv[1]);
const x=JSON.parse(fs.readFileSync(0,'utf8'));
const c=p.prepareB00106V2LinuxCustodyNonceRecord(x.spec);
if(x.observation){
 console.log(JSON.stringify(p.inspectB00106V2LinuxCustodyNoncePostCommit({
  candidate:c,observedNonceRow:x.observation.nonce,observedEventRow:x.observation.event,
  nowMs:x.observation.nowMs})));
}else console.log(JSON.stringify(c));
"""
def node_plan(spec, observation=None, expected_error=None):
    inp = {"spec":spec}
    if observation is not None: inp["observation"] = observation
    result = run(NODE, "--input-type=module", "-e", NODE_PROBE, PLAN_URL,
                 stdin=canon(inp), timeout=15, check=False)
    if expected_error is not None:
        assert result.returncode!=0 and expected_error in result.stderr,"EXPECTED_EXACT_SOURCE_REJECTION"
        return None
    if result.returncode:
        raise RuntimeError("DISPOSABLE_NODE_SOURCE_PROBE_FAILED")
    return json.loads(result.stdout)

def evidence(ttl=70000, nonce=None, uid=24001):
    # Disposable private keys exist only in this process and are never enrolled.
    key=ed25519.Ed25519PrivateKey.generate()
    verifier=ed25519.Ed25519PrivateKey.generate()
    pin=lambda k: sha(k.public_key().public_bytes(
        serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo))
    now=datetime.now(timezone.utc)
    enrollment={"kind":"B00106_V2_LINUX_CUSTODY_ENROLLMENT","version":1,
      "environment":"CST-DEV","projectRef":"xssrfshdrtdfupgqwfdw","platform":"linux",
      "bridgeJobId":JOB,"eventId":EVENT,"sourceCommit":SOURCE,
      "hostIdentitySha256":sha("SYNTHETIC_DISPOSABLE_PG17_HOST"),
      "principal":"cstfixturecustodian","uid":uid,
      "verifierPrincipal":"cstfixtureverifier","verifierUid":24002,
      "custodianKeySha256":pin(key),"verifierKeySha256":pin(verifier),
      "ownerIssuerKeySha256":"26a3890cca73280882486eb8ec59cbc86acb338de465235ecc70a1b2df4046b3"}
    enrollment_hash=sha("CST_DEV_B00106_V2_LINUX_ENROLLMENT_CONFIGURATION_V1\n"+
                        canon(enrollment)+"\n")
    proof={"version":1,"nonce":b64(secrets.token_bytes(32)),
           "issuedAt":iso(now),"expiresAt":iso(now+timedelta(seconds=120))}
    facts={"scope":SCOPE,"fixtureOnly":True}
    sign_claims={"version":1,"environment":"CST-DEV","sourceCommit":SOURCE,
                 "bridgeJobId":JOB,"kind":KIND,"eventId":EVENT,
                 "payload":{**facts,"authProof":proof}}
    signed_bytes=("CST_DEV_B00106_V2_CUSTODIAN_CONSENT_V1\n"+
                   canon(sign_claims)+"\n").encode()
    signature=key.sign(signed_bytes)
    key.public_key().verify(signature,signed_bytes)
    payload={**facts,"authProof":{**proof,"signature":b64(signature)}}
    payload_json=canon(payload)
    event_sql=("INSERT INTO ai_task_bridge.job_events (job_id,event_id,kind,sender,payload) "
               "VALUES ($1::uuid,$2::text,$3::text,$4::text,$5::jsonb)")
    plan={"sql":event_sql,"values":[JOB,EVENT,KIND,SENDER,payload_json],
          "signedPayloadSha256":sha(signed_bytes),"canonicalPayloadSha256":sha(payload_json)}
    attestation={"version":2,"environment":"CST-DEV","platform":"linux",
      "principal":enrollment["principal"],"uid":uid,"jobId":JOB,
      "eventId":"B00106_V2_CUSTODIAN_EVENT13","purpose":PURPOSE,
      "sourceSha256":sha(SOURCE),"payloadSha256":sha(signed_bytes),
      "custodianKeySha256":enrollment["custodianKeySha256"],
      "nonce":nonce or b64(secrets.token_bytes(32)),
      "observedAt":iso(now),"expiresAt":iso(now+timedelta(milliseconds=ttl)),
      "hostIdentitySha256":enrollment["hostIdentitySha256"],
      "enrollmentSha256":enrollment_hash}
    attest_bytes=("CST_DEV_B00106_LINUX_ENROLLED_OS_ATTESTATION_V2\n"+
                  canon(attestation)+"\n").encode()
    attest_signature=verifier.sign(attest_bytes)
    verifier.public_key().verify(attest_signature,attest_bytes)
    spec={"plan":plan,"attestation":attestation,"signature":b64(attest_signature),"enrollment":enrollment,
          "enrollmentSha256":enrollment_hash}
    return spec,node_plan(spec)

def certificate(data):
    key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"localhost")])
    now=datetime.now(timezone.utc)
    cert=(x509.CertificateBuilder().subject_name(name).issuer_name(name)
      .public_key(key.public_key()).serial_number(x509.random_serial_number())
      .not_valid_before(now-timedelta(minutes=1)).not_valid_after(now+timedelta(hours=2))
      .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost"),
        x509.IPAddress(ipaddress.IPv4Address("127.0.0.1"))]),critical=False)
      .add_extension(x509.BasicConstraints(ca=True,path_length=None),critical=True)
      .sign(key,hashes.SHA256()))
    cert_path=data/"fixture-ca.crt";key_path=data/"fixture-server.key"
    cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    key_path.write_bytes(key.private_bytes(serialization.Encoding.PEM,
      serialization.PrivateFormat.TraditionalOpenSSL,serialization.NoEncryption()))
    os.chmod(key_path,0o600)
    return cert_path,key_path

SNAPSHOT = f"""SELECT jsonb_build_object(
 'force',(SELECT relforcerowsecurity FROM pg_class WHERE oid='{EVENTS}'::regclass),
 'table',(SELECT to_jsonb(c)-'relforcerowsecurity'-'relpages'-'reltuples'-'relallvisible'
          FROM pg_class c WHERE oid='{EVENTS}'::regclass),
 'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid='{EVENTS}'::regclass),
 'columns',(SELECT jsonb_agg(jsonb_build_array(attname,attacl) ORDER BY attnum)
          FROM pg_attribute WHERE attrelid='{EVENTS}'::regclass AND attnum>0),
 'roles',(SELECT jsonb_agg(to_jsonb(r)-'rolpassword' ORDER BY rolname) FROM pg_roles r
          WHERE rolname IN ('postgres','ai_task_hostinger','aicore_dev_runtime',
           '{WRITER}','{READER}','ai_task_b00106_failure_writer_dev','ai_task_b00106_ack_writer_dev')),
 'memberships',(SELECT COALESCE(jsonb_agg(to_jsonb(m) ORDER BY roleid,member),'[]'::jsonb) FROM pg_auth_members m),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(conname,pg_get_constraintdef(oid)) ORDER BY conname)
          FROM pg_constraint WHERE conrelid='{EVENTS}'::regclass),
 'triggers',(SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY tgname),'[]'::jsonb)
          FROM pg_trigger t WHERE tgrelid='{EVENTS}'::regclass AND NOT tgisinternal),
 'events',(SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(e) ORDER BY id)::text,'UTF8')),'hex')
          FROM {EVENTS} e),
 'otp',(SELECT jsonb_build_array(
   (SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_issues),
   (SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_consumptions)))
)"""
def force_sql(expected, enabled, optin=True, fault=False):
    # EXACT disposable fixture only. This is not the future hosted migration.
    flag="FORCE" if enabled else "NO FORCE"
    before=lit(canon(expected))
    return f"""
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='5s';
SET LOCAL idle_in_transaction_session_timeout='5s';
SET LOCAL cst.b00106_linux_force_fixture={lit(OPTIN if optin else '')};
DO $force$
DECLARE actual jsonb; expected jsonb := {before}::jsonb;
BEGIN
 IF current_database()<>{lit(DB)}
  OR current_setting('cst.b00106_linux_force_fixture',true)<>{lit(OPTIN)}
  OR NOT COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false)
  OR inet_server_addr()<>'127.0.0.1'::inet
 THEN RAISE EXCEPTION 'EXACT_LOCAL_FORCE_FIXTURE_REQUIRED'; END IF;
 LOCK TABLE ONLY {EVENTS} IN ACCESS EXCLUSIVE MODE NOWAIT;
 SELECT x INTO actual FROM ({SNAPSHOT}) q(x);
 IF actual<>expected THEN RAISE EXCEPTION 'CATALOG_BASELINE_DRIFT'; END IF;
 IF NOT (actual#>>'{{table,relrowsecurity}}')::boolean
 THEN RAISE EXCEPTION 'EXISTING_RLS_REQUIRED'; END IF;
 ALTER TABLE ONLY {EVENTS} {flag} ROW LEVEL SECURITY;
 {"RAISE EXCEPTION 'SYNTHETIC_AFTER_ALTER_FAILURE';" if fault else ""}
 SELECT x INTO actual FROM ({SNAPSHOT}) q(x);
 IF actual-'force'<>expected-'force'
  OR (actual->>'force')::boolean IS DISTINCT FROM {str(enabled).lower()}
 THEN RAISE EXCEPTION 'UNEXPECTED_CHANGE'; END IF;
END $force$;
COMMIT;
"""

def main():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0));port=sock.getsockname()[1]
    tmp=Path(tempfile.mkdtemp(prefix="b00106-linux-migration-pg17-"))
    data=tmp/"data";started=False;checks=[]
    passwords={name:secrets.token_urlsafe(28) for name in (
      "qa_admin",WRITER,READER,"postgres","ai_task_hostinger",
      "aicore_dev_runtime","fixture_nonbypass_owner")}
    pw=tmp/"fixture-admin-password";pw.write_text(passwords["qa_admin"]+"\n",encoding="ascii")
    try:
        run(BIN/("initdb"+EXE),"-D",data,"-U","qa_admin","-A","scram-sha-256",
            "--pwfile",pw,"--no-instructions","--encoding=UTF8",timeout=60)
        cert,key=certificate(data)
        (data/"pg_hba.conf").write_text(
          "hostssl all all 127.0.0.1/32 scram-sha-256\n"
          "host all all 127.0.0.1/32 reject\n"
          "host all all ::1/128 reject\n",encoding="ascii")
        options=(f"-h 127.0.0.1 -p {port} -c ssl=on -c ssl_cert_file={cert} "
                 f"-c ssl_key_file={key} -c password_encryption=scram-sha-256")
        run(BIN/("pg_ctl"+EXE),"-D",data,"-o",options,"-l",tmp/"server.log","-w","start",timeout=60)
        started=True
        def environment(role,password=None,sslmode="verify-full"):
            env={k:v for k,v in os.environ.items() if not k.startswith("PG")}
            env.update({"PGPASSWORD":password if password is not None else passwords[role],
              "PGSSLMODE":sslmode,"PGSSLROOTCERT":str(cert),"PGCONNECT_TIMEOUT":"5",
              "PGSSLCERT":str(cert),"PGSSLKEY":str(key),"PGPASSFILE":str(tmp/"absent-pgpass")})
            return env
        def command(role,db=DB):
            return [str(BIN/("psql"+EXE)),"-X","-w","-q","-v","ON_ERROR_STOP=1",
              "-v","VERBOSITY=verbose","-h","127.0.0.1","-p",str(port),
              "-U",role,"-d",db,"-At","-f","-"]
        def sql(statement,role="qa_admin",db=DB,check=True,password=None,sslmode="verify-full"):
            return run(*command(role,db),stdin=statement+"\n",env=environment(role,password,sslmode),
                       timeout=20,check=check)
        def denied(statement,role=WRITER,db=DB,code=None,**kwargs):
            r=sql(statement,role,db,check=False,**kwargs)
            assert r.returncode!=0,"UNEXPECTED_FIXTURE_ACCEPTANCE"
            if code:
                found=re.search(r"ERROR:\s+([0-9A-Z]{5}):",r.stderr)
                assert code in r.stderr,"UNEXPECTED_FIXTURE_REJECTION_CODE:"+str(found.group(1) if found else "UNKNOWN")
            return r
        def checkpoint(name):
            checks.append(name);print(name+"=PASS",flush=True)
        def snapshot():
            return json.loads(sql(SNAPSHOT).stdout)
        sql("CREATE DATABASE "+DB,db="postgres")
        setup=f"""
CREATE SCHEMA ai_task_bridge;
CREATE ROLE postgres LOGIN INHERIT NOSUPERUSER BYPASSRLS PASSWORD {lit(passwords['postgres'])};
CREATE ROLE ai_task_hostinger LOGIN NOINHERIT NOSUPERUSER BYPASSRLS PASSWORD {lit(passwords['ai_task_hostinger'])};
CREATE ROLE aicore_dev_runtime LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD {lit(passwords['aicore_dev_runtime'])};
CREATE ROLE {WRITER} NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS
 NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 0 VALID UNTIL '2000-01-01';
CREATE ROLE {READER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT 1
 PASSWORD {lit(passwords[READER])} VALID UNTIL 'infinity';
CREATE ROLE ai_task_b00106_failure_writer_dev NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER CONNECTION LIMIT 0;
CREATE ROLE ai_task_b00106_ack_writer_dev NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER CONNECTION LIMIT 0;
CREATE ROLE fixture_nonbypass_owner LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER
 PASSWORD {lit(passwords['fixture_nonbypass_owner'])};
CREATE TABLE {EVENTS}(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL,event_id text NOT NULL UNIQUE,
 kind text NOT NULL,sender text NOT NULL,payload jsonb NOT NULL DEFAULT '{{}}'::jsonb,
 received_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE {EVENTS} OWNER TO postgres;
ALTER TABLE {EVENTS} ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA ai_task_bridge TO postgres,{WRITER},{READER},ai_task_hostinger,aicore_dev_runtime,
 ai_task_b00106_failure_writer_dev,ai_task_b00106_ack_writer_dev,fixture_nonbypass_owner;
GRANT INSERT(job_id,event_id,kind,sender,payload) ON {EVENTS} TO {WRITER};
GRANT SELECT ON {EVENTS} TO {READER},ai_task_hostinger,aicore_dev_runtime;
CREATE POLICY b00106_observer_events ON {EVENTS} FOR SELECT TO {READER} USING(job_id='{JOB}'::uuid);
CREATE POLICY b00106_ack_event_insert ON {EVENTS} FOR INSERT TO ai_task_b00106_ack_writer_dev
 WITH CHECK(job_id='{JOB}'::uuid AND kind='ACK_ONLY_FIXTURE');
CREATE POLICY b00106_ack_events_select ON {EVENTS} FOR SELECT TO ai_task_b00106_ack_writer_dev USING(job_id='{JOB}'::uuid);
CREATE POLICY b00106_failure_nonce_insert ON {EVENTS} FOR INSERT TO ai_task_b00106_failure_writer_dev
 WITH CHECK(job_id='{JOB}'::uuid AND kind='FAILURE_ONLY_FIXTURE');
CREATE POLICY b00106_failure_events_select ON {EVENTS} FOR SELECT TO ai_task_b00106_failure_writer_dev USING(job_id='{JOB}'::uuid);
CREATE POLICY b00106_v2_custodian_event13_insert_dev ON {EVENTS}
 AS PERMISSIVE FOR INSERT TO {WRITER} WITH CHECK (
 job_id='{JOB}'::uuid AND event_id='{EVENT}' AND kind='{KIND}' AND sender='{SENDER}'
 AND jsonb_typeof(payload)='object' AND payload->>'scope'='{SCOPE}'
 AND jsonb_typeof(payload->'authProof')='object' AND payload#>>'{{authProof,version}}'='1'
 AND coalesce(payload#>>'{{authProof,signature}}','') ~ '^[A-Za-z0-9_-]{{86}}$');
INSERT INTO {EVENTS}(job_id,event_id,kind,sender)
 SELECT '{JOB}'::uuid,'historic-'||g,'ARCHIVED','FIXTURE_ONLY' FROM generate_series(1,12) g;
INSERT INTO {EVENTS}(job_id,event_id,kind,sender)
 VALUES('11111111-1111-4111-8111-111111111111','other-job','ARCHIVED','FIXTURE_ONLY');
CREATE TABLE ai_task_bridge.b00106_v2_action_otp_issues(id integer);
CREATE TABLE ai_task_bridge.b00106_v2_action_otp_consumptions(id integer);
CREATE TABLE ai_task_bridge.fixture_owner_probe(id integer);
INSERT INTO ai_task_bridge.fixture_owner_probe VALUES(1),(2);
ALTER TABLE ai_task_bridge.fixture_owner_probe OWNER TO fixture_nonbypass_owner;
ALTER TABLE ai_task_bridge.fixture_owner_probe ENABLE ROW LEVEL SECURITY;
"""
        sql(setup)
        assert sql("SELECT encode(sha256(convert_to(pg_get_expr(polwithcheck,polrelid),'UTF8')),'hex') "
          f"FROM pg_policy WHERE polrelid='{EVENTS}'::regclass AND polname='b00106_v2_custodian_event13_insert_dev'").stdout.strip()==POLICY_SHA
        baseline=snapshot()
        assert baseline["force"] is False and baseline["otp"]==[0,0]
        def count(role,table=EVENTS):
            return int(sql("SELECT count(*) FROM "+table,role).stdout.strip())
        before={r:count(r) for r in ("postgres","ai_task_hostinger","aicore_dev_runtime",READER)}
        assert before=={"postgres":13,"ai_task_hostinger":13,"aicore_dev_runtime":0,READER:12}
        denied(force_sql(baseline,True,optin=False),role="qa_admin")
        assert snapshot()==baseline
        sql("ALTER ROLE aicore_dev_runtime CONNECTION LIMIT 3")
        denied(force_sql(baseline,True),role="qa_admin",code="P0001")
        sql("ALTER ROLE aicore_dev_runtime CONNECTION LIMIT -1")
        assert snapshot()==baseline
        checkpoint("FORCE_DEFAULT_OFF_AND_CATALOG_DRIFT_REJECTED")
        held=subprocess.Popen(command(READER),stdin=subprocess.PIPE,stdout=subprocess.PIPE,
          stderr=subprocess.PIPE,text=True,env=environment(READER),bufsize=1)
        held.stdin.write(f"BEGIN; SELECT count(*) FROM {EVENTS}; SELECT pg_sleep(3); ROLLBACK;\n")
        held.stdin.close()
        assert held.stdout.readline().strip()=="12"
        started_lock=time.monotonic()
        denied(force_sql(baseline,True),role="qa_admin",code="55P03")
        assert time.monotonic()-started_lock<2.5
        held.wait(timeout=6)
        assert held.returncode==0 and snapshot()==baseline
        checkpoint("FORCE_NOWAIT_REJECTS_ACTIVE_READER_WITHOUT_CHANGE")
        denied(force_sql(baseline,True,fault=True),role="qa_admin")
        assert snapshot()==baseline
        sql(force_sql(baseline,True))
        forced=snapshot()
        assert forced["force"] is True
        assert {k:v for k,v in forced.items() if k!="force"}=={k:v for k,v in baseline.items() if k!="force"}
        assert {r:count(r) for r in before}==before
        assert count("fixture_nonbypass_owner","ai_task_bridge.fixture_owner_probe")==2
        sql("ALTER TABLE ai_task_bridge.fixture_owner_probe FORCE ROW LEVEL SECURITY")
        assert count("fixture_nonbypass_owner","ai_task_bridge.fixture_owner_probe")==0
        sql(force_sql(forced,False))
        assert snapshot()==baseline
        sql(force_sql(baseline,True))
        forced=snapshot()
        checkpoint("FORCE_ONLY_FLAG_OWNER_BYPASS_AND_EXACT_ROLLBACK")
        schema=(ROOT/"scripts/dev/b00106-v2-linux-custody-nonce.isolated.sql").read_text(encoding="utf8")
        denied(schema,role="qa_admin",db="postgres")
        denied(schema,role="qa_admin")
        assert sql("SELECT to_regclass("+lit(NONCES)+") IS NULL").stdout.strip()=="t"
        sql("SET cst.b00106_linux_migration_fixture="+lit(OPTIN)+";\n"+schema)
        sql(f"ALTER ROLE {WRITER} LOGIN CONNECTION LIMIT 1 PASSWORD {lit(passwords[WRITER])} VALID UNTIL {lit(iso(datetime.now(timezone.utc)+timedelta(hours=1)))}")
        denied(force_sql(forced,False),role="qa_admin",code="P0001")
        assert snapshot()["force"] is True
        checkpoint("SCHEMA_DISPOSABLE_GUARDS_AND_STALE_FORCE_ROLLBACK_REJECTED")
        identity=sql("SELECT current_user,session_user,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid())",WRITER).stdout.strip()
        assert identity==WRITER+"|"+WRITER+"|t"
        denied("SELECT 1",password="wrong-fixture-password")
        denied("SELECT 1",sslmode="disable")
        denied("SET ROLE "+WRITER,role=READER)
        for statement in ("SELECT * FROM "+EVENTS,"SELECT * FROM "+NONCES,
                          "DELETE FROM "+NONCES,"UPDATE "+NONCES+" SET uid=1"):
            denied(statement)
        grants=sql(f"SELECT has_table_privilege(current_user,'{EVENTS}','INSERT'),"
          f"has_any_column_privilege(current_user,'{EVENTS}','SELECT'),"
          f"(SELECT string_agg(attname,',' ORDER BY attname) FROM pg_attribute "
          f"WHERE attrelid='{EVENTS}'::regclass AND attnum>0 AND "
          "has_column_privilege(current_user,attrelid,attnum,'INSERT'))",WRITER).stdout.strip()
        assert grants=="f|f|event_id,job_id,kind,payload,sender"
        checkpoint("DIRECT_SCRAM_TLS_AND_UNCHANGED_FIVE_EVENT_COLUMNS")
        # Execute the exact adapter identity/catalog SQL on real TLS sessions.
        # Mocked Node orchestration alone would miss inet::text "/32" formatting.
        adapter_url=(ROOT/"scripts/dev/b00106-v2-linux-custody-nonce-isolated.mjs").as_uri()
        principal_url=(ROOT/"artifacts/api-server/src/lib/b00106-v2-event13-writer-principal.mjs").as_uri()
        contract_js="""const a=await import(process.argv[1]),b=await import(process.argv[2]);
console.log(JSON.stringify({identity:a.B00106_LINUX_NONCE_FIXTURE_IDENTITY_SQL,
catalog:a.B00106_LINUX_NONCE_FIXTURE_CATALOG_SQL,writer:b.B00106_EVENT13_WRITER_PRINCIPAL_SQL}));"""
        contracts=json.loads(run(NODE,"--input-type=module","-e",contract_js,
                                  adapter_url,principal_url).stdout)
        facts_sql="BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE; SET LOCAL search_path=pg_catalog;"
        facts_sql+="".join("SELECT row_to_json(t) FROM ("+contracts[k]+") t;"
                          for k in ("identity","writer","catalog"))+"ROLLBACK;"
        identity_fact,writer_fact,nonce_fact=[json.loads(line) for line in sql(facts_sql,WRITER).stdout.splitlines() if line.strip()]
        assert identity_fact["server_address"]=="127.0.0.1"
        assert identity_fact["server_port"]==port and identity_fact["database_name"]==DB
        assert identity_fact["actor"]==WRITER==identity_fact["login"] and identity_fact["tls"] is True
        assert identity_fact["isolation"]=="serializable" and identity_fact["readonly"]=="off"
        assert writer_fact["actual_insert_columns"]==["event_id","job_id","kind","payload","sender"]
        assert writer_fact["events_force_rls"] is True and writer_fact["password_not_expired"] is True
        assert writer_fact["rolconnlimit"]==1 and writer_fact["has_role_membership"] is False
        assert nonce_fact["rls"] is True and nonce_fact["force_rls"] is True
        assert nonce_fact["deferred_event_fk_count"]==1 and nonce_fact["invoker_commit_guard_count"]==1
        assert nonce_fact["policy_count"]==1 and nonce_fact["broad_insert"] is False
        assert all(nonce_fact[x] is False for x in (
          "owned_by_writer","can_select","can_update","can_references","can_delete","can_truncate","can_trigger"))
        expected_policy="((job_id = '"+JOB+"'::uuid) AND (event_id = '"+EVENT+"'::text) AND (purpose = '"+PURPOSE+"'::text))"
        assert nonce_fact["exact_policy"]==expected_policy
        assert len(nonce_fact["insert_columns"])==19 and "consumed_at" not in nonce_fact["insert_columns"]
        checkpoint("ACTUAL_ADAPTER_IDENTITY_AND_CATALOG_QUERY_CONTRACTS")
        def counts():
            return sql(f"SELECT (SELECT count(*) FROM {NONCES}),"
                       f"(SELECT count(*) FROM {EVENTS} WHERE job_id='{JOB}'::uuid)",READER).stdout.strip()
        def reset():
            sql(f"TRUNCATE {NONCES}; DELETE FROM {EVENTS} WHERE event_id={lit(EVENT)}")
            assert counts()=="0|12"
        def tx(candidate, ending="COMMIT;", event_values=None, nonce_values=None, extra=""):
            nv=nonce_values or candidate["nonceValues"]
            ev=event_values or candidate["eventValues"]
            return ("BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE; SET LOCAL search_path=pg_catalog;"
              "SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='5s';"+
              prepared(candidate["nonceSql"],nv)+";"+
              prepared(candidate["eventSql"],ev)+";"+extra+ending)
        def observation():
            return json.loads(sql(f"SELECT jsonb_build_object('nonce',to_jsonb(n),'event',to_jsonb(e),"
              "'nowMs',floor(extract(epoch FROM clock_timestamp())*1000)::bigint) "
              f"FROM {NONCES} n JOIN {EVENTS} e ON e.event_id=n.event_id",READER).stdout)
        spec,candidate=evidence()
        orphan="BEGIN;"+prepared(candidate["nonceSql"],candidate["nonceValues"])+";COMMIT;"
        denied(orphan,code="23503")
        assert counts()=="0|12"
        bad_event=candidate["eventValues"].copy();bad_event[3]="OWNER"
        denied(tx(candidate,event_values=bad_event),code="42501")
        assert counts()=="0|12"
        sql(tx(candidate,ending="ROLLBACK;"),WRITER)
        assert counts()=="0|12"
        for field,value,state in ((2,"OWNER_OTP","42501"),(13,4294967295,"23514"),(14,"2000-01-01T00:00:00.000Z","23514")):
            vals=candidate["nonceValues"].copy();vals[field]=value
            denied(tx(candidate,nonce_values=vals),code=state)
            assert counts()=="0|12"
        checkpoint("NONCE_EVENT_ATOMIC_ROLLBACK_FK_SCOPE_AND_DB_TIME")
        # Intentionally allow two simultaneous fixture logins solely to stress
        # uniqueness. The source principal guard still requires connlimit=1.
        sql(f"ALTER ROLE {WRITER} CONNECTION LIMIT 2")
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes=list(pool.map(lambda _:sql(tx(candidate),WRITER,check=False),range(2)))
        assert sum(x.returncode==0 for x in outcomes)==1
        assert all(x.returncode==0 or "23505" in x.stderr or "40001" in x.stderr for x in outcomes)
        sql(f"ALTER ROLE {WRITER} CONNECTION LIMIT 1")
        assert counts()=="1|13"
        denied(tx(candidate),code="23505")
        observed=observation()
        proof=node_plan(spec,observed)
        assert proof["rowContentsMatch"] and proof["freshAtReadback"]
        assert proof["databaseReaderAuthenticated"] is False and proof["liveLedgerScopeApproved"] is False
        assert observed["nonce"]["payload_sha256"]==candidate["record"]["payloadSha256"]
        assert observed["nonce"]["event_payload_sha256"]==sha(canon(observed["event"]["payload"]))
        checkpoint("TWO_REAL_WRITERS_ONE_PAIR_REPLAY_DENIED_DUAL_READER_MATCH")
        reset()
        left,right=evidence(),evidence()
        sql(f"ALTER ROLE {WRITER} CONNECTION LIMIT 2")
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes=list(pool.map(lambda c:sql(tx(c),WRITER,check=False),[left[1],right[1]]))
        winner=[i for i,r in enumerate(outcomes) if r.returncode==0]
        assert len(winner)==1 and counts()=="1|13"
        sql(f"ALTER ROLE {WRITER} CONNECTION LIMIT 1")
        chosen=[left,right][winner[0]]
        assert node_plan(chosen[0],observation())["freshAtReadback"]
        checkpoint("DISTINCT_NONCES_SAME_EVENT_CANNOT_DOUBLE_CONSUME")
        reset()
        _,short=evidence(ttl=3000)
        expiry_failure=denied(tx(short,extra="SELECT pg_sleep(3.2);"),code="23514")
        assert "B00106_LINUX_NONCE_EXPIRED_AT_COMMIT" in expiry_failure.stderr
        assert counts()=="0|12"
        checkpoint("DEFAULT_DEFERRED_EXPIRY_FAILURE_ROLLS_BACK_BOTH")
        # Deliberately expose, do not conceal, the deferred-constraint boundary.
        # Raw credential holders can force checks early; this is NOT a live
        # anti-bypass authorization mechanism. The fixed adapter exposes no SQL.
        raw_spec,raw=evidence(ttl=3000)
        sql(tx(raw,extra="SET CONSTRAINTS ALL IMMEDIATE; SELECT pg_sleep(3.2);"),WRITER)
        raw_observed=observation()
        assert node_plan(raw_spec,raw_observed)["freshAtReadback"] is False
        print("RAW_SET_CONSTRAINTS_EARLY_COMMIT=KNOWN_LIMIT_NO_ADMISSION",flush=True)
        reset()
        max_spec,max_candidate=evidence(uid=4294967294)
        sql(tx(max_candidate),WRITER)
        max_observed=observation()
        assert max_observed["nonce"]["uid"]==4294967294
        assert node_plan(max_spec,max_observed)["freshAtReadback"]
        reset()
        # Native FK only establishes event existence, not content authenticity.
        mismatch_spec,mismatch=evidence()
        modified=mismatch["eventValues"].copy()
        changed=json.loads(modified[4]);changed["tamperedByRawFixtureWriter"]=True
        modified[4]=canon(changed)
        sql(tx(mismatch,event_values=modified),WRITER)
        node_plan(mismatch_spec,observation(),expected_error="EVENT_ROW_BINDING_MISMATCH")
        print("RAW_FK_ONLY_PAYLOAD_BINDING=KNOWN_LIMIT_SOURCE_READBACK_REJECTS",flush=True)
        reset()
        checkpoint("UINT32_UID_AND_EXPIRED_OR_MISMATCHED_READBACK_DENIAL")
        assert sql("SELECT (SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_issues),"
          "(SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_consumptions)").stdout.strip()=="0|0"
        assert counts()=="0|12"
        assert sql(f"SELECT rolconnlimit FROM pg_roles WHERE rolname='{WRITER}'").stdout.strip()=="1"
        # The original eleven SQL checks above keep their existing fixture.
        # This separate Node phase exercises the actual fixed adapter, not a
        # privileged substitute or a change to any hosted database.
        adapter_test=ROOT/"artifacts/api-server/src/lib/b00106-v2-linux-fixed-db-adapter.test.mjs"
        node_env={k:v for k,v in os.environ.items() if not k.startswith("PG") and
                  k not in ("NODE_TEST_CONTEXT","B00106_FIXED_DB_INTEGRATION_JSON",
                            "B00106_FIXED_DB_EXPORT_FIXTURE")}
        node_env.update({"NODE_ENV":"test","APP_ENV":"development",
                         "B00106_FIXED_DB_EXPORT_FIXTURE":"PUBLIC_DISPOSABLE_ROWS_ONLY"})
        exported=run(NODE,adapter_test,env=node_env,timeout=20,check=False)
        if exported.returncode:
            raise RuntimeError("PUBLIC_NODE_FIXTURE_EXPORT_FAILED")
        seed=json.loads(exported.stdout)
        assert isinstance(seed,dict) and set(seed)=={"row","events"},"EXACT_PUBLIC_SEED_REQUIRED"
        row=seed["row"];events=seed["events"]
        batch="cca69bba-0582-474b-aec8-1c478afbf09e"
        assert row["batch_id"]==batch and row["id"]==JOB and row["job_key"]=="B001-06"
        assert row["source"]=="OPENCLAW" and row["external_id"]=="batch:"+batch+":job:B001-06"
        assert len(events)==12 and len({e["event_id"] for e in events})==12
        assert all(isinstance(e.get("received_at"),str) and e.get("event_id")!=EVENT for e in events)
        credential_deadline=iso(datetime.now(timezone.utc)+timedelta(minutes=10))
        node_seed=f"""
BEGIN;
SET LOCAL search_path=pg_catalog;
CREATE TABLE public.autonomous_batches(id uuid PRIMARY KEY,company_id text NOT NULL);
CREATE TABLE public.autonomous_batch_jobs(
 batch_id uuid NOT NULL,job_key text NOT NULL,status text NOT NULL,evidence jsonb NOT NULL,
 bridge_callback_id text NOT NULL,bridge_job_id uuid NOT NULL);
CREATE TABLE ai_task_bridge.jobs(
 id uuid PRIMARY KEY,source text NOT NULL,external_id text NOT NULL,status text NOT NULL,
 owner text,lease_token uuid,lease_until timestamptz,callback_id text,
 callback_received_at timestamptz,result_verified_at timestamptz);
INSERT INTO public.autonomous_batches VALUES({lit(batch)}::uuid,'default');
INSERT INTO public.autonomous_batch_jobs VALUES(
 {lit(batch)}::uuid,'B001-06',{lit(row['batch_status'])},{lit(canon(row['evidence']))}::jsonb,
 {lit(row['expected_callback_id'])}::text,{lit(JOB)}::uuid);
INSERT INTO ai_task_bridge.jobs VALUES(
 {lit(JOB)}::uuid,{lit(row['source'])},{lit(row['external_id'])},{lit(row['bridge_status'])},
 {lit(row['owner'])},{lit(row['lease_token'])}::uuid,{lit(row['lease_until'])}::timestamptz,
 {lit(row['callback_id'])},{lit(row['callback_received_at'])}::timestamptz,
 {lit(row['result_verified_at'])}::timestamptz);
ALTER TABLE public.autonomous_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autonomous_batch_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.jobs ENABLE ROW LEVEL SECURITY;
REVOKE CREATE ON SCHEMA public FROM PUBLIC,{READER},{WRITER};
GRANT USAGE ON SCHEMA public TO {READER};
GRANT SELECT ON public.autonomous_batches,public.autonomous_batch_jobs,ai_task_bridge.jobs TO {READER};
CREATE POLICY b00106_observer_batch ON public.autonomous_batches FOR SELECT TO {READER}
 USING(id='{batch}'::uuid AND company_id='default');
CREATE POLICY b00106_observer_batch_job ON public.autonomous_batch_jobs FOR SELECT TO {READER}
 USING(batch_id='{batch}'::uuid AND job_key='B001-06');
CREATE POLICY b00106_observer_bridge ON ai_task_bridge.jobs FOR SELECT TO {READER}
 USING(id='{JOB}'::uuid AND source='OPENCLAW'
 AND external_id='batch:{batch}:job:B001-06');
ALTER POLICY b00106_linux_custody_nonce_fixture_insert ON {NONCES}
 RENAME TO b00106_linux_custody_nonce_insert_dev;
ALTER POLICY b00106_linux_custody_nonce_fixture_read ON {NONCES}
 RENAME TO b00106_linux_custody_nonce_read_dev;
ALTER POLICY b00106_linux_custody_nonce_read_dev ON {NONCES}
 USING(job_id='{JOB}'::uuid AND event_id='{EVENT}' AND purpose='{PURPOSE}');
ALTER FUNCTION ai_task_bridge.b00106_linux_nonce_fixture_commit_freshness()
 RENAME TO b00106_linux_nonce_commit_freshness_dev;
ALTER TRIGGER b00106_linux_nonce_fixture_commit_freshness ON {NONCES}
 RENAME TO b00106_linux_nonce_commit_freshness_dev;
ALTER ROLE {READER} NOINHERIT CONNECTION LIMIT 1 VALID UNTIL {lit(credential_deadline)};
ALTER ROLE {READER} SET default_transaction_read_only=on;
ALTER ROLE {WRITER} NOINHERIT CONNECTION LIMIT 1 VALID UNTIL {lit(credential_deadline)};
DELETE FROM {EVENTS} WHERE job_id='{JOB}'::uuid;
"""
        for event in events:
            node_seed+=(f"INSERT INTO {EVENTS}(id,job_id,event_id,kind,sender,payload,received_at) VALUES("+
              ",".join([lit(event["id"])+"::uuid",lit(JOB)+"::uuid",lit(event["event_id"]),
                        lit(event["kind"]),lit(event["sender"]),lit(canon(event["payload"]))+"::jsonb",
                        lit(event["received_at"])+"::timestamptz"])+");\n")
        seeded=sql(node_seed+"COMMIT;",check=False)
        if seeded.returncode:
            # This seed contains public fixture rows only, never passwords.
            primary=next((line for line in seeded.stderr.splitlines() if "ERROR:" in line),"UNKNOWN")
            primary=re.sub(r'\'[^\']*\'|"[^"]*"',"[quoted value]",primary)
            raise RuntimeError("PUBLIC_NODE_FIXTURE_SQL_FAILED:"+primary[:500])
        assert counts()=="0|12"
        node_env.pop("B00106_FIXED_DB_EXPORT_FIXTURE")
        node_env.update({
          "B00106_LINUX_FIXED_DB_FIXTURE_ENABLED":"DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY",
          "B00106_FIXED_DB_INTEGRATION_JSON":canon({
            "port":port,"caPem":cert.read_text(encoding="ascii"),
            "readerPassword":passwords[READER],"writerPassword":passwords[WRITER],
            "credentialDeadline":credential_deadline})})
        node_result=run(NODE,"--test","--test-reporter=tap",adapter_test,
                        env=node_env,timeout=50,check=False)
        node_env.pop("B00106_FIXED_DB_INTEGRATION_JSON")
        if node_result.returncode:
            # Emit only fixed application error identifiers, never raw test
            # output, environment JSON, passwords, key material or SQL data.
            identifiers=sorted(set(re.findall(r"\bB00106_[A-Z0-9_]{3,100}\b",
                                             node_result.stdout+"\n"+node_result.stderr)))
            raise RuntimeError("NODE_FIXED_DB_ADAPTER_E2E_FAILED:"+str(node_result.returncode)+
                               ":"+",".join(identifiers[-8:]))
        assert re.search(r"(?m)^ok \d+ - ACTUAL NODE PG17:",node_result.stdout),"ACTUAL_NODE_TEST_MISSING"
        metrics={k:int(re.search(r"(?m)^# "+k+r" (\d+)$",node_result.stdout).group(1))
                 for k in ("tests","pass","fail","skipped")}
        assert metrics["tests"]==metrics["pass"] and metrics["fail"]==0 and metrics["skipped"]==0
        assert counts()=="1|13","ACTUAL_NODE_PAIR_NOT_COMMITTED"
        print("ACTUAL_NODE_FIXED_ADAPTER_TLS_SCRAM_TRANSACTION_AND_READBACK=PASS",flush=True)
        reset()
        assert counts()=="0|12"
        assert sql("SELECT (SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_issues),"
          "(SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_consumptions)").stdout.strip()=="0|0"
        print(json.dumps({"kind":"B00106_DISPOSABLE_FIXED_NODE_ADAPTER_EVIDENCE",
          "actualIntegrationTests":1,"nodeTestSuite":metrics,"directScramTls":True,
          "independentRoles":True,"finalFixtureNonceAndEventCounts":"0/12",
          "liveChanges":0,"hostCustodyProven":False,"liveAuthorityGranted":False},
          sort_keys=True),flush=True)
        print(json.dumps({"kind":"B00106_DISPOSABLE_LINUX_MIGRATION_PG17_EVIDENCE",
          "checksPassed":len(checks),"checks":checks,"directScramTls":True,
          "observedAtUtc":iso(datetime.now(timezone.utc)),
          "nodeVersion":run(NODE,"--version").stdout.strip(),
          "postgresVersion":sql("SHOW server_version").stdout.strip(),
          "syntheticOnly":True,"liveChanges":0,"hostCustodyProven":False,
          "liveNonceGrantApproved":False,"ownerOtpRows":"0/0",
          "finalFixtureNonceAndEventCounts":"0/12",
          "limitations":["raw SET CONSTRAINTS may check freshness early",
                         "FK does not authenticate payload or host",
                         "Original isolated executor errors are mocked; fixed Node adapter uses separate local TLS integration"],
          "releaseDecision":"NO_GO_LIVE_ENROLLMENT_AND_AUTHORITY_REQUIRED"},sort_keys=True),flush=True)
    finally:
        if started:
            stopped=run(BIN/("pg_ctl"+EXE),"-D",data,"-m","immediate","-w","stop",check=False,timeout=35)
            if stopped.returncode:
                raise RuntimeError("DISPOSABLE_CLUSTER_CLEANUP_STOP_FAILED")
        shutil.rmtree(tmp)
        if tmp.exists(): raise RuntimeError("DISPOSABLE_FILES_CLEANUP_FAILED")
        print("DISPOSABLE_CLUSTER_AND_SYNTHETIC_CREDENTIALS_CLEANUP=COMPLETE",flush=True)

if __name__=="__main__":
    main()
