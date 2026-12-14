#!/usr/bin/env python3
from __future__ import annotations

import contextlib
import hashlib
import io
import sys
import importlib.util
import json
import os
import sqlite3
import tempfile
import unittest
from unittest import mock
from pathlib import Path

_SPEC = importlib.util.spec_from_file_location(
    "issue1968_coverage_snapshot_generator",
    Path(__file__).with_name("issue1968-openclaw-coverage-snapshot-generator.py"),
)
GENERATOR = importlib.util.module_from_spec(_SPEC)
assert _SPEC and _SPEC.loader
_SPEC.loader.exec_module(GENERATOR)

NOW = 1_800_000_000_000
RUN = "coverage_run_001"
SESSION = "11111111-1111-4111-8111-111111111111"
SESSION_KEY = "agent:cst-engineering-reviewer:coverage-test"
BUNDLE_PATH = (
    "/home/node/.openclaw/workspace/cst-engineering-reviewer/"
    "review/PR360.diff"
)
SECRET_SENTINEL = "DO_NOT_COPY_REVIEW_TEXT_9d0d6a"


def event(kind, *, seq, call_id="call_001", path=BUNDLE_PATH,
          offset=1, limit=400, success=True, truncation=None,
          tool_name="read", session_id=SESSION, run_id=RUN,
          session_key=SESSION_KEY, details_kind=None):
    data = {"toolCallId": call_id, "name": tool_name}
    if kind == "tool.call":
        data["args"] = {"path": path}
        if offset is not None:
            data["args"]["offset"] = offset
        if limit is not None:
            data["args"]["limit"] = limit
    else:
        details = {"kind": details_kind or ("truncated" if truncation else "text"),
                   "content": SECRET_SENTINEL}
        if truncation is not None:
            details["truncation"] = truncation
        data["success"] = success
        data["result"] = {"details": details}
    value = {
        "traceSchema": "openclaw-trajectory",
        "schemaVersion": 1,
        "type": kind,
        "ts": "2026-12-13T00:00:00.000Z",
        "seq": seq + 1,
        "sessionId": session_id,
        "sessionKey": session_key,
        "runId": run_id,
        "data": data,
    }
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def make_source(path: Path, rows):
    if path.exists() or path.is_symlink():
        path.unlink()
    with sqlite3.connect(path) as conn:
        conn.execute("""
            CREATE TABLE trajectory_runtime_events (
                session_id TEXT NOT NULL,
                seq INTEGER NOT NULL,
                run_id TEXT,
                event_json TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                PRIMARY KEY (session_id, seq)
            )
        """)
        conn.executemany(
            "INSERT INTO trajectory_runtime_events "
            "(session_id,seq,run_id,event_json,created_at) VALUES (?,?,?,?,?)",
            rows,
        )
    os.chmod(path, 0o600)


def read_pair(*, offset, call_seq, result_seq, call_ms, result_ms,
              limit=400, output_lines=400, total_lines=1000,
              truncated_by="lines", success=True, call_id=None,
              path=BUNDLE_PATH):
    call_id = call_id or f"call_{call_seq}"
    call = (
        SESSION, call_seq, RUN,
        event("tool.call", seq=call_seq, call_id=call_id,
              offset=offset, limit=limit, path=path),
        call_ms,
    )
    truncation = None
    kind = "text"
    if success and truncated_by is not None:
        kind = "truncated"
        truncation = {
            "truncated": True,
            "truncatedBy": truncated_by,
            "outputLines": output_lines,
            "totalLines": total_lines,
            "outputBytes": 12_000,
            "lastLinePartial": False,
            "firstLineExceedsLimit": False,
        }
    result = (
        SESSION, result_seq, RUN,
        event("tool.result", seq=result_seq, call_id=call_id,
              success=success, truncation=truncation, details_kind=kind),
        result_ms,
    )
    return [call, result]


class CoverageSnapshotGeneratorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.source = self.root / "reviewer-agent.sqlite"
        self.bundle_file = self.root / "PR360.diff"
        self.bundle_file.write_bytes(b"".join(f"line-{n}\n".encode() for n in range(1, 501)))
        os.chmod(self.bundle_file, 0o444)
        self.output = self.root / "output"
        self.staging = self.root / "staging"
        self.output.mkdir(mode=0o750)
        self.staging.mkdir(mode=0o700)
        os.chmod(self.output, 0o750)
        os.chmod(self.staging, 0o700)

    def tearDown(self):
        self.temp.cleanup()

    def make_valid_rows(self):
        return (
            read_pair(offset=1, call_seq=1, result_seq=2,
                      call_ms=NOW-500, result_ms=NOW-400,
                      limit=400, output_lines=400, total_lines=500)
            + read_pair(offset=401, call_seq=3, result_seq=4,
                        call_ms=NOW-300, result_ms=NOW-200,
                        limit=400, output_lines=100, total_lines=500,
                        truncated_by=None)
        )

    def generate(self, *, rows=None, **overrides):
        make_source(self.source, self.make_valid_rows() if rows is None else rows)
        args = {
            "expected_source_uid": os.geteuid(),
            "expected_source_gid": os.getegid(),
            "output_uid": os.geteuid(),
            "output_gid": os.getegid(),
            "bundle_file_path": str(self.bundle_file),
            "bundle_original_path": BUNDLE_PATH,
            "expected_bundle_uid": os.geteuid(),
            "expected_bundle_gid": os.getegid(),
            "now_ms": NOW,
        }
        args.update(overrides)
        return GENERATOR.generate_snapshot(
            str(self.source), str(self.output), str(self.staging), **args
        )

    def test_publishes_only_minimal_metadata_and_never_output_or_raw_path(self):
        result = self.generate()
        self.assertEqual(result["readEventRows"], 2)
        target = self.output / GENERATOR.DEFAULT_TARGET_NAME
        st = target.stat()
        self.assertEqual(st.st_uid, os.geteuid())
        self.assertEqual(st.st_gid, os.getegid())
        self.assertEqual(st.st_mode & 0o777, 0o440)

        with sqlite3.connect(target) as conn:
            conn.row_factory = sqlite3.Row
            self.assertEqual(
                {r[0] for r in conn.execute(
                    "SELECT name FROM sqlite_schema WHERE type='table'"
                )},
                {"snapshot_metadata", "tool_read_events"},
            )
            rows = conn.execute(
                "SELECT * FROM tool_read_events ORDER BY offset"
            ).fetchall()
            self.assertEqual(len(rows), 2)
            self.assertEqual(rows[0]["run_id"], RUN)
            self.assertEqual(rows[0]["session_id"], SESSION)
            self.assertEqual(rows[0]["offset"], 1)
            self.assertEqual(rows[0]["line_limit"], 400)
            self.assertEqual(rows[0]["result_success"], 1)
            self.assertEqual(rows[0]["details_kind"], "truncated")
            self.assertEqual(rows[0]["output_lines"], 400)
            self.assertEqual(rows[0]["total_lines"], 500)
            self.assertEqual(rows[1]["details_kind"], "text")
            self.assertIsNone(rows[1]["output_lines"])
            self.assertEqual(
                rows[0]["path_sha256"],
                hashlib.sha256(BUNDLE_PATH.encode()).hexdigest(),
            )
            columns = {r[1] for r in conn.execute("PRAGMA table_info(tool_read_events)")}
            self.assertNotIn("path", columns)
            self.assertNotIn("content", columns)
            self.assertNotIn("tool_call_id", columns)

        raw = target.read_bytes()
        self.assertNotIn(SECRET_SENTINEL.encode(), raw)
        self.assertNotIn(BUNDLE_PATH.encode(), raw)
        self.assertNotIn("call_1".encode(), raw)

    def test_ignores_non_read_tools_and_reads_outside_reviewer_workspace(self):
        rows = [
            (SESSION, 1, RUN, event("tool.call", seq=1, tool_name="ls"), NOW-500),
            (SESSION, 2, RUN, event("tool.result", seq=2, tool_name="ls"), NOW-400),
        ] + read_pair(
            offset=1, call_seq=3, result_seq=4, call_ms=NOW-300,
            result_ms=NOW-200, path="/etc/passwd",
        )
        result = self.generate(rows=rows)
        self.assertEqual(result["readEventRows"], 0)

    def test_records_failed_reads_but_does_not_mark_them_successful(self):
        rows = read_pair(
            offset=1, call_seq=1, result_seq=2, call_ms=NOW-500,
            result_ms=NOW-400, success=False, truncated_by=None,
        )
        self.assertEqual(self.generate(rows=rows)["readEventRows"], 1)
        with sqlite3.connect(self.output / GENERATOR.DEFAULT_TARGET_NAME) as conn:
            row = conn.execute(
                "SELECT result_success,details_kind FROM tool_read_events"
            ).fetchone()
        self.assertEqual(row, (0, "failed"))

    def test_rejects_duplicate_tool_call_id(self):
        rows = read_pair(
            offset=1, call_seq=1, result_seq=3, call_ms=NOW-500,
            result_ms=NOW-300, call_id="duplicate",
        )[:1] + read_pair(
            offset=1, call_seq=2, result_seq=4, call_ms=NOW-400,
            result_ms=NOW-200, call_id="duplicate",
        )[:1]
        with self.assertRaisesRegex(GENERATOR.SnapshotError, "COVERAGE_SOURCE_TOOL_CALL_NOT_UNIQUE"):
            self.generate(rows=rows)

    def test_ignores_orphan_tool_result_without_creating_coverage(self):
        rows = read_pair(
            offset=1, call_seq=1, result_seq=2, call_ms=NOW-500,
            result_ms=NOW-400,
        )[1:]
        self.assertEqual(self.generate(rows=rows)["readEventRows"], 0)

    def test_ignores_unmatched_read_call_without_creating_coverage(self):
        rows = read_pair(
            offset=1, call_seq=1, result_seq=2, call_ms=NOW-500,
            result_ms=NOW-400,
        )[:1]
        self.assertEqual(self.generate(rows=rows)["readEventRows"], 0)

    def test_rejects_session_mismatch(self):
        bad = json.loads(event("tool.call", seq=1))
        bad["sessionId"] = "22222222-2222-4222-8222-222222222222"
        rows = [(SESSION, 1, RUN, json.dumps(bad), NOW-500)]
        with self.assertRaisesRegex(GENERATOR.SnapshotError, "COVERAGE_SOURCE_EVENT_SESSION_MISMATCH"):
            self.generate(rows=rows)

    def test_rejects_wrong_source_owner_pin(self):
        with self.assertRaisesRegex(GENERATOR.SnapshotError, "COVERAGE_SOURCE_CUSTODY_INVALID"):
            self.generate(expected_source_uid=os.geteuid() + 1)

    def test_rejects_symlink_source(self):
        make_source(self.source, self.make_valid_rows())
        link = self.root / "source-link.sqlite"
        link.symlink_to(self.source)
        with self.assertRaisesRegex(GENERATOR.SnapshotError, "COVERAGE_SOURCE_PATH_SYMLINK|COVERAGE_SOURCE_CUSTODY_INVALID"):
            GENERATOR.generate_snapshot(
                str(link), str(self.output), str(self.staging),
                expected_source_uid=os.geteuid(), expected_source_gid=os.getegid(),
                bundle_file_path=str(self.bundle_file),
                bundle_original_path=BUNDLE_PATH,
                expected_bundle_uid=os.geteuid(), expected_bundle_gid=os.getegid(),
                output_uid=os.geteuid(), output_gid=os.getegid(), now_ms=NOW,
            )

    def test_preserves_byte_truncation_metadata_for_reader_to_reject(self):
        rows = read_pair(
            offset=1, call_seq=1, result_seq=2, call_ms=NOW-500,
            result_ms=NOW-400, truncated_by="bytes",
        )
        self.assertEqual(self.generate(rows=rows)["readEventRows"], 1)
        with sqlite3.connect(self.output / GENERATOR.DEFAULT_TARGET_NAME) as conn:
            row = conn.execute("SELECT truncated_by FROM tool_read_events").fetchone()
        self.assertEqual(row[0], "bytes")

    def test_default_off_refuses_before_reading_source(self):
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr):
            with mock.patch.dict(os.environ, {}, clear=True):
                with mock.patch.object(sys, "argv", ["coverage-snapshot-generator"]):
                    self.assertEqual(GENERATOR.main(), 78)
        self.assertIn("COVERAGE_SNAPSHOT_GENERATOR_DEFAULT_OFF", stderr.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=2)
