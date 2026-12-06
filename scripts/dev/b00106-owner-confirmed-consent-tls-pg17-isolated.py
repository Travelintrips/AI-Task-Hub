"""Isolated LOCAL FIRST PostgreSQL17 TLS/SCRAM and Node consent adapter.
NO Supabase or production connection; no email, claim, worker, ACK or owner.
"""
from datetime import datetime,timedelta,timezone
from pathlib import Path
import ipaddress,socket,subprocess,tempfile,shutil,os
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import rsa

ROOT=Path(__file__).resolve().parents[2]
BIN=Path(r"C:\Program Files\PostgreSQL\17\bin")
DDL=ROOT/"scripts/dev/b00106-owner-confirmed-consent-dormant.sql"
ROLE_DDL=ROOT/"scripts/dev/b00106-owner-confirmed-consent-dormant-roles.sql"
NODE=ROOT/"scripts/dev/b00106-owner-confirmed-consent-tls-pg17-qa.mjs"
JOB="978fd789-c82f-487a-8a6c-ba5039f0bf5c"
AUDIT="11111111-1111-4111-8111-111111111111"
WRITER="ai_task_b00106_consent_writer_dev"
READER="ai_task_b00106_consent_reader_dev"
TABLE="ai_task_bridge.b00106_owner_confirmed_consents"

def run(args,check=True,timeout=40,**kwargs):
    return subprocess.run([str(x) for x in args],check=check,
        timeout=timeout,**kwargs)
def sql(text=None,file=None,tuples=False):
    args=[BIN/"psql.exe","-X","-w","-v","ON_ERROR_STOP=1",
        "-h","127.0.0.1","-p",str(port),"-U","qa_admin","-d","postgres"]
    if tuples:args+=["-A","-t"]
    return args+(["-f",file] if file else ["-c",text])
def query(text,tuples=False):
    return run(sql(text,tuples=tuples),capture_output=True,text=True).stdout.strip()
with socket.socket() as s:
    s.bind(("127.0.0.1",0))
    port=s.getsockname()[1]
root=Path(tempfile.mkdtemp(prefix="b00106-consent-pg17-tls-"))
data=root/"data"
started=False
try:
    assert all(x.exists() for x in [BIN/"initdb.exe",BIN/"psql.exe",DDL,ROLE_DDL,NODE])
    run([BIN/"initdb.exe","-A","trust","-U","qa_admin","-D",data,
        "--no-instructions","--encoding=UTF8"],
        stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=45)
    key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    now=datetime.now(timezone.utc)
    subject=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"localhost")])
    cert=(x509.CertificateBuilder().subject_name(subject).issuer_name(subject)
        .public_key(key.public_key()).serial_number(x509.random_serial_number())
        .not_valid_before(now-timedelta(days=1)).not_valid_after(now+timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost"),
         x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]),critical=False)
        .sign(key,hashes.SHA256()))
    certpath=data/"server.crt"
    certpath.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    (data/"server.key").write_bytes(key.private_bytes(
        serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption()))
    hba=data/"pg_hba.conf"
    rules="".join(
        f"hostnossl postgres {name} 127.0.0.1/32 reject\n"+
        f"hostssl postgres {name} 127.0.0.1/32 scram-sha-256\n"
        for name in (WRITER,READER))
    hba.write_text(rules+hba.read_text(encoding="utf8"),encoding="utf8")
    with (root/"startup.log").open("wb") as out:
        run([BIN/"pg_ctl.exe","-D",data,"-o",
           f"-h 127.0.0.1 -p {port} -c ssl=on -c ssl_cert_file=server.crt -c ssl_key_file=server.key",
           "-l",root/"server.log","-w","start"],
           stdout=out,stderr=subprocess.STDOUT,timeout=40)
    started=True
    query(f"""CREATE SCHEMA ai_task_bridge;
      CREATE ROLE anon NOLOGIN;CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;CREATE ROLE aicore_dev_runtime NOLOGIN;
      CREATE TABLE ai_task_bridge.b00106_owner_approval_evidence (
        event_id uuid NOT NULL UNIQUE,job_id uuid NOT NULL);
      INSERT INTO ai_task_bridge.b00106_owner_approval_evidence
        VALUES('{AUDIT}'::uuid,'{JOB}'::uuid);""")
    run(sql(file=DDL),capture_output=True,text=True)
    assert query(f"SELECT (relrowsecurity AND relforcerowsecurity)::int FROM pg_class WHERE oid='{TABLE}'::regclass",tuples=True)=="1"
    assert query(f"SELECT count(*) FROM pg_policy WHERE polrelid='{TABLE}'::regclass",tuples=True)=="0"
    rights=query(f"""SELECT has_table_privilege('anon','{TABLE}','INSERT')::int,
      has_table_privilege('authenticated','{TABLE}','SELECT')::int""",tuples=True)
    assert rights=="0|0",rights
    run(sql(file=ROLE_DDL),capture_output=True,text=True)
    disabled=query(f"""SELECT rolname,rolcanlogin::int FROM pg_roles
      WHERE rolname IN ('{WRITER}','{READER}') ORDER BY rolname""",tuples=True)
    assert disabled==f"{READER}|0\n{WRITER}|0",disabled
    # Test-only activation in disposable DB, never on CST-DEV.
    query("SET password_encryption='scram-sha-256';")
    query(f"ALTER ROLE {WRITER} LOGIN CONNECTION LIMIT 2 PASSWORD "
      + "'QA_ONLY_B00106_CONFIRMED_WRITER_2026'")
    query(f"ALTER ROLE {READER} LOGIN CONNECTION LIMIT 1 PASSWORD "
      + "'QA_ONLY_B00106_CONFIRMED_READER_2026'")
    env=dict(os.environ)
    env["NODE_ENV"]="test"
    p=run(["node",NODE,str(port),certpath],check=False,
       capture_output=True,text=True,timeout=40,env=env)
    if p.returncode!=0:
        print("B00106_NODE_PG17_VALIDATION=BLOCKED")
        print(p.stdout[-1400:].replace("QA_ONLY_","[QA]"))
        raise AssertionError("REAL_NODE_CONSENT_ADAPTER_FAILED")
    assert "B00106_CONFIRMED_CONSENT_REAL_PG17_TLS_SCRAM_RLS=PASS" in p.stdout,p.stdout
    assert query(f"SELECT count(*) FROM {TABLE}",tuples=True)=="1"
    print(p.stdout.strip())
    print("B00106_CONFIRMED_CONSENT_ISOLATED=PASS_REAL_TLS_SCRAM_ROLE_RLS")
    print("CST_DEV_WRITES=0; PROD_WRITES=0; OWNER_APPROVAL_LIVE=FALSE")
finally:
    if started:
        with (root/"shutdown.log").open("wb") as out:
            run([BIN/"pg_ctl.exe","-D",data,"-m","immediate","-w","stop"],
                check=False,stdout=out,stderr=subprocess.STDOUT,timeout=30)
    shutil.rmtree(root,ignore_errors=True)
