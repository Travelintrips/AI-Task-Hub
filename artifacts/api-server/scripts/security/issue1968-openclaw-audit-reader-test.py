#!/usr/bin/env python3
from __future__ import annotations

import importlib.util
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "issue1968_openclaw_audit_reader", HERE / "issue1968-openclaw-audit-reader.py"
)
READER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(READER)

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
        "runtimeInstance": {"runtimeRef": HMAC_RUNTIME, "kind": "gateway", "state": "present"},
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
        return READER.read_context_from_database(
            request() if req is None else req,
            database_path=str(self.db), now_ms=NOW, **kwargs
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
        self.assertEqual(result["runtimeKind"], "gateway")
        self.assertEqual(result["ingressKind"], "gateway-client")
        self.assertEqual(result["coverageState"], "unattributed")
        self.assertEqual(set(result), READER.RESPONSE_KEYS)
        self.assertNotIn("domainRef", result)
        self.assertNotIn("runtimeRef", result)
        self.assertNotIn("message", result)
        self.assertEqual(len(result["contextSha256"]), 64)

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

    def test_embedded_runtime_is_not_a_gateway_run(self):
        context = make_context(runtimeInstance={
            "runtimeRef": HMAC_RUNTIME, "kind": "embedded", "state": "present"
        })
        make_database(self.db, context=context)
        self.denied("AUDIT_CONTEXT_RUNTIME_MISMATCH")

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


if __name__ == "__main__":
    unittest.main(verbosity=2)
