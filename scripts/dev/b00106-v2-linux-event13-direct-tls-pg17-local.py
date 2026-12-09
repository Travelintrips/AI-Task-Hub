"""B001-06 Linux event13: disposable PostgreSQL 17 direct TLS/SCRAM proof.
LOCAL FIRST ONLY. No hosted DB, REAL custodian credentials, systemd, OTP, worker,
nonce ledger, or PROD writes. Synthetic test keys and temporary roles only.
"""
from __future__ import annotations
import base64
import hashlib
import ipaddress
import json
import os
import secrets
import shutil
import socket
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ed25519, rsa
from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID

BIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
JOB = "978fd789-c82f-487a-8a6c-ba5039f0bf5c"
EVENT = "b00106-postnative-v2-custodian:" + JOB
KIND = "B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED"
SENDER = "cst-dev-independent-source-verifier"
WRITER = "b00106_linux_direct_writer_qa"
READER = "b00106_independent_reader_qa"
NOLOGIN_WRITER = "ai_task_b00106_v2_custodian_event_writer_dev"
TABLE = "ai_task_bridge.job_events"
SCOPE = "CST-DEV-B00106-POSTNATIVE-V2"
BINARIES = ("initdb.exe", "pg_ctl.exe", "psql.exe")
for name in BINARIES:
    assert (BIN / name).is_file(), "DISPOSABLE_PG17_REQUIRED"

def b64url(blob: bytes) -> str:
    return base64.urlsafe_b64encode(blob).decode().rstrip("=")

def synthetic_signed_payload():
    # Real Ed25519 pair, but intentionally not enrolled, pinned, or usable
    # against CST-DEV trust. This is not live OS custody.
    custodian = ed25519.Ed25519PrivateKey.generate()
    independent = ed25519.Ed25519PrivateKey.generate()
    a = custodian.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    b = independent.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    assert hashlib.sha256(a).digest() != hashlib.sha256(b).digest()
    now = datetime.now(timezone.utc)
    issued = now.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    expiry = (now + timedelta(seconds=70)).isoformat(
        timespec="milliseconds").replace("+00:00", "Z")
    nonce = b64url(secrets.token_bytes(32))
    claims = {"jobId":JOB,"eventId":EVENT,"scope":SCOPE,
              "sourceSha256":hashlib.sha256(b"isolated-source").hexdigest(),
              "nonce":nonce,"issuedAt":issued,"expiresAt":expiry}
    # The source-level exact B001-06 signing-byte contract is separately
    # enforced by the existing Node tests. This isolated DB fixture only
    # checks that REAL Ed25519 operations and bound payload reach the DB.
    signed_bytes = ("B00106_SYNTHETIC_LOCAL_EVENT13_TEST_ONLY\n"
                    + json.dumps(claims,sort_keys=True,separators=(",",":"))
                    + "\n").encode()
    signature = custodian.sign(signed_bytes)
    custodian.public_key().verify(signature,signed_bytes)
    bad = bytearray(signed_bytes);bad[-3] ^= 1
    try:
        custodian.public_key().verify(signature,bytes(bad))
        raise AssertionError("FORGED_CUSTODIAN_SIGNATURE_ACCEPTED")
    except Exception as e:
        if isinstance(e,AssertionError):raise
    # A separate verifier key must not impersonate the custodian.
    try:
        independent.public_key().verify(signature,signed_bytes)
        raise AssertionError("UNPINNED_VERIFIER_ACCEPTED")
    except Exception as e:
        if isinstance(e,AssertionError):raise
    return {"scope":SCOPE,
            "authProof":{"version":1,"nonce":nonce,
                         "issuedAt":issued,"expiresAt":expiry,
                         "signature":b64url(signature)},
            "sourceSha256":claims["sourceSha256"]}

def run(*args, timeout=35, env=None, stdin=None, check=True):
    # On Windows a started postmaster can inherit pg_ctl stdout handles;
    # never PIPE/capture pg_ctl output or the parent can hang after startup.
    output = ({"stdout":subprocess.DEVNULL,"stderr":subprocess.DEVNULL}
              if Path(str(args[0])).name.lower()=="pg_ctl.exe"
              else {"capture_output":True})
    result=subprocess.run([str(x) for x in args],input=stdin,
            text=True,env=env,timeout=timeout,**output)
    if check and result.returncode:
        raise RuntimeError("ISOLATED_PG17_COMMAND_FAILED:"+str(Path(str(args[0])).name))
    return result

def ssl_certificate(data:Path):
    private=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"localhost")])
    now=datetime.now(timezone.utc)
    cert=(x509.CertificateBuilder().subject_name(name).issuer_name(name)
          .public_key(private.public_key()).serial_number(x509.random_serial_number())
          .not_valid_before(now-timedelta(minutes=1))
          .not_valid_after(now+timedelta(hours=2))
          .add_extension(x509.SubjectAlternativeName([
              x509.DNSName("localhost"),
              x509.IPAddress(ipaddress.IPv4Address("127.0.0.1"))]),critical=False)
          .add_extension(x509.BasicConstraints(ca=True,path_length=None),critical=True)
          .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),
                         critical=False)
          .sign(private,hashes.SHA256()))
    key=data/"local-server.key"
    pub=data/"local-server.crt"
    key.write_bytes(private.private_bytes(serialization.Encoding.PEM,
       serialization.PrivateFormat.TraditionalOpenSSL,
       serialization.NoEncryption()))
    pub.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    os.chmod(key,0o600)
    return pub,key

