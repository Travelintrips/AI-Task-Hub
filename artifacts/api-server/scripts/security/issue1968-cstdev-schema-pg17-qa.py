#!/usr/bin/env python3
"""Disposable PG17 test of the exact CST-DEV Issue #1968 schema candidate.

Uses only a temporary loopback cluster and synthetic Auth/internal Owner rows.
Never connects to CST-DEV or PROD; shuts the cluster down and deletes PGDATA.
"""
from __future__ import annotations

import importlib.util
import os
import socket
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

PG_BIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
ROOT = Path(__file__).resolve().parent
DDL = ROOT / "issue1968-cstdev-schema-candidate-v2.sql"
READER = ROOT / "issue1968-evidence-reader.py"
ADMIN = "qa_admin"
DB = "postgres"
OWNER_UID = "11111111-1111-4111-8111-111111111111"
SESSION_ID = "44444444-4444-4444-8444-444444444444"
OWNER_INTERNAL_ID = 7
OWNER_EMAIL = "owner@invalid.example"
PASSWORDS = {
    "issue1968_owner_otp_issuer": "qa-issue1968-issuer-password",
    "issue1968_signer_evidence_reader": "qa-issue1968-reader-password",
    "issue1968_owner_decision_writer": "qa-issue1968-decision-writer-password",
    "issue1968_owner_decision_reader": "qa-issue1968-decision-reader-password",
}
passed = 0


def run(argv, timeout=60):
    is_pgctl = Path(str(argv[0])).name.lower() == "pg_ctl.exe"
    return subprocess.run(
        [str(x) for x in argv],
        stdout=subprocess.DEVNULL if is_pgctl else subprocess.PIPE,
        stderr=subprocess.DEVNULL if is_pgctl else subprocess.PIPE,
        text=True, errors="replace", timeout=timeout,
        creationflags=0x08000000 if os.name == "nt" else 0
    )


def check(ok, label, detail=None):
    global passed
    if not ok:
        raise AssertionError(f"FAIL: {label}: {str(detail)[:900]}")
    passed += 1
    print(f"PASS[{passed}] {label}", flush=True)


