#!/usr/bin/env python3
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "issue1968_openclaw_audit_reader",
    HERE / "issue1968-openclaw-audit-reader.py",
)
READER = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(READER)

NOW = 1_797_000_000_000
RUN_ID = "resp_12345678-1234-4234-8234-123456789abc"
EXECUTION_ID = "11111111-1111-4111-8111-111111111111"
CONTEXT_ID = "22222222-2222-4222-8222-222222222222"
SESSION_ID = "33333333-3333-4333-8333-333333333333"
AGENT = "cst-engineering-reviewer"
BUNDLE_PATH = (
    "/home/node/.openclaw/workspace/cst-engineering-reviewer/"
    "review/PR360.diff"
)
BUNDLE_SHA = "d" * 64
BUNDLE_LINES = 1000
PATH_SHA = hashlib.sha256(BUNDLE_PATH.encode("utf-8")).hexdigest()
SOURCE_UID = 1000
SOURCE_GID = 1000


def make_identity_database(path: Path):
    context = {
        "schemaVersion": 1,
        "contextId": CONTEXT_ID,
        "executionId": EXECUTION_ID,
        "runId": RUN_ID,
        "createdAt": NOW - 5_000,
        "trustDomain": {
            "kind": "gateway-cell", "domainRef": "hmac-sha256:v1:" + "a" * 32 + ":" + "b" * 64,
            "state": "present",
        },
        "invoker": {"state": "absent"},
        "ingress": {"kind": "gateway-client", "boundary": "operator-cli", "state": "present"},
        "agentPrincipal": {"kind": "agent", "domainRef": "hmac-sha256:v1:" + "a" * 32 + ":" + "b" * 64,
                           "principalRef": AGENT},
        "agentDefinition": {"definitionRef": AGENT, "state": "present"},
        "runtimeInstance": {"runtimeRef": "hmac-sha256:v1:" + "c" * 32 + ":" + "d" * 64,
                            "kind": "embedded", "state": "present"},
        "applicableGrants": [],
        "assurance": [],
        "coverageState": "unattributed",
        "missingEvidence": ["invoker.principal"],
    }
    raw = json.dumps(context, ensure_ascii=False, separators=(",", ":"))
    with sqlite3.connect(path) as conn:
        conn.execute("""
            CREATE TABLE execution_identity_contexts (
                context_id TEXT NOT NULL, execution_id TEXT NOT NULL,
                run_id TEXT NOT NULL, created_at INTEGER NOT NULL,
                coverage_state TEXT NOT NULL, context_json TEXT NOT NULL,
                context_bytes INTEGER NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE audit_events (
                event_id TEXT NOT NULL, kind TEXT NOT NULL,
                action TEXT NOT NULL, status TEXT NOT NULL,
                agent_id TEXT NOT NULL, run_id TEXT NOT NULL,
                occurred_at INTEGER NOT NULL
            )
        """)
        conn.execute(
            "INSERT INTO execution_identity_contexts VALUES (?,?,?,?,?,?,?)",
            (CONTEXT_ID, EXECUTION_ID, RUN_ID, NOW-5_000, "unattributed", raw, len(raw.encode())),
        )
        conn.executemany(
            "INSERT INTO audit_events VALUES (?,?,?,?,?,?,?)",
            [
                ("start", "agent_run", "agent.run.started", "started", AGENT, RUN_ID, NOW-4_000),
                ("finish", "agent_run", "agent.run.finished", "succeeded", AGENT, RUN_ID, NOW-1_000),
            ],
        )
    os.chmod(path, 0o600)