def psql_env(role:str,password:str,cert:Path):
    value=os.environ.copy()
    value.update({"PGPASSWORD":password,"PGSSLMODE":"verify-full",
                  "PGSSLROOTCERT":str(cert),"PGCONNECT_TIMEOUT":"5"})
    return value

def main():
    payload=synthetic_signed_payload()
    with socket.socket() as s:
        s.bind(("127.0.0.1",0))
        port=s.getsockname()[1]
    tmp=Path(tempfile.mkdtemp(prefix="b00106-event13-direct-tls-qa-"))
    data=tmp/"data"
    password_admin=secrets.token_urlsafe(27)
    password_writer=secrets.token_urlsafe(27)
    password_reader=secrets.token_urlsafe(27)
    pw=tmp/"qa-admin-password"
    pw.write_text(password_admin+"\n",encoding="ascii")
    started=False
    try:
        init=run(BIN/"initdb.exe","-D",data,"-U","qa_admin",
                  "-A","scram-sha-256","--pwfile",pw,"--no-instructions",
                  "--encoding=UTF8",timeout=60)
        cert,key=ssl_certificate(data)
        hba=data/"pg_hba.conf"
        hba.write_text(
          "hostssl all all 127.0.0.1/32 scram-sha-256\n"
          "host all all 127.0.0.1/32 reject\n"
          "host all all ::1/128 reject\n",encoding="ascii")
        options=(f"-h 127.0.0.1 -p {port} -c ssl=on "
                 f"-c ssl_cert_file={cert} -c ssl_key_file={key} "
                 f"-c password_encryption=scram-sha-256 "
                 f"-c ssl_min_protocol_version=TLSv1.2")
        run(BIN/"pg_ctl.exe","-D",data,"-o",options,
            "-l",tmp/"server.log","-w","start",timeout=60)
        started=True
        def sql(statement,role="qa_admin",password=None,sslmode="verify-full",
                check=True):
            if password is None:
                password={"qa_admin":password_admin,WRITER:password_writer,
                          READER:password_reader}[role]
            env=psql_env(role,password,cert)
            env["PGSSLMODE"]=sslmode
            return run(BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1",
                       "-v","VERBOSITY=verbose",
                       "-h","127.0.0.1","-p",port,
                       "-U",role,"-d","postgres","-At","-f","-",
                       stdin=statement+"\n",env=env,check=check,timeout=20)
        def deny(statement,role=WRITER,password=None,sslmode="verify-full"):
            result=sql(statement,role,password,sslmode,check=False)
            if result.returncode==0:
                raise AssertionError("ISOLATED_AUTH_OR_RLS_FAIL_OPEN")
            return result
        setup=f"""
        CREATE SCHEMA ai_task_bridge;
        CREATE ROLE {NOLOGIN_WRITER} NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER;
        CREATE ROLE {WRITER} LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER
          CONNECTION LIMIT 2 PASSWORD '{password_writer}';
        CREATE ROLE {READER} LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER
          CONNECTION LIMIT 2 PASSWORD '{password_reader}';
        CREATE TABLE {TABLE}(
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          job_id uuid NOT NULL,event_id text NOT NULL UNIQUE,
          kind text NOT NULL,sender text NOT NULL,
          payload jsonb NOT NULL DEFAULT '{{}}'::jsonb,
          received_at timestamptz NOT NULL DEFAULT now());
        ALTER TABLE {TABLE} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE {TABLE} FORCE ROW LEVEL SECURITY;
        GRANT USAGE ON SCHEMA ai_task_bridge TO {WRITER},{READER};
        GRANT INSERT(job_id,event_id,kind,sender,payload)
          ON {TABLE} TO {WRITER};
        GRANT SELECT ON {TABLE} TO {READER};
        CREATE POLICY b00106_exact_writer ON {TABLE} FOR INSERT TO {WRITER}
          WITH CHECK(
           job_id='{JOB}'::uuid AND event_id='{EVENT}' AND
           kind='{KIND}' AND sender='{SENDER}' AND
           current_user='{WRITER}' AND session_user='{WRITER}' AND
           payload->>'scope'='{SCOPE}' AND
           (payload#>>'{{authProof,signature}}') ~ '^[A-Za-z0-9_-]{{86}}$' AND
           (payload#>>'{{authProof,version}}')='1');
        CREATE POLICY b00106_reader ON {TABLE} FOR SELECT TO {READER}
          USING(job_id='{JOB}'::uuid);
        INSERT INTO {TABLE}(job_id,event_id,kind,sender)
        SELECT '{JOB}'::uuid,'historic-'||g::text,'ARCHIVED','QA_ONLY'
        FROM generate_series(1,12) g;
        """
        # Synthetic secrets are only ever passed to this disposable local
        # server and never written to repo/source or printed as evidence.
        sql(setup)
        perms=sql(
          f"""SELECT rolcanlogin,rolsuper,rolbypassrls
          FROM pg_roles WHERE rolname='{NOLOGIN_WRITER}'""").stdout.strip()
        assert perms=="f|f|f", "HISTORICAL_NOLOGIN_ROLE_DRIFT"
        writer_perms=sql(
          f"""SELECT has_table_privilege('{WRITER}','{TABLE}','SELECT'),
            has_table_privilege('{WRITER}','{TABLE}','INSERT'),
            has_column_privilege('{WRITER}','{TABLE}','payload','INSERT'),
            has_table_privilege('{WRITER}','{TABLE}','UPDATE'),
            has_table_privilege('{WRITER}','{TABLE}','DELETE')""").stdout.strip()
        assert writer_perms=="f|f|t|f|f",writer_perms
        tls=sql(
          """SELECT current_user::text,session_user::text,
          (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid())""",
          WRITER).stdout.strip()
        assert tls==f"{WRITER}|{WRITER}|t",tls
        print("DIRECT_SCRAM_TLS_WRITER_CURRENT_SESSION=PASS")
        # Real network-role authentication, not SET ROLE from a superuser.
        deny("SELECT 1",WRITER,password="invalid-qa-password")
        deny("SELECT 1",WRITER,sslmode="disable")
        deny(f"SET ROLE {WRITER}",READER)
        deny(f"SELECT * FROM {TABLE}",WRITER)
        deny(f"DELETE FROM {TABLE}",WRITER)
        deny(f"UPDATE {TABLE} SET kind='BAD'",WRITER)
        deny(f"SELECT * FROM {TABLE}",NOLOGIN_WRITER,password="bad")
        print("WRONG_PASSWORD_NON_TLS_SET_ROLE_AND_PRIVILEGES=DENIED")
        payload_json=json.dumps(payload,separators=(",",":"))
        assert "'" not in payload_json
        def event_sql(job=JOB,event=EVENT,kind=KIND,sender=SENDER,
                      value=payload_json):
            return (f"INSERT INTO {TABLE}(job_id,event_id,kind,sender,payload) "
                    f"VALUES ('{job}'::uuid,'{event}','{kind}','{sender}',"
                    f"'{value}'::jsonb)")
        for stmt in [
          event_sql(event="wrong-event13"),
          event_sql(kind="JOB_CLAIMED"),
          event_sql(sender="OWNER"),
          event_sql(job="11111111-1111-4111-8111-111111111111"),
          event_sql(value='{"scope":"CST-PROD","authProof":{"version":1}}'),
        ]: deny(stmt)
        print("WRONG_JOB_EVENT_SENDER_SIGNATURE_SCOPE=DENIED")
        def race(_):
            return sql(event_sql(),WRITER,check=False)
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes=list(pool.map(race,range(2)))
        winners=[r for r in outcomes if r.returncode==0]
        failures=[r for r in outcomes if r.returncode!=0]
        assert len(winners)==1, "EVENT13_MUST_HAVE_ONE_INSERT"
        assert len(failures)==1, "EVENT13_CONCURRENT_REPLAY_NOT_REJECTED"
        assert "23505" in failures[0].stderr, "REPLAY_MUST_RAISE_UNIQUE"
        replay=deny(event_sql())
        assert "23505" in replay.stderr
        observed=sql(
          f"""SELECT COUNT(*)::int,COUNT(DISTINCT event_id)::int,
          COUNT(*) FILTER(WHERE kind='JOB_CLAIMED')::int
          FROM {TABLE} WHERE job_id='{JOB}'::uuid""",READER).stdout.strip()
        assert observed=="13|13|0",observed
        proof=sql(
          f"""SELECT event_id,kind,sender,
          payload->>'scope',
          length(payload#>>'{{authProof,signature}}')
          FROM {TABLE} WHERE event_id='{EVENT}'""",READER).stdout.strip()
        assert proof==f"{EVENT}|{KIND}|{SENDER}|{SCOPE}|86",proof
        print("ONE_EVENT13_CONCURRENT_WINNER_REPLAY_DENIED=PASS")
        print("INDEPENDENT_SCOPED_READER_POST_COMMIT_13_OF_13=PASS")
        print("SYNTHETIC_ED25519_SIGNATURE_AND_NONCE_BINDING=PASS")
        print("LIVE_OS_CUSTODY_OR_REAL_DATABASE_WRITER=NOT_PROVEN")
        print("LIVE_EVENT13_OWNER_OTP_WORKER_PROD=NO_GO")
        print("DISPOSABLE_B00106_DIRECT_TLS_EVENT13_FINAL=PASS")
    finally:
        if started:
            run(BIN/"pg_ctl.exe","-D",data,"-m","immediate",
                "-w","stop",check=False,timeout=35)
        shutil.rmtree(tmp,ignore_errors=True)

if __name__=="__main__":
    main()
