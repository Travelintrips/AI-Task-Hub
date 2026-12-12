#!/usr/bin/env python3
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import os
import socket
import stat
import sqlite3
import tempfile
import threading
import unittest
from unittest import mock
from pathlib import Path

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "issue1968_openclaw_audit_reader", HERE / "issue1968-openclaw-audit-reader.py"
)
READER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(READER)
EVIDENCE_SPEC = importlib.util.spec_from_file_location(
    "issue1968_evidence_reader", HERE / "issue1968-evidence-reader.py"
)
EVIDENCE = importlib.util.module_from_spec(EVIDENCE_SPEC)
EVIDENCE_SPEC.loader.exec_module(EVIDENCE)

NOW = 1_797_000_000_000
RUN_ID = "resp_12345678-1234-4234-8234-123456789abc"
EXECUTION_ID = "11111111-1111-4111-8111-111111111111"
CONTEXT_ID = "22222222-2222-4222-8222-222222222222"
AGENT = "cst-engineering-reviewer"
HMAC_DOMAIN = "hmac-sha256:v1:" + "a" * 32 + ":" + "b" * 64
HMAC_RUNTIME = "hmac-sha256:v1:" + "c" * 32 + ":" + "d" * 64


def make_context(**overrides):
    context = {
        "schemaVersion": 1,
        "contextId": CONTEXT_ID,
        "executionId": EXECUTION_ID,
        "runId": RUN_ID,
        "createdAt": NOW - 5_000,
        "trustDomain": {"kind": "gateway-cell", "domainRef": HMAC_DOMAIN, "state": "present"},
        "invoker": {"state": "absent"},
        "ingress": {"kind": "gateway-client", "boundary": "operator-cli", "state": "present"},
        "agentPrincipal": {"kind": "agent", "domainRef": HMAC_DOMAIN, "principalRef": AGENT},
        "agentDefinition": {"definitionRef": AGENT, "state": "present"},
        "runtimeInstance": {"runtimeRef": HMAC_RUNTIME, "kind": "embedded", "state": "present"},
        "applicableGrants": [],
        "assurance": [],
        "coverageState": "unattributed",
        "missingEvidence": ["invoker.principal"],
    }
    context.update(overrides)
    return context


def make_database(path: Path, *, context=None, duplicate=False, raw_json=None, row_overrides=None):
    if path.exists() or path.is_symlink():
        path.unlink()
    context = make_context() if context is None else context
    raw = raw_json if raw_json is not None else json.dumps(
        context, ensure_ascii=False, separators=(",", ":")
    )
    row = {
        "context_id": context["contextId"],
        "execution_id": context["executionId"],
        "run_id": context["runId"],
        "created_at": context["createdAt"],
        "coverage_state": context["coverageState"],
        "context_json": raw,
        "context_bytes": len(raw.encode("utf-8")),
    }
    if row_overrides:
        row.update(row_overrides)
    with sqlite3.connect(path) as conn:
        conn.execute("""
            CREATE TABLE audit_events (
                event_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                action TEXT NOT NULL,
                status TEXT NOT NULL,
                agent_id TEXT NOT NULL,
                run_id TEXT NOT NULL,
                occurred_at INTEGER NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE execution_identity_contexts (
                context_id TEXT NOT NULL,
                execution_id TEXT NOT NULL,
                run_id TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                coverage_state TEXT NOT NULL,
                context_json TEXT NOT NULL,
                context_bytes INTEGER NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE snapshot_metadata (
                singleton INTEGER PRIMARY KEY CHECK (singleton=1),
                schema_version INTEGER NOT NULL CHECK (schema_version=1),
                generated_at_ms INTEGER NOT NULL,
                source_db_uid INTEGER NOT NULL,
                source_db_gid INTEGER NOT NULL,
                source_db_size_bytes INTEGER NOT NULL,
                source_db_mtime_ns INTEGER NOT NULL
            )
        """)
        conn.execute("PRAGMA application_id=1127299382")
        conn.execute("PRAGMA user_version=1")
        conn.execute(
            "INSERT INTO snapshot_metadata VALUES (1, 1, ?, 1000, 1000, 1, 1)",
            (NOW,),
        )
        conn.execute(
            "INSERT INTO execution_identity_contexts VALUES (?, ?, ?, ?, ?, ?, ?)",
            tuple(row[k] for k in (
                "context_id", "execution_id", "run_id", "created_at",
                "coverage_state", "context_json", "context_bytes"
            )),
        )
        if duplicate:
            conn.execute(
                "INSERT INTO execution_identity_contexts VALUES (?, ?, ?, ?, ?, ?, ?)",
                tuple(row[k] for k in (
                    "context_id", "execution_id", "run_id", "created_at",
                    "coverage_state", "context_json", "context_bytes"
                )),
            )
    os.chmod(path, 0o600)
    return row