def coverage_row(*, offset, call_seq, result_seq, call_at, result_at,
                 output_lines=None, total_lines=None, truncated_by=None,
                 line_limit=400, success=1, details_kind=None,
                 output_bytes=None, session_id=SESSION_ID, path_sha=PATH_SHA,
                 run_id=RUN_ID):
    if details_kind is None:
        details_kind = "truncated" if truncated_by else "text"
    return (
        run_id, session_id, call_seq, result_seq,
        hashlib.sha256(f"tool-call-{call_seq}".encode()).hexdigest(),
        path_sha, offset, line_limit, success, details_kind,
        output_lines, total_lines, 0, 0, truncated_by,
        output_bytes, call_at, result_at,
    )


def default_rows():
    return [
        coverage_row(
            offset=1, call_seq=1, result_seq=2,
            call_at=NOW-3_500, result_at=NOW-3_400,
            output_lines=400, total_lines=BUNDLE_LINES,
            truncated_by="lines", output_bytes=12_000,
        ),
        coverage_row(
            offset=401, call_seq=3, result_seq=4,
            call_at=NOW-3_000, result_at=NOW-2_900,
            output_lines=400, total_lines=BUNDLE_LINES,
            truncated_by="lines", output_bytes=12_000,
        ),
        coverage_row(
            offset=801, call_seq=5, result_seq=6,
            call_at=NOW-2_500, result_at=NOW-2_400,
            line_limit=400,
        ),
    ]


def make_coverage_database(path: Path, *, rows=None, generated_at=NOW,
                           source_uid=SOURCE_UID, source_gid=SOURCE_GID):
    if path.exists() or path.is_symlink():
        path.unlink()
    rows = default_rows() if rows is None else rows
    with sqlite3.connect(path) as conn:
        conn.execute("PRAGMA application_id=0x43313937")
        conn.execute("PRAGMA user_version=1")
        conn.executescript("""
            CREATE TABLE snapshot_metadata (
                singleton INTEGER PRIMARY KEY CHECK (singleton=1),
                schema_version INTEGER NOT NULL CHECK (schema_version=1),
                generated_at_ms INTEGER NOT NULL,
                source_db_uid INTEGER NOT NULL,
                source_db_gid INTEGER NOT NULL,
                source_db_size_bytes INTEGER NOT NULL,
                source_db_mtime_ns INTEGER NOT NULL,
                tool_read_event_count INTEGER NOT NULL,
                bundle_path_sha256 TEXT NOT NULL,
                bundle_sha256 TEXT NOT NULL,
                bundle_line_count INTEGER NOT NULL,
                bundle_changed_at_ms INTEGER NOT NULL
            );
            CREATE TABLE tool_read_events (
                run_id TEXT NOT NULL, session_id TEXT NOT NULL,
                call_seq INTEGER NOT NULL, result_seq INTEGER NOT NULL,
                tool_call_id_sha256 TEXT NOT NULL, path_sha256 TEXT NOT NULL,
                offset INTEGER NOT NULL, line_limit INTEGER,
                result_success INTEGER NOT NULL, details_kind TEXT NOT NULL,
                output_lines INTEGER, total_lines INTEGER,
                last_line_partial INTEGER NOT NULL,
                first_line_exceeds_limit INTEGER NOT NULL,
                truncated_by TEXT, output_bytes INTEGER,
                call_at_ms INTEGER NOT NULL, result_at_ms INTEGER NOT NULL
            );
        """)
        conn.execute(
            "INSERT INTO snapshot_metadata VALUES (1,1,?,?,?,?,?,?,?,?,?,?)",
            (
                generated_at, source_uid, source_gid, 4096, NOW * 1_000_000,
                len(rows), PATH_SHA, BUNDLE_SHA, BUNDLE_LINES, NOW-5_000,
            ),
        )
        conn.executemany(
            "INSERT INTO tool_read_events VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            rows,
        )
    os.chmod(path, 0o440)


class OpenClawReviewCoverageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.identity_db = self.root / "openclaw-identity.sqlite"
        self.coverage_db = self.root / "openclaw-coverage.sqlite"
        make_identity_database(self.identity_db)
        make_coverage_database(self.coverage_db)

    def tearDown(self):
        self.temp.cleanup()

    def read_coverage(self, **overrides):
        args = {
            "coverage_database_path": str(self.coverage_db),
            "expected_coverage_db_uid": os.geteuid(),
            "expected_coverage_db_gid": os.getegid(),
            "expected_source_uid": SOURCE_UID,
            "expected_source_gid": SOURCE_GID,
            "run_id": RUN_ID,
            "bundle_path": BUNDLE_PATH,
            "bundle_sha256": BUNDLE_SHA,
            "bundle_line_count": BUNDLE_LINES,
            "started_at_ms": NOW-4_000,
            "finished_at_ms": NOW-1_000,
            "now_ms": NOW,
        }
        args.update(overrides)
        return READER.read_review_bundle_coverage(**args)

    def discover(self, request=None, **overrides):
        args = {
            "database_path": str(self.identity_db),
            "expected_db_uid": os.geteuid(),
            "expected_db_gid": os.getegid(),
            "coverage_database_path": str(self.coverage_db),
            "expected_coverage_db_uid": os.geteuid(),
            "expected_coverage_db_gid": os.getegid(),
            "expected_coverage_source_uid": SOURCE_UID,
            "expected_coverage_source_gid": SOURCE_GID,
            "now_ms": NOW,
        }
        args.update(overrides)
        value = {
            "kind": READER.COVERAGE_DISCOVERY_REQUEST_KIND,
            "runId": RUN_ID,
            "reviewerAgentId": AGENT,
            "bundlePath": BUNDLE_PATH,
            "bundleSha256": BUNDLE_SHA,
            "bundleLineCount": BUNDLE_LINES,
        }
        if request is not None:
            value.update(request)
        return READER.discover_completed_review_execution_with_coverage(value, **args)

    def test_accepts_exact_complete_read_coverage_and_binds_bundle_hash(self):
        result = self.read_coverage()
        self.assertEqual(result["readCoverageState"], "complete")
        self.assertEqual(result["bundlePathSha256"], PATH_SHA)
        self.assertEqual(result["bundleSha256"], BUNDLE_SHA)
        self.assertEqual(result["bundleLineCount"], BUNDLE_LINES)
        self.assertEqual(result["readEventCount"], 3)
        self.assertEqual(result["readCoveredLineCount"], BUNDLE_LINES)
        self.assertEqual(result["readRanges"], [{"startLine": 1, "endLine": BUNDLE_LINES}])
        self.assertEqual(len(result["readCoverageSha256"]), 64)

    def test_accepts_failed_read_attempt_when_a_later_success_covers_same_range(self):
        rows = default_rows()
        failed = coverage_row(
            offset=1, call_seq=7, result_seq=8,
            call_at=NOW-2_000, result_at=NOW-1_900,
            success=0, details_kind="failed", line_limit=400,
        )
        make_coverage_database(self.coverage_db, rows=rows + [failed])
        result = self.read_coverage()
        self.assertEqual(result["readCoverageState"], "complete")
        self.assertEqual(result["readEventCount"], 3)

    def test_rejects_gap_in_successful_read_ranges(self):
        make_coverage_database(self.coverage_db, rows=[default_rows()[0], default_rows()[2]])
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_COVERAGE_INCOMPLETE"):
            self.read_coverage()

    def test_rejects_bytes_truncated_read(self):
        row = list(default_rows()[0])
        row[14] = "bytes"
        make_coverage_database(self.coverage_db, rows=[tuple(row), *default_rows()[1:]])
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_TRUNCATION_INVALID"):
            self.read_coverage()

    def test_rejects_mismatched_total_line_count(self):
        row = list(default_rows()[0])
        row[11] = BUNDLE_LINES - 1
        make_coverage_database(self.coverage_db, rows=[tuple(row), *default_rows()[1:]])
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_TRUNCATION_INVALID"):
            self.read_coverage()

    def test_rejects_text_result_that_cannot_reach_eof_within_read_limit(self):
        row = list(default_rows()[2])
        row[7] = 100
        make_coverage_database(self.coverage_db, rows=[*default_rows()[:2], tuple(row)])
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_TEXT_NOT_EOF"):
            self.read_coverage()

    def test_rejects_failed_or_missing_successful_bundle_read_events(self):
        rows = default_rows()
        rows[0] = tuple(list(rows[0])[:8] + [0] + list(rows[0])[9:])
        make_coverage_database(self.coverage_db, rows=rows)
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_COVERAGE_INCOMPLETE"):
            self.read_coverage()

    def test_rejects_wrong_bundle_path_digest(self):
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_COVERAGE_METADATA_INVALID"):
            self.read_coverage(bundle_path=BUNDLE_PATH + ".other")

    def test_rejects_bundle_path_outside_reviewer_workspace(self):
        with self.assertRaisesRegex(READER.AuditReaderError, "AUDIT_DISCOVERY_BUNDLE_PATH_INVALID"):
            self.read_coverage(bundle_path="/etc/passwd")

    def test_rejects_stale_coverage_snapshot(self):
        make_coverage_database(
            self.coverage_db,
            generated_at=NOW - READER.COVERAGE_SNAPSHOT_MAX_AGE_MS - 1,
        )
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_COVERAGE_SNAPSHOT_STALE"):
            self.read_coverage()

    def test_rejects_wrong_source_owner_pin_in_snapshot_metadata(self):
        make_coverage_database(self.coverage_db, source_uid=SOURCE_UID + 1)
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_COVERAGE_METADATA_INVALID"):
            self.read_coverage()

    def test_rejects_group_or_owner_writable_coverage_snapshot(self):
        os.chmod(self.coverage_db, 0o640)
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_COVERAGE_DATABASE_CUSTODY_INVALID"):
            self.read_coverage()

    def test_rejects_bundle_changed_after_review_started(self):
        os.chmod(self.coverage_db, 0o600)
        with sqlite3.connect(self.coverage_db) as conn:
            conn.execute("UPDATE snapshot_metadata SET bundle_changed_at_ms=?", (NOW-3_000,))
        os.chmod(self.coverage_db, 0o440)
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_REVIEW_BUNDLE_CUSTODY_TIME_INVALID"):
            self.read_coverage()

    def test_rejects_wrong_coverage_database_owner_pin(self):
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_COVERAGE_DATABASE_CUSTODY_INVALID"):
            self.read_coverage(expected_coverage_db_uid=os.geteuid() + 1)

    def test_rejects_coverage_database_symlink(self):
        target = self.root / "coverage-target.sqlite"
        self.coverage_db.rename(target)
        self.coverage_db.symlink_to(target)
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_COVERAGE_DATABASE_CUSTODY_INVALID"):
            self.read_coverage()

    def test_discovery_binds_identity_run_and_full_coverage_response(self):
        result = self.discover()
        self.assertEqual(result["kind"], READER.COVERAGE_DISCOVERY_RESPONSE_KIND)
        self.assertEqual(result["runId"], RUN_ID)
        self.assertEqual(result["agentPrincipalVerified"], True)
        self.assertEqual(result["terminalStatus"], "succeeded")
        self.assertEqual(result["readCoverageState"], "complete")
        self.assertEqual(result["bundleSha256"], BUNDLE_SHA)
        self.assertEqual(result["readCoveredLineCount"], BUNDLE_LINES)

    def test_discovery_rejects_incorrect_bundle_sha_or_line_count(self):
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_COVERAGE_METADATA_INVALID"):
            self.discover({"bundleSha256": "0" * 64})
        with self.assertRaisesRegex(READER.AuditReaderError, "OPENCLAW_AUDIT_COVERAGE_METADATA_INVALID"):
            self.discover({"bundleLineCount": BUNDLE_LINES + 1})


if __name__ == "__main__":
    unittest.main(verbosity=2)
