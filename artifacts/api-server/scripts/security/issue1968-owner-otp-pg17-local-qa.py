#!/usr/bin/env python3
"""Issue #1968: disposable, localhost-only PostgreSQL 17 security QA.

Never connects to CST-DEV or PROD; creates a new temporary PGDATA, starts a
private localhost PostgreSQL instance, tests role separation and concurrency,
and shuts it down. This is NOT a migration or deployment tool.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import os
import shutil
import socket
import subprocess
import tempfile
import time
import uuid

PG_BIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
FIXTURE = Path(__file__).with_name("issue1968-owner-otp-pg17-qa-only.sql")
DB_NAME = "issue1968_qa"
ADMIN = "qa_admin"
ISSUER = "issue1968_qa_issuer"
READER = "issue1968_qa_reader"
TBL = "issue1968_qa.otp_reservations"
UID = "11111111-1111-4111-8111-111111111111"
CANDIDATE = "823a17fcaa0edd047991dc327bfd39713ca8a649"
ARCHIVE = "9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5"
BASELINE = "bd179706aa2ee578f01d630145249db7e4c28549"
ROLLBACK_PLAN = "c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2"
case_count = 0


def run(argv, timeout=50):
    is_pgctl = Path(str(argv[0])).name.lower() == "pg_ctl.exe"
    result = subprocess.run(
        [str(v) for v in argv],
        stdout=subprocess.DEVNULL if is_pgctl else subprocess.PIPE,
        stderr=subprocess.DEVNULL if is_pgctl else subprocess.PIPE,
        text=True, errors="replace", timeout=timeout,
        creationflags=0x08000000 if os.name == "nt" else 0
    )
    return result


def check(ok, name, detail=None):
    global case_count
    if not ok:
        raise AssertionError(f"FAIL: {name}: {str(detail)[:350]}")
    case_count += 1
    print(f"PASS[{case_count}] {name}", flush=True)


def free_local_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def quote(text):
    assert text.isascii() and all(c in "abcdef0123456789" for c in text)
    return "'" + text + "'"


def main():
    assert FIXTURE.is_file(), "fixture SQL not found"
    pgctl = PG_BIN / "pg_ctl.exe"
    initdb = PG_BIN / "initdb.exe"
    psql = PG_BIN / "psql.exe"
    for p in (pgctl, initdb, psql):
        assert p.is_file(), f"Postgres17 missing {p.name}"
    # This private port is not exposed on any nonloopback interface.
    port = free_local_port()
    with tempfile.TemporaryDirectory(prefix="cst-issue1968-pg17-qa-") as scratch:
        root = Path(scratch)
        data_dir = root / "pgdata"
        log = root / "server.log"
        startup = run([
            initdb, "-D", data_dir, "-U", ADMIN,
            "--auth-host=trust", "--auth-local=trust",
            "--encoding=UTF8", "--locale=C", "--no-instructions"
        ], timeout=90)
        check(startup.returncode == 0, "disposable PG17 cluster initialized", startup.stderr)
        conf = data_dir / "postgresql.conf"
        with conf.open("a", encoding="ascii") as f:
            f.write("\nlisten_addresses = '127.0.0.1'\n")
            f.write(f"port = {port}\n")
            f.write("fsync = on\nmax_connections=16\n")
        started = False

        def sql(query, user=ADMIN, db=DB_NAME):
            return run([psql, "-h", "127.0.0.1", "-p", str(port),
                       "-U", user, "-d", db, "-X", "-q", "-t", "-A",
                       "-v", "ON_ERROR_STOP=1", "-c", query], timeout=25)

        def require_success(query, user=ADMIN, db=DB_NAME):
            result = sql(query, user=user, db=db)
            if result.returncode != 0:
                raise AssertionError(f"unexpected SQL error: {result.stderr[:900]}")
            return result.stdout.strip()

        try:
            st = run([pgctl, "-D", data_dir, "-l", log, "-w", "start"], timeout=35)
            check(st.returncode == 0, "private cluster running on loopback", st.stderr)
            started = True
            check("17." in require_success("SHOW server_version;", db="postgres"), "PostgreSQL 17 active")
            require_success("CREATE DATABASE issue1968_qa;", db="postgres")
            fixture_run = run([psql, "-h", "127.0.0.1", "-p", str(port),
                               "-U", ADMIN, "-d", DB_NAME,
                               "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", FIXTURE])
            check(fixture_run.returncode == 0, "QA RLS/grant SQL executed", fixture_run.stderr)
            meta = require_success(f"""SELECT
                c.relrowsecurity::text||'|'||c.relforcerowsecurity::text
                FROM pg_class c WHERE c.oid='{TBL}'::regclass;""")
            check(meta == "true|true", "RLS enabled and forced")

            roles = require_success("""
                SELECT string_agg(rolname||':'||rolbypassrls||':'||rolsuper||':'||
                    rolcreaterole||':'||rolconnlimit, '|'
                    ORDER BY rolname)
                FROM pg_roles WHERE rolname IN
                   ('issue1968_qa_issuer','issue1968_qa_reader');""")
            check("issuer:false:false:false:2" in roles and
                  "reader:false:false:false:2" in roles, "least-privilege nonbypass roles")

            permissions = require_success(f"""SELECT
                  has_table_privilege('{READER}','{TBL}','INSERT')::text||'|'||
                  has_table_privilege('{READER}','{TBL}','UPDATE')::text||'|'||
                  has_table_privilege('{ISSUER}','{TBL}','DELETE')::text;""")
            check(permissions == "false|false|false",
                  "reader cannot write; issuer cannot delete")

            AUTH_SESSION_ID = "44444444-4444-4444-8444-444444444444"
            OWNER_INTERNAL_ID = 7
            OWNER_EMAIL_SHA = "c"*64
            OWNER_SESSION_SHA = "a"*64
            REVIEW_RECEIPT_SHA = "b"*64

            def attempt_digest(ticket, nonce, baseline=BASELINE, candidate=CANDIDATE, archive=ARCHIVE, rollback=ROLLBACK_PLAN):
                attempt = {
                    "kind": "ISSUE1968_ONE_SHOT_ATTEMPT_V1",
                    "ticketId": ticket,
                    "nonceSha256": nonce,
                    "ownerGoogleUid": UID,
                    "ownerAuthSessionId": AUTH_SESSION_ID,
                    "ownerInternalUserId": OWNER_INTERNAL_ID,
                    "ownerEmailSha256": OWNER_EMAIL_SHA,
                    "ownerSessionSha256": OWNER_SESSION_SHA,
                    "reviewReceiptSha256": REVIEW_RECEIPT_SHA,
                    "rollbackPlanSha256": rollback,
                    "baselineSha": baseline,
                    "candidateSha": candidate,
                    "archiveSha256": archive,
                }
                raw = __import__("json").dumps(attempt,sort_keys=True,separators=(",",":")).encode()
                return hashlib.sha256(raw).hexdigest()

            def add(ticket, nonce, seconds=80, baseline=BASELINE, candidate=CANDIDATE, archive=ARCHIVE, rollback=ROLLBACK_PLAN):
                ticket_sha = hashlib.sha256(ticket.encode()).hexdigest()
                owner_sha = hashlib.sha256(UID.encode()).hexdigest()
                return f"""INSERT INTO {TBL}
                    (ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
                     owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
                     owner_email_sha256,owner_session_sha256,review_receipt_sha256,
                     rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at)
                    VALUES ({quote(ticket)},{quote(ticket_sha)},{quote(nonce)},'{UID}',
                     {quote(owner_sha)},'{AUTH_SESSION_ID}',{OWNER_INTERNAL_ID},
                     '{OWNER_EMAIL_SHA}','{OWNER_SESSION_SHA}','{REVIEW_RECEIPT_SHA}',
                     '{rollback}','{baseline}','{candidate}','{archive}',
                     clock_timestamp()+interval '{seconds} seconds')
                    ON CONFLICT DO NOTHING RETURNING ticket_id;"""

            def consume(ticket, nonce):
                attempt_sha = attempt_digest(ticket, nonce)
                return f"""UPDATE {TBL} SET attempt_used_at=clock_timestamp(),attempt_sha256='{attempt_sha}'
                    WHERE ticket_id={quote(ticket)} AND nonce_sha256={quote(nonce)}
                    AND owner_google_uid='{UID}' AND owner_auth_session_id='{AUTH_SESSION_ID}'
                    AND owner_internal_user_id={OWNER_INTERNAL_ID}
                    AND owner_email_sha256='{OWNER_EMAIL_SHA}'
                    AND owner_session_sha256='{OWNER_SESSION_SHA}'
                    AND review_receipt_sha256='{REVIEW_RECEIPT_SHA}'
                    AND rollback_plan_sha256='{ROLLBACK_PLAN}'
                    AND baseline_sha='{BASELINE}' AND candidate_sha='{CANDIDATE}'
                    AND archive_sha256='{ARCHIVE}' AND attempt_used_at IS NULL
                    AND attempt_sha256 IS NULL AND expires_at>clock_timestamp()
                    RETURNING ticket_id;"""

            a, b = "a"*32, "1"*64
            check(require_success(add(a,b), user=ISSUER) == a,
                  "issuer inserts one immutable challenge")
            check(require_success(add(a,b), user=ISSUER) == "",
                  "duplicate ticket cannot reissue")

            reader_row = require_success(f"""SELECT nonce_sha256||'|'||
                    (attempt_used_at IS NOT NULL)::text||'|'||baseline_sha||'|'||candidate_sha||'|'||archive_sha256||'|'||rollback_plan_sha256 FROM {TBL}
                    WHERE ticket_id={quote(a)};""", user=READER)
            check(reader_row == f"{b}|false|{BASELINE}|{CANDIDATE}|{ARCHIVE}|{ROLLBACK_PLAN}",
                  "separate reader sees exact persisted release and rollback binding")
            check(require_success(consume(a,b), user=ISSUER) == a,
                  "issuer atomically burns OTP ticket once")
            check(require_success(consume(a,b), user=ISSUER) == "",
                  "attempt replay cannot consume twice")
            check(require_success(f"""SELECT (attempt_used_at IS NOT NULL)::text||'|'||
                    (attempt_sha256 IS NOT NULL)::text
                    FROM {TBL} WHERE ticket_id='{a}';""", user=READER) == "true|true",
                  "independent reader verifies consumed timestamp and immutable attempt digest")

            x,y = "d"*32, "2"*64
            check(require_success(add(x,y),user=ISSUER)==x,
                  "second ticket created for concurrency case")
            with ThreadPoolExecutor(max_workers=2) as executor:
                r = list(executor.map(lambda _: sql(consume(x,y),user=ISSUER),range(2)))
            check(all(q.returncode == 0 for q in r) and
                  sum(q.stdout.strip()==x for q in r)==1,
                  "two concurrent attempts: exactly one burn")

            # PostgreSQL RLS can reject a forbidden UPDATE by matching zero
            # rows (rather than raising an error). Verify both the zero-row
            # RETURNING and the independent reader's retained consumed state.
            check(require_success(
                  f"UPDATE {TBL} SET attempt_used_at=NULL WHERE ticket_id='{a}' RETURNING ticket_id;",
                  user=ISSUER) == "" and
                  require_success(
                  f"SELECT (attempt_used_at IS NOT NULL)::text FROM {TBL} WHERE ticket_id='{a}';",
                  user=READER) == "true",
                  "attempt cannot be reset to unused")

            check(sql(add("e"*32,"3"*64,archive="f"*64),user=ISSUER).returncode != 0,
                  "wrong release checksum rejected by DB")
            check(sql(add("7"*32,"5"*64,rollback="f"*64),user=ISSUER).returncode != 0,
                  "wrong rollback plan digest rejected by DB")
            check(sql(add("8"*32,"6"*64,baseline="f"*40),user=ISSUER).returncode != 0,
                  "wrong prior gateway baseline rejected by DB")
            check(sql(f"SELECT password_hash FROM ai_platform.internal_users;",
                      user=READER).returncode != 0,
                  "reader cannot access internal Owner password hashes")
            check(sql(f"UPDATE {TBL} SET attempt_used_at=clock_timestamp();",
                      user=READER).returncode != 0,
                  "reader cannot mutate OTP records")

            check(sql(f"DELETE FROM {TBL};",user=ISSUER).returncode != 0,
                  "issuer cannot delete audit record")
            check(sql(f"TRUNCATE {TBL};",user=ISSUER).returncode != 0,
                  "issuer cannot truncate audit records")
            check(sql(f"ALTER TABLE {TBL} DISABLE ROW LEVEL SECURITY;",
                      user=ISSUER).returncode != 0,
                  "issuer cannot disable RLS")

            exp,nex="f"*32,"4"*64
            check(require_success(add(exp,nex,seconds=1),user=ISSUER)==exp,
                  "short lived synthetic ticket issued")
            time.sleep(2.1)
            check(require_success(consume(exp,nex),user=ISSUER)=="",
                  "expired OTP cannot be consumed")

            check(require_success(f"SELECT count(*) FROM {TBL};",user=READER)=="3",
                  "independent reader sees exactly three immutable tickets")

            decisions = "issue1968_qa.signed_owner_decisions"
            writer = "issue1968_qa_decision_writer"
            decision_reader = "issue1968_qa_decision_reader"
            check(require_success(f"SELECT relrowsecurity::text||'|'||relforcerowsecurity::text FROM pg_class WHERE oid='{decisions}'::regclass") == "true|true",
                  "decision table requires FORCE RLS")
            decision_roles = require_success("""
                SELECT string_agg(rolname||':'||rolbypassrls||':'||rolsuper||':'||
                    rolcreaterole||':'||rolconnlimit,'|' ORDER BY rolname)
                FROM pg_roles WHERE rolname IN
                  ('issue1968_qa_decision_writer','issue1968_qa_decision_reader');""")
            check("decision_writer:false:false:false:2" in decision_roles and
                  "decision_reader:false:false:false:2" in decision_roles,
                  "decision writer/reader are distinct limited nonbypass principals")
            permissions = require_success(f"""SELECT
                has_any_column_privilege('{writer}','{decisions}','INSERT')::text||'|'||
                has_any_column_privilege('{writer}','{decisions}','SELECT')::text||'|'||
                has_table_privilege('{writer}','{decisions}','UPDATE')::text||'|'||
                has_any_column_privilege('{decision_reader}','{decisions}','SELECT')::text||'|'||
                has_any_column_privilege('{decision_reader}','{decisions}','INSERT')::text;""")
            check(permissions == "true|false|false|true|false",
                  "decision writer INSERT only and independent reader SELECT only")
            check(sql(f"DELETE FROM {decisions};", user=writer).returncode != 0,
                  "decision writer cannot delete consent evidence")
            check(sql(f"TRUNCATE {decisions};", user=writer).returncode != 0,
                  "decision writer cannot truncate consent evidence")
            check(sql(f"UPDATE {decisions} SET receipt_sha256='{'0'*64}';",
                      user=writer).returncode != 0,
                  "decision writer cannot overwrite signed evidence")
            check(sql(f"ALTER TABLE {decisions} DISABLE ROW LEVEL SECURITY;",
                      user=writer).returncode != 0,
                  "decision writer cannot disable FORCE RLS")
            check(sql(f"SELECT * FROM {TBL};", user=decision_reader).returncode != 0,
                  "decision reader cannot inspect OTP issuer records")
            check(sql(f"SELECT * FROM {decisions};", user=writer).returncode != 0,
                  "decision writer cannot read signed evidence")
            check(sql(f"INSERT INTO {decisions} DEFAULT VALUES;",
                      user=decision_reader).returncode != 0,
                  "independent decision reader cannot append consent")

            node_path = Path.home() / 'AppData' / 'Local' / 'OpenClaw' / 'deps' / 'portable-node' / 'node.exe'
            app_test = Path(__file__).with_name('issue1968-owner-otp-pg17-app-qa.mjs')
            assert node_path.is_file() and app_test.is_file(), 'local Node PG17 integration prerequisites absent'
            synthetic_env = os.environ.copy()
            synthetic_env['ISSUE1968_LOCAL_PG_QA_PORT'] = str(port)
            app_run = subprocess.run([str(node_path),str(app_test)],
                capture_output=True,text=True,errors='replace',
                timeout=35,env=synthetic_env,creationflags=0x08000000)
            if app_run.returncode != 0:
                print('PG17_APPLICATION_QA_ERROR='+(app_run.stderr or app_run.stdout)[-1600:],flush=True)
            check(app_run.returncode == 0 and
                  'LOCAL_ISSUE1968_REAL_PG_APP_E2E=11/11_PASS' in app_run.stdout,
                  'real PostgreSQL17-backed OTP source module E2E')
            print('NODE_REAL_PG_E2E=11/11_PASS',flush=True)
            decision_app = Path(__file__).with_name('issue1968-owner-decision-pg17-app-qa.mjs')
            assert decision_app.is_file(), 'local decision Node integration missing'
            decision_run = subprocess.run([str(node_path),str(decision_app)],
                capture_output=True,text=True,errors='replace',
                timeout=35,env=synthetic_env,creationflags=0x08000000)
            if decision_run.returncode != 0:
                print('PG17_SIGNED_DECISION_QA_ERROR='+
                      (decision_run.stderr or decision_run.stdout)[-2200:],flush=True)
            check(decision_run.returncode == 0 and
                  'ISSUE1968_REAL_PG_DECISION_E2E=11/11_PASS' in decision_run.stdout,
                  'real PostgreSQL17 append-only signed decision independent readback')
            print('NODE_REAL_PG_SIGNED_DECISION_E2E=11/11_PASS',flush=True)
            print(f"LOCAL_PG17_RESULTS={case_count}/{case_count}_PASS",flush=True)
            print("ENVIRONMENT=DISPOSABLE_LOOPBACK_DATABASE_ONLY",flush=True)
            print("CST_DEV_OR_PROD_CONNECTIONS=0",flush=True)
            print("REAL_OWNER_OTP_OR_EMAIL=0",flush=True)
            print("OWNER_RELEASE_AUTHORIZED=false",flush=True)
        finally:
            if started:
                stop=run([pgctl,"-D",data_dir,"-m","fast","-w","stop"],timeout=30)
                print("LOCAL_PG17_STOPPED="+str(stop.returncode==0),flush=True)


if __name__ == "__main__":
    main()