def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main():
    for f in (DDL, READER, PG_BIN / "initdb.exe", PG_BIN / "pg_ctl.exe", PG_BIN / "psql.exe"):
        assert f.is_file(), f"required test input missing: {f.name}"
    port = free_port()
    with tempfile.TemporaryDirectory(prefix="cst-issue1968-schema-pg17-") as scratch:
        root = Path(scratch)
        data = root / "pgdata"
        log = root / "postgres.log"
        init = run([
            PG_BIN / "initdb.exe", "-D", data, "-U", ADMIN,
            "--auth-host=trust", "--auth-local=trust",
            "--encoding=UTF8", "--locale=C", "--no-instructions"
        ], timeout=90)
        check(init.returncode == 0, "temporary PG17 cluster initialized", init.stderr)
        conf = data / "postgresql.conf"
        with conf.open("a", encoding="ascii") as f:
            f.write(f"\nlisten_addresses='127.0.0.1'\nport={port}\nfsync=on\nmax_connections=16\n")
        pgctl = PG_BIN / "pg_ctl.exe"
        started = False

        def sql(query, user=ADMIN, timeout=30):
            return run([
                PG_BIN / "psql.exe", "-h", "127.0.0.1", "-p", str(port),
                "-U", user, "-d", DB, "-X", "-q", "-t", "-A",
                "-v", "ON_ERROR_STOP=1", "-c", query
            ], timeout=timeout)

        def require(query, user=ADMIN):
            result = sql(query, user)
            if result.returncode != 0:
                raise AssertionError(result.stderr[-1200:])
            return result.stdout.strip()

        try:
            start = run([pgctl, "-D", data, "-l", log, "-w", "start"], timeout=45)
            check(start.returncode == 0, "PG17 listening only on loopback", start.stderr)
            started = True
            check("17." in require("SHOW server_version;"), "PostgreSQL 17 active")

            bootstrap = """
              CREATE ROLE anon NOLOGIN;
              CREATE ROLE authenticated NOLOGIN;
              CREATE ROLE service_role NOLOGIN;
              CREATE SCHEMA auth;
              CREATE SCHEMA ai_platform;
              CREATE TABLE auth.users(
                id uuid PRIMARY KEY,email text NOT NULL,email_confirmed_at timestamptz,
                deleted_at timestamptz,is_anonymous boolean NOT NULL DEFAULT false
              );
              CREATE TABLE auth.sessions(
                id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),
                created_at timestamptz NOT NULL DEFAULT clock_timestamp(),not_after timestamptz
              );
              CREATE TABLE auth.identities(
                user_id uuid NOT NULL REFERENCES auth.users(id),provider text NOT NULL,
                provider_id text NOT NULL
              );
              CREATE TABLE ai_platform.internal_users(
                id integer PRIMARY KEY,email text NOT NULL,role text NOT NULL,
                account_type text NOT NULL,status text NOT NULL,
                must_change_password boolean NOT NULL,password_hash text
              );
              ALTER TABLE ai_platform.internal_users ENABLE ROW LEVEL SECURITY;
              ALTER TABLE ai_platform.internal_users FORCE ROW LEVEL SECURITY;
            """
            boot = sql(bootstrap)
            check(boot.returncode == 0, "synthetic Supabase Auth and internal-user schemas created", boot.stderr)

            ddl = run([
                PG_BIN / "psql.exe", "-h", "127.0.0.1", "-p", str(port),
                "-U", ADMIN, "-d", DB, "-X", "-q",
                "-v", "ON_ERROR_STOP=1", "-f", DDL
            ], timeout=60)
            check(ddl.returncode == 0, "exact CST-DEV schema candidate v2 applied to disposable PG17", ddl.stderr)

            run_id_type = require("""
              SELECT format_type(a.atttypid,a.atttypmod)
              FROM pg_attribute a
              JOIN pg_class c ON c.oid=a.attrelid
              JOIN pg_namespace n ON n.oid=c.relnamespace
              WHERE n.nspname='ai_platform'
                AND c.relname='issue1968_openclaw_review_receipts'
                AND a.attname='review_run_id' AND NOT a.attisdropped;
            """)
            check(run_id_type == "text", "OpenClaw runId uses text storage (supports resp_ IDs)")

            meta = require("""
              SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
              WHERE n.nspname='ai_platform'
                AND c.relname IN ('issue1968_openclaw_review_receipts',
                  'issue1968_review_receipt_revocations','issue1968_owner_otp_reservations',
                  'issue1968_signed_owner_decisions')
                AND c.relrowsecurity AND c.relforcerowsecurity;
            """)
            check(meta == "4", "all four Issue #1968 tables have ENABLE and FORCE RLS")

            role_facts = require("""
              SELECT count(*) FROM pg_roles
              WHERE rolname IN ('issue1968_owner_otp_issuer',
                'issue1968_openclaw_review_receipt_writer',
                'issue1968_review_receipt_revoker',
                'issue1968_signer_evidence_reader',
                'issue1968_owner_decision_writer','issue1968_owner_decision_reader')
                AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
                AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolinherit;
            """)
            check(role_facts == "6", "all six service roles are NOLOGIN and least privilege")

            membership = require("""
              SELECT count(*) FROM pg_auth_members m
              JOIN pg_roles r ON r.oid=m.member
              WHERE r.rolname LIKE 'issue1968_%';
            """)
            check(membership == "0", "no Issue #1968 role membership escalation")

            for role,password in PASSWORDS.items():
                altered = sql(f"ALTER ROLE {role} LOGIN PASSWORD '{password}';")
                check(altered.returncode == 0, f"disposable login enabled for {role}", altered.stderr)

            now = int(time.time())
            seed = sql(f"""
              INSERT INTO auth.users(id,email,email_confirmed_at,is_anonymous)
              VALUES('{OWNER_UID}','{OWNER_EMAIL}',clock_timestamp(),false);
              INSERT INTO auth.sessions(id,user_id,created_at,not_after)
              VALUES('{SESSION_ID}','{OWNER_UID}',clock_timestamp()-interval '1 minute',
                clock_timestamp()+interval '1 hour');
              INSERT INTO auth.identities(user_id,provider,provider_id)
              VALUES('{OWNER_UID}','google','synthetic-google-provider-subject');
              INSERT INTO ai_platform.internal_users
                (id,email,role,account_type,status,must_change_password,password_hash)
              VALUES({OWNER_INTERNAL_ID},'{OWNER_EMAIL}','owner','internal','active',false,'SYNTHETIC_HASH');
            """)
            check(seed.returncode == 0, "synthetic linked Google Owner and current session seeded", seed.stderr)

            owner_binding = require(f"""
              SELECT s.id::text||'|'||s.user_id::text||'|'||iu.id::text||'|'||
                lower(btrim(u.email))||'|'||
                (u.email_confirmed_at IS NOT NULL)::text||'|'||
                (u.deleted_at IS NULL)::text||'|'||
                (u.is_anonymous IS FALSE)::text||'|'||
                (iu.role='owner' AND iu.account_type='internal' AND iu.status='active'
                  AND iu.must_change_password IS FALSE)::text||'|'||
                (s.not_after IS NULL OR s.not_after>clock_timestamp())::text||'|'||
                count(DISTINCT i.provider_id)::text
              FROM auth.sessions s
              JOIN auth.users u ON u.id=s.user_id
              JOIN ai_platform.internal_users iu
                ON lower(btrim(iu.email))=lower(btrim(u.email))
              LEFT JOIN auth.identities i ON i.user_id=u.id AND i.provider='google'
              WHERE s.id='{SESSION_ID}' AND s.user_id='{OWNER_UID}'
              GROUP BY s.id,s.user_id,s.not_after,u.email,u.email_confirmed_at,
                u.deleted_at,u.is_anonymous,iu.id,iu.email,iu.role,
                iu.account_type,iu.status,iu.must_change_password;
            """, user="issue1968_signer_evidence_reader")
            check(owner_binding == f"{SESSION_ID}|{OWNER_UID}|{OWNER_INTERNAL_ID}|{OWNER_EMAIL}|true|true|true|true|true|1",
                  "actual PG17 read-only role resolves exact active Supabase Owner session and linked Google identity")

            denied = sql("SELECT password_hash FROM ai_platform.internal_users;",
                         user="issue1968_signer_evidence_reader")
            check(denied.returncode != 0, "evidence reader cannot read internal password hashes")

            role_privs = require("""
              SELECT
                has_any_column_privilege('issue1968_owner_otp_issuer',
                  'ai_platform.issue1968_owner_otp_reservations','INSERT')::text||'|'||
                has_any_column_privilege('issue1968_owner_otp_issuer',
                  'ai_platform.issue1968_owner_otp_reservations','UPDATE')::text||'|'||
                has_any_column_privilege('issue1968_signer_evidence_reader',
                  'ai_platform.issue1968_owner_otp_reservations','INSERT')::text||'|'||
                has_any_column_privilege('issue1968_owner_decision_writer',
                  'ai_platform.issue1968_signed_owner_decisions','INSERT')::text||'|'||
                has_any_column_privilege('issue1968_owner_decision_writer',
                  'ai_platform.issue1968_signed_owner_decisions','SELECT')::text||'|'||
                has_any_column_privilege('issue1968_owner_decision_reader',
                  'ai_platform.issue1968_signed_owner_decisions','SELECT')::text;
            """)
            check(role_privs == "true|true|false|true|false|true",
                  "OTP issuer, evidence reader, and append-only decision writer/reader privileges are separated")

            check(sql("DELETE FROM ai_platform.issue1968_owner_otp_reservations;",
                      user="issue1968_owner_otp_issuer").returncode != 0,
                  "OTP issuer cannot delete reservation evidence")
            check(sql("TRUNCATE ai_platform.issue1968_signed_owner_decisions;",
                      user="issue1968_owner_decision_writer").returncode != 0,
                  "decision writer cannot truncate signed evidence")
            check(sql("SELECT * FROM ai_platform.issue1968_signed_owner_decisions;",
                      user="issue1968_owner_decision_writer").returncode != 0,
                  "decision writer cannot read back its own evidence")

            print(f"LOCAL_CSTDEV_SCHEMA_PG17_RESULTS={passed}/{passed}_PASS", flush=True)
            print("ENVIRONMENT=DISPOSABLE_LOOPBACK_DATABASE_ONLY", flush=True)
            print("CST_DEV_OR_PROD_CONNECTIONS=0", flush=True)
            print("REAL_OWNER_OTP_OR_EMAIL=0", flush=True)
        finally:
            if started:
                stop = run([pgctl, "-D", data, "-m", "fast", "-w", "stop"], timeout=30)
                print("LOCAL_PG17_SCHEMA_STOPPED=" + str(stop.returncode == 0), flush=True)


# Fail closed if the reviewer receipt baseline differs between the SQL
# constraints/RLS policy and the independent evidence reader.
def verify_issue1968_review_baseline_consistency():
    import re
    from pathlib import Path
    root = Path(__file__).resolve().parent
    reader = (root / "issue1968-evidence-reader.py").read_text(encoding="utf-8")
    schema = (root / "issue1968-cstdev-schema-candidate-v2.sql").read_text(encoding="utf-8")
    match = re.search(r'^BASELINE\\s*=\\s*["\\']([0-9a-f]{40})["\\']', reader, re.M)
    if not match:
        raise SystemExit("ISSUE1968_REVIEW_BASELINE_READER_CONSTANT_MISSING")
    expected = match.group(1)
    schema_values = re.findall(r"reviewed_baseline_sha\\s*=\\s*'([0-9a-f]{40})'", schema, re.I)
    if not schema_values or any(value != expected for value in schema_values):
        raise SystemExit("ISSUE1968_REVIEW_BASELINE_SCHEMA_MISMATCH")
    print("ISSUE1968_REVIEW_BASELINE_CONSISTENCY_PASS")


verify_issue1968_review_baseline_consistency()

if __name__ == "__main__":
    main()