def add_successful_run_events(path: Path, *, run_id=RUN_ID, agent=AGENT,
                              started_at=NOW - 4_000, finished_at=NOW - 1_000):
    with sqlite3.connect(path) as conn:
        conn.executemany(
            "INSERT INTO audit_events VALUES (?, ?, ?, ?, ?, ?, ?)",
            [
                ("event-start", "agent_run", "agent.run.started", "started", agent, run_id, started_at),
                ("event-finish", "agent_run", "agent.run.finished", "succeeded", agent, run_id, finished_at),
            ],
        )


def discovery_request(**overrides):
    value = {
        "kind": READER.DISCOVERY_REQUEST_KIND,
        "runId": RUN_ID,
        "reviewerAgentId": AGENT,
    }
    value.update(overrides)
    return value


def request(**overrides):
    value = {
        "kind": READER.REQUEST_KIND,
        "runId": RUN_ID,
        "executionId": EXECUTION_ID,
        "contextId": CONTEXT_ID,
        "reviewerAgentId": AGENT,
    }
    value.update(overrides)
    return value


class OpenClawAuditReaderTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db = Path(self.temp.name) / "openclaw.sqlite"
        make_database(self.db)

    def tearDown(self):
        self.temp.cleanup()

    def read(self, req=None, **kwargs):
        kwargs.setdefault("expected_db_uid", os.geteuid())
        kwargs.setdefault("expected_db_gid", os.getegid())
        kwargs.setdefault("now_ms", NOW)
        return READER.read_context_from_database(
            request() if req is None else req,
            database_path=str(self.db), **kwargs
        )

    def denied(self, code, req=None, **kwargs):
        with self.assertRaisesRegex(READER.AuditReaderError, code):
            self.read(req, **kwargs)

    def test_valid_gateway_execution_returns_minimal_identity_projection(self):
        result = self.read()
        self.assertEqual(result["kind"], READER.RESPONSE_KIND)
        self.assertEqual(result["agentId"], AGENT)
        self.assertTrue(result["agentPrincipalVerified"])
        self.assertTrue(result["agentDefinitionVerified"])
        self.assertEqual(result["runtimeInstanceKind"], "embedded")
        self.assertEqual(result["gatewayTrustDomainKind"], "gateway-cell")
        self.assertEqual(result["ingressKind"], "gateway-client")
        self.assertEqual(result["coverageState"], "unattributed")
        self.assertEqual(set(result), READER.RESPONSE_KEYS)
        self.assertNotIn("domainRef", result)
        self.assertNotIn("runtimeRef", result)
        self.assertNotIn("message", result)
        self.assertEqual(len(result["contextSha256"]), 64)

    def test_snapshot_metadata_is_required_and_schema_is_exact(self):
        with sqlite3.connect(self.db) as conn:
            conn.execute("DROP TABLE snapshot_metadata")
        self.denied("OPENCLAW_AUDIT_SNAPSHOT_SCHEMA_INVALID")

    def test_snapshot_metadata_must_be_recent(self):
        with sqlite3.connect(self.db) as conn:
            conn.execute(
                "UPDATE snapshot_metadata SET generated_at_ms=?",
                (NOW - READER.SNAPSHOT_MAX_AGE_MS - 1,),
            )
        self.denied("OPENCLAW_AUDIT_SNAPSHOT_STALE")

    def test_snapshot_rejects_unexpected_tables(self):
        with sqlite3.connect(self.db) as conn:
            conn.execute("CREATE TABLE transcript_leak(message TEXT)")
        self.denied("OPENCLAW_AUDIT_SNAPSHOT_SCHEMA_INVALID")

    def test_snapshot_source_custody_metadata_must_be_valid(self):
        with sqlite3.connect(self.db) as conn:
            conn.execute("UPDATE snapshot_metadata SET source_db_uid=-1")
        self.denied("OPENCLAW_AUDIT_SNAPSHOT_SOURCE_CUSTODY_INVALID")

    def test_discovery_requires_one_exact_context_and_successful_gateway_terminal_events(self):
        add_successful_run_events(self.db)
        result = READER.discover_completed_review_execution(
            discovery_request(), database_path=str(self.db),
            expected_db_uid=os.geteuid(), expected_db_gid=os.getegid(), now_ms=NOW
        )
        self.assertEqual(result["kind"], READER.DISCOVERY_RESPONSE_KIND)
        self.assertEqual(result["runId"], RUN_ID)
        self.assertEqual(result["executionId"], EXECUTION_ID)
        self.assertEqual(result["contextId"], CONTEXT_ID)
        self.assertEqual(result["terminalAction"], "agent.run.finished")
        self.assertEqual(result["terminalStatus"], "succeeded")
        self.assertEqual(len(result["terminalEventSha256"]), 64)
        self.assertNotIn("context_json", result)
        self.assertNotIn("message", result)

    def test_discovery_rejects_missing_terminal_activity(self):
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_RUN_TERMINAL_EVENTS_NOT_UNIQUE"):
            READER.discover_completed_review_execution(
                discovery_request(), database_path=str(self.db),
                expected_db_uid=os.geteuid(), expected_db_gid=os.getegid(), now_ms=NOW
            )

    def test_discovery_rejects_failed_terminal_run(self):
        add_successful_run_events(self.db)
        with sqlite3.connect(self.db) as conn:
            conn.execute("UPDATE audit_events SET status='failed' WHERE action='agent.run.finished'")
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_REVIEW_EXECUTION_NOT_SUCCESSFUL"):
            READER.discover_completed_review_execution(
                discovery_request(), database_path=str(self.db),
                expected_db_uid=os.geteuid(), expected_db_gid=os.getegid(), now_ms=NOW
            )

    def test_discovery_rejects_ambiguous_run_id_with_multiple_contexts(self):
        make_database(self.db, duplicate=True)
        add_successful_run_events(self.db)
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_RUN_CONTEXT_NOT_UNIQUE"):
            READER.discover_completed_review_execution(
                discovery_request(), database_path=str(self.db),
                expected_db_uid=os.geteuid(), expected_db_gid=os.getegid(), now_ms=NOW
            )

    def test_discovery_rejects_duplicate_terminal_events(self):
        add_successful_run_events(self.db)
        with sqlite3.connect(self.db) as conn:
            conn.execute(
                "INSERT INTO audit_events VALUES (?, ?, ?, ?, ?, ?, ?)",
                ("event-finish-duplicate", "agent_run", "agent.run.finished",
                 "succeeded", AGENT, RUN_ID, NOW - 500)
            )
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_RUN_TERMINAL_EVENTS_NOT_UNIQUE"):
            READER.discover_completed_review_execution(
                discovery_request(), database_path=str(self.db),
                expected_db_uid=os.geteuid(), expected_db_gid=os.getegid(), now_ms=NOW
            )

    def test_discovery_rejects_wrong_reviewer_agent(self):
        add_successful_run_events(self.db, agent="main")
        with self.assertRaisesRegex(READER.AuditReaderError, "AUDIT_DISCOVERY_AGENT_NOT_ALLOWED"):
            READER.discover_completed_review_execution(
                discovery_request(reviewerAgentId="main"), database_path=str(self.db),
                expected_db_uid=os.geteuid(), expected_db_gid=os.getegid(), now_ms=NOW
            )

    def test_wrong_agent_principal_is_denied(self):
        context = make_context(agentPrincipal={
            "kind": "agent", "domainRef": HMAC_DOMAIN, "principalRef": "main"
        })
        make_database(self.db, context=context)
        self.denied("AUDIT_CONTEXT_AGENT_PRINCIPAL_MISMATCH")

    def test_wrong_agent_definition_is_denied(self):
        context = make_context(agentDefinition={"definitionRef": "main", "state": "present"})
        make_database(self.db, context=context)
        self.denied("AUDIT_CONTEXT_AGENT_DEFINITION_MISMATCH")

    def test_gateway_runtime_label_is_not_an_embedded_openclaw_run(self):
        context = make_context(runtimeInstance={
            "runtimeRef": HMAC_RUNTIME, "kind": "gateway", "state": "present"
        })
        make_database(self.db, context=context)
        self.denied("AUDIT_CONTEXT_RUNTIME_MISMATCH")

    def test_non_gateway_trust_domain_is_denied(self):
        context = make_context(trustDomain={
            "kind": "local-runtime", "domainRef": HMAC_DOMAIN, "state": "present"
        })
        make_database(self.db, context=context)
        self.denied("AUDIT_CONTEXT_TRUST_DOMAIN_INVALID")

    def test_local_cli_ingress_is_not_accepted_as_gateway_ingress(self):
        context = make_context(ingress={
            "kind": "local-cli", "boundary": "local-cli", "state": "present"
        })
        make_database(self.db, context=context)
        self.denied("AUDIT_CONTEXT_INGRESS_MISMATCH")

    def test_unknown_or_unsupported_identity_coverage_is_denied(self):
        for coverage in ("unknown", "unsupported"):
            with self.subTest(coverage=coverage):
                context = make_context(coverageState=coverage)
                make_database(self.db, context=context)
                self.denied("AUDIT_CONTEXT_COVERAGE_UNSUPPORTED")
                make_database(self.db)

    def test_wrong_run_execution_or_context_id_is_denied(self):
        for field, value in (
            ("runId", "resp_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
            ("executionId", "33333333-3333-4333-8333-333333333333"),
            ("contextId", "44444444-4444-4444-8444-444444444444"),
        ):
            with self.subTest(field=field):
                self.denied("OPENCLAW_AUDIT_IDENTITY_CONTEXT_NOT_UNIQUE",
                            request(**{field: value}))

    def test_request_cannot_select_another_agent(self):
        self.denied("AUDIT_REQUEST_AGENT_NOT_ALLOWED", request(reviewerAgentId="main"))

    def test_invalid_run_id_is_denied(self):
        self.denied("AUDIT_REQUEST_RUN_ID_INVALID", request(runId="../main"))

    def test_duplicate_exact_context_rows_are_denied(self):
        make_database(self.db, duplicate=True)
        self.denied("OPENCLAW_AUDIT_IDENTITY_CONTEXT_NOT_UNIQUE")

    def test_context_older_than_native_retention_is_denied(self):
        context = make_context(createdAt=NOW - READER.RETENTION_MS - 1)
        make_database(self.db, context=context)
        self.denied("AUDIT_CONTEXT_STALE_OR_FUTURE")

    def test_future_context_is_denied(self):
        context = make_context(createdAt=NOW + 30_001)
        make_database(self.db, context=context)
        self.denied("AUDIT_CONTEXT_STALE_OR_FUTURE")

    def test_indexed_columns_must_match_context_json(self):
        context = make_context(runId="resp_wrong")
        make_database(self.db, context=context, row_overrides={"run_id": RUN_ID})
        self.denied("AUDIT_CONTEXT_INDEX_MISMATCH")

    def test_context_byte_length_must_match(self):
        make_database(self.db, row_overrides={"context_bytes": 1})
        self.denied("AUDIT_CONTEXT_SIZE_INVALID")

    def test_noncanonical_context_json_is_denied(self):
        context = make_context()
        raw = json.dumps(context, ensure_ascii=False, indent=2)
        make_database(self.db, context=context, raw_json=raw)
        self.denied("AUDIT_CONTEXT_CANONICAL_INVALID")

    def test_missing_lazy_table_is_not_created_or_migrated(self):
        self.db.unlink()
        with sqlite3.connect(self.db):
            pass
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_IDENTITY_CONTEXT_TABLE_MISSING"):
            self.read()
        with sqlite3.connect(self.db) as conn:
            names = [x[0] for x in conn.execute(
                "SELECT name FROM sqlite_schema WHERE type='table'"
            )]
        self.assertEqual(names, [])

    def test_database_owner_must_match_explicit_gateway_uid_gid_pins(self):
        self.denied("OPENCLAW_AUDIT_DATABASE_CUSTODY_INVALID",
                    expected_db_uid=os.geteuid() + 1, expected_db_gid=os.getegid())
        self.denied("OPENCLAW_AUDIT_DATABASE_CUSTODY_INVALID",
                    expected_db_uid=os.geteuid(), expected_db_gid=os.getegid() + 1)

    def test_missing_database_owner_pin_is_denied(self):
        with self.assertRaisesRegex(READER.AuditReaderError,
                                    "OPENCLAW_AUDIT_DATABASE_OWNER_PIN_REQUIRED"):
            READER.read_context_from_database(
                request(), database_path=str(self.db), expected_db_uid=None,
                expected_db_gid=os.getegid(), now_ms=NOW
            )

    def test_database_symlink_is_denied(self):
        target = self.db.with_name("target.sqlite")
        self.db.rename(target)
        self.db.symlink_to(target)
        self.denied("OPENCLAW_AUDIT_DATABASE_CUSTODY_INVALID")

    def test_read_only_query_does_not_change_database(self):
        before = self.db.read_bytes()
        self.read()
        after = self.db.read_bytes()
        self.assertEqual(before, after)

    def test_wrong_request_shape_is_denied(self):
        self.denied("AUDIT_REQUEST_SHAPE_INVALID", request(extra="no"))

    def test_wrong_trust_domain_is_denied(self):
        context = make_context(trustDomain={
            "kind": "other", "domainRef": HMAC_DOMAIN, "state": "present"
        })
        make_database(self.db, context=context)
        self.denied("AUDIT_CONTEXT_TRUST_DOMAIN_INVALID")

    def test_default_off_refuses_before_opening_socket_or_database(self):
        stderr = io.StringIO()
        with mock.patch.dict(os.environ, {}, clear=True), contextlib.redirect_stderr(stderr):
            self.assertEqual(READER.main(), 78)
        self.assertIn("OPENCLAW_AUDIT_READER_DEFAULT_OFF", stderr.getvalue())

    def test_unix_socket_round_trip_uses_peer_credentials_and_canonical_frames(self):
        socket_path = Path(self.temp.name) / "audit.sock"
        server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        server.bind(str(socket_path))
        os.chmod(socket_path, 0o600)
        server.listen(1)
        errors = []

        def serve_once():
            try:
                conn, _ = server.accept()
                with conn:
                    conn.settimeout(3.0)
                    req = READER.read_frame(conn)
                    response = READER.read_context_from_database(
                        req, database_path=str(self.db), expected_db_uid=os.geteuid(),
                        expected_db_gid=os.getegid(), now_ms=NOW
                    )
                    READER.send_frame(conn, response)
            except Exception as exc:
                errors.append(exc)

        thread = threading.Thread(target=serve_once, daemon=True)
        thread.start()
        response = EVIDENCE.read_openclaw_audit_context_socket(
            request(), socket_path=str(socket_path),
            expected_uid=os.geteuid(), expected_gid=os.getegid()
        )
        thread.join(timeout=3.0)
        server.close()
        self.assertFalse(thread.is_alive())
        self.assertEqual(errors, [])
        self.assertEqual(response["agentId"], AGENT)
        self.assertEqual(response["executionId"], EXECUTION_ID)

    def test_service_owned_socket_peer_credentials_match_audit_service(self):
        with tempfile.TemporaryDirectory() as temp:
            os.chmod(temp, 0o710)
            os.chown(temp, os.geteuid(), os.getegid())
            socket_path = Path(temp) / "audit-service.sock"
            server = READER.create_listener(
                str(socket_path), expected_uid=os.geteuid(),
                expected_gid=os.getegid(), socket_gid=os.getegid()
            )
            client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            try:
                client.connect(str(socket_path))
                peer_pid, peer_uid, peer_gid = READER.peercred(client)
                self.assertGreater(peer_pid, 0)
                self.assertEqual(peer_uid, os.geteuid())
                self.assertEqual(peer_gid, os.getegid())
                self.assertEqual(os.stat(socket_path).st_uid, os.geteuid())
                self.assertEqual(os.stat(socket_path).st_gid, os.getegid())
                self.assertEqual(stat.S_IMODE(os.stat(socket_path).st_mode), 0o660)
            finally:
                client.close()
                server.close()
                READER.remove_owned_socket(
                    str(socket_path), expected_uid=os.geteuid(),
                    socket_gid=os.getegid()
                )

    def test_service_owned_socket_rejects_wrong_parent_mode(self):
        with tempfile.TemporaryDirectory() as temp:
            os.chmod(temp, 0o750)
            os.chown(temp, os.geteuid(), os.getegid())
            socket_path = Path(temp) / "audit-service.sock"
            with self.assertRaisesRegex(READER.AuditReaderError,
                                        "AUDIT_READER_SOCKET_PARENT_CUSTODY_INVALID"):
                READER.create_listener(
                    str(socket_path), expected_uid=os.geteuid(),
                    expected_gid=os.getegid(), socket_gid=os.getegid()
                )

    def test_unix_socket_rejects_wrong_server_peer_uid(self):
        socket_path = Path(self.temp.name) / "audit-peer.sock"
        server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        server.bind(str(socket_path))
        os.chmod(socket_path, 0o600)
        server.listen(1)
        thread = threading.Thread(target=lambda: server.accept()[0].close(), daemon=True)
        thread.start()
        try:
            with self.assertRaisesRegex(EVIDENCE.EvidenceError, "OPENCLAW_AUDIT_READER_PEER_MISMATCH"):
                EVIDENCE.read_openclaw_audit_context_socket(
                    request(), socket_path=str(socket_path),
                    expected_uid=os.geteuid() + 1, expected_gid=os.getegid()
                )
        finally:
            thread.join(timeout=3.0)
            server.close()

    def _handle_request_with_peercred(self, credentials):
        server, client = socket.socketpair()
        with server, client:
            READER.send_frame(client, discovery_request())
            with mock.patch.object(READER, "peercred", return_value=credentials):
                READER.handle_client(
                    server,
                    allowed_uid=os.geteuid(),
                    allowed_gid=os.getegid(),
                    database_path=str(self.db),
                    expected_db_uid=os.geteuid(),
                    expected_db_gid=os.getegid(),
                    now_ms=NOW,
                )
            return READER.read_frame(client)

    def test_peercred_returns_pid_uid_gid_in_linux_order(self):
        local, peer = socket.socketpair()
        try:
            pid, uid, gid = READER.peercred(local)
        finally:
            local.close()
            peer.close()
        self.assertEqual(pid, os.getpid())
        self.assertEqual(uid, os.geteuid())
        self.assertEqual(gid, os.getegid())

    def test_handler_accepts_peercred_pid_uid_gid_order(self):
        add_successful_run_events(self.db)
        response = self._handle_request_with_peercred(
            (os.getpid(), os.geteuid(), os.getegid())
        )
        self.assertEqual(response["kind"], READER.DISCOVERY_RESPONSE_KIND)
        self.assertEqual(response["runId"], RUN_ID)
        self.assertEqual(response["terminalStatus"], "succeeded")

    def test_handler_rejects_peercred_uid_or_gid_mismatch(self):
        for credentials in (
            (os.getpid(), os.geteuid() + 1, os.getegid()),
            (os.getpid(), os.geteuid(), os.getegid() + 1),
        ):
            with self.subTest(credentials=credentials):
                response = self._handle_request_with_peercred(credentials)
                self.assertEqual(response["kind"], READER.ERROR_KIND)
                self.assertEqual(response["code"], "AUDIT_SOCKET_CLIENT_PEER_DENIED")

    def test_handler_rejects_invalid_peer_pid(self):
        response = self._handle_request_with_peercred(
            (0, os.geteuid(), os.getegid())
        )
        self.assertEqual(response["kind"], READER.ERROR_KIND)
        self.assertEqual(response["code"], "AUDIT_SOCKET_CLIENT_PEER_INVALID")

    def test_dormant_systemd_candidates_are_read_only_and_networkless(self):
        service = (HERE / "issue1968-openclaw-audit-reader-dev.service.candidate").read_text()
        socket_unit = (HERE / "issue1968-openclaw-audit-reader-dev.socket.candidate").read_text()
        tmpfiles = (HERE / "issue1968-openclaw-audit-reader-dev.tmpfiles.conf.candidate").read_text()
        self.assertIn("OPENCLAW_AUDIT_READER_ENABLED=false", service)
        self.assertIn("RuntimeDirectory=cst1968-audit", service)
        self.assertIn("RuntimeDirectoryMode=0710", service)
        self.assertNotIn("cst1968-audit-dev.socket", service)
        self.assertIn("BindReadOnlyPaths=", service)
        self.assertIn("ProtectHome=yes", service)
        self.assertIn("PrivateNetwork=yes", service)
        self.assertIn("RestrictAddressFamilies=AF_UNIX", service)
        self.assertIn("NoNewPrivileges=yes", service)
        self.assertNotIn("LoadCredential", service)
        self.assertIn(
            "ConditionPathExists=/var/lib/cst1968-audit-snapshot/openclaw-identity.sqlite",
            service,
        )
        self.assertIn(
            "Environment=CST_DEV_ISSUE1968_OPENCLAW_AUDIT_DB_UID=0", service
        )
        self.assertIn(
            "Environment=CST_DEV_ISSUE1968_OPENCLAW_AUDIT_DB_GID=971", service
        )
        self.assertIn(
            "Environment=CST_DEV_ISSUE1968_ALLOWED_EVIDENCE_READER_UID=971", service
        )
        self.assertIn(
            "Environment=CST_DEV_ISSUE1968_ALLOWED_EVIDENCE_READER_GID=970", service
        )
        self.assertIn(
            "BindReadOnlyPaths=/var/lib/cst1968-audit-snapshot", service
        )
        self.assertNotIn("/var/lib/docker/volumes/", service)
        self.assertIn("RETIRED", socket_unit)
        self.assertIn("RETIRED", tmpfiles)
        self.assertNotIn("LISTEN_FDS", (HERE / "issue1968-openclaw-audit-reader.py").read_text())


if __name__ == "__main__":
    unittest.main(verbosity=2)