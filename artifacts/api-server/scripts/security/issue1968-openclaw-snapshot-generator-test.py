#!/usr/bin/env python3
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import os
import sqlite3
import stat
import tempfile
import unittest
from unittest import mock
from pathlib import Path

HERE = Path(__file__).resolve().parent
GENERATOR_SPEC = importlib.util.spec_from_file_location(
    "issue1968_openclaw_snapshot_generator",
    HERE / "issue1968-openclaw-snapshot-generator.py",
)
GENERATOR = importlib.util.module_from_spec(GENERATOR_SPEC)
GENERATOR_SPEC.loader.exec_module(GENERATOR)
READER_SPEC = importlib.util.spec_from_file_location(
    "issue1968_openclaw_audit_reader",
    HERE / "issue1968-openclaw-audit-reader.py",
)
READER = importlib.util.module_from_spec(READER_SPEC)
READER_SPEC.loader.exec_module(READER)

NOW = 1_797_000_000_000
RUN_ID = "resp_12345678-1234-4234-8234-123456789abc"
EXECUTION_ID = "11111111-1111-4111-8111-111111111111"
CONTEXT_ID = "22222222-2222-4222-8222-222222222222"
AGENT = "cst-engineering-reviewer"
DOMAIN_REF = "hmac-sha256:v1:" + "a" * 32 + ":" + "b" * 64
RUNTIME_REF = "hmac-sha256:v1:" + "c" * 32 + ":" + "d" * 64


def make_context(
    *,
    run_id=RUN_ID,
    execution_id=EXECUTION_ID,
    context_id=CONTEXT_ID,
    agent=AGENT,
    ingress_kind="gateway-client",
    trust_kind="gateway-cell",
    runtime_kind="embedded",
    created_at=NOW - 1_000,
):
    return {
        "schemaVersion": 1,
        "contextId": context_id,
        "executionId": execution_id,
        "runId": run_id,
        "createdAt": created_at,
        "trustDomain": {"kind": trust_kind, "domainRef": DOMAIN_REF, "state": "present"},
        "invoker": {"state": "absent"},
        "ingress": {"kind": ingress_kind, "boundary": "operator-cli", "state": "present"},
        "agentPrincipal": {"kind": "agent", "domainRef": DOMAIN_REF, "principalRef": agent},
        "agentDefinition": {"definitionRef": agent, "state": "present"},
        "runtimeInstance": {"runtimeRef": RUNTIME_REF, "kind": runtime_kind, "state": "present"},
        "applicableGrants": [],
        "assurance": [],
        "coverageState": "unattributed",
        "missingEvidence": ["invoker.principal"],
    }


def context_row(value):
    raw = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return (
        value["contextId"], value["executionId"], value["runId"],
        value["createdAt"], value["coverageState"], raw,
        len(raw.encode("utf-8")),
    )


def make_source(path: Path, *, include_required=True):
    conn = sqlite3.connect(path)
    conn.execute("PRAGMA journal_mode=WAL")
    if include_required:
        conn.execute("""
            CREATE TABLE execution_identity_contexts (
                context_id TEXT NOT NULL,
                execution_id TEXT NOT NULL,
                run_id TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                coverage_state TEXT NOT NULL,
                context_bytes INTEGER NOT NULL,
                context_json TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE audit_events (
                sequence INTEGER PRIMARY KEY,
                event_id TEXT NOT NULL,
                source_id TEXT NOT NULL,
                schema_version INTEGER NOT NULL,
                source_sequence INTEGER NOT NULL,
                occurred_at INTEGER NOT NULL,
                kind TEXT NOT NULL,
                action TEXT NOT NULL,
                status TEXT NOT NULL,
                error_code TEXT,
                actor_type TEXT NOT NULL,
                actor_id TEXT NOT NULL,
                agent_id TEXT,
                session_key TEXT,
                session_id TEXT,
                run_id TEXT,
                tool_call_id TEXT,
                tool_name TEXT,
                direction TEXT,
                channel TEXT,
                conversation_kind TEXT,
                message_outcome TEXT,
                reason_code TEXT,
                delivery_kind TEXT,
                failure_stage TEXT,
                duration_ms INTEGER,
                result_count INTEGER,
                account_ref TEXT,
                conversation_ref TEXT,
                message_ref TEXT,
                target_ref TEXT
            )
        """)
        conn.execute("CREATE TABLE session_transcripts (message TEXT NOT NULL)")
        conn.execute("INSERT INTO session_transcripts VALUES ('PRIVATE_TRANSCRIPT_SENTINEL')")
        valid = make_context()
        other_agent = make_context(
            run_id="other-agent-run", execution_id="33333333-3333-4333-8333-333333333333",
            context_id="44444444-4444-4444-8444-444444444444", agent="main"
        )
        local_cli = make_context(
            run_id="local-cli-run", execution_id="55555555-5555-4555-8555-555555555555",
            context_id="66666666-6666-4666-8666-666666666666", ingress_kind="local-cli"
        )
        wrong_trust = make_context(
            run_id="wrong-trust-run", execution_id="77777777-7777-4777-8777-777777777777",
            context_id="88888888-8888-4888-8888-888888888888", trust_kind="local-runtime"
        )
        stale = make_context(
            run_id="stale-run", execution_id="99999999-9999-4999-8999-999999999999",
            context_id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            created_at=NOW - GENERATOR.RETENTION_MS - 1,
        )
        conn.executemany(
            "INSERT INTO execution_identity_contexts "
            "(context_id,execution_id,run_id,created_at,coverage_state,context_json,context_bytes) "
            "VALUES (?,?,?,?,?,?,?)",
            [context_row(x) for x in (valid, other_agent, local_cli, wrong_trust, stale)],
        )
        events = [
            ("start-valid", "agent_run", "agent.run.started", "started", AGENT, RUN_ID, NOW - 900),
            ("finish-valid", "agent_run", "agent.run.finished", "succeeded", AGENT, RUN_ID, NOW - 500),
            ("tool-valid", "tool_action", "tool.action.finished", "succeeded", AGENT, RUN_ID, NOW - 400),
            ("start-other", "agent_run", "agent.run.started", "started", "main", "other-agent-run", NOW - 900),
            ("finish-other", "agent_run", "agent.run.finished", "succeeded", "main", "other-agent-run", NOW - 500),
            ("start-cli", "agent_run", "agent.run.started", "started", AGENT, "local-cli-run", NOW - 900),
            ("finish-cli", "agent_run", "agent.run.finished", "succeeded", AGENT, "local-cli-run", NOW - 500),
        ]
        for i, (event_id, kind, action, status, agent, run_id, occurred_at) in enumerate(events, 1):
            conn.execute(
                "INSERT INTO audit_events "
                "(sequence,event_id,source_id,schema_version,source_sequence,occurred_at,"
                "kind,action,status,actor_type,actor_id,agent_id,run_id) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (i, event_id, "gateway", 1, i, occurred_at, kind, action, status,
                 "agent", agent, agent, run_id),
            )
    conn.commit()
    os.chmod(path, 0o600)
    return conn


class SnapshotGeneratorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.source = self.root / "source.sqlite"
        self.output = self.root / "published"
        self.stage = self.root / "stage"
        self.output.mkdir()
        self.stage.mkdir()
        os.chmod(self.output, 0o750)
        os.chmod(self.stage, 0o700)
        self.source_conn = make_source(self.source)
        self.source_uid = os.stat(self.source).st_uid
        self.source_gid = os.stat(self.source).st_gid

    def tearDown(self):
        try:
            self.source_conn.close()
        except Exception:
            pass
        self.temp.cleanup()

    def generate(self, **overrides):
        args = {
            "source_db": str(self.source),
            "target_dir": str(self.output),
            "staging_dir": str(self.stage),
            "expected_source_uid": self.source_uid,
            "expected_source_gid": self.source_gid,
            "output_uid": os.geteuid(),
            "output_gid": os.getegid(),
            "staging_uid": os.geteuid(),
            "staging_gid": os.getegid(),
            "now_ms": NOW,
        }
        args.update(overrides)
        return GENERATOR.generate_snapshot(**args)

    def test_snapshot_is_minimal_filtered_atomic_and_read_only(self):
        data_version_before = self.source_conn.execute("PRAGMA data_version").fetchone()[0]
        source_count_before = self.source_conn.execute(
            "SELECT count(*) FROM execution_identity_contexts"
        ).fetchone()[0]
        result = self.generate()
        target = self.output / GENERATOR.SNAPSHOT_FILENAME
        self.assertEqual(result["contextRows"], 1)
        self.assertEqual(result["auditEventRows"], 2)
        self.assertEqual(result["outputMode"], 0o440)
        self.assertEqual(result["outputUid"], os.geteuid())
        self.assertEqual(result["outputGid"], os.getegid())
        st = os.lstat(target)
        self.assertTrue(stat.S_ISREG(st.st_mode))
        self.assertFalse(stat.S_ISLNK(st.st_mode))
        self.assertFalse(Path(str(target) + "-wal").exists())
        self.assertFalse(Path(str(target) + "-shm").exists())

        conn = sqlite3.connect("file:" + str(target) + "?mode=ro", uri=True)
        conn.execute("PRAGMA query_only=ON")
        tables = {
            row[0] for row in conn.execute(
                "SELECT name FROM sqlite_schema WHERE type='table'"
            )
        }
        self.assertEqual(tables, GENERATOR.SNAPSHOT_TABLES)
        self.assertEqual(
            conn.execute("SELECT count(*) FROM execution_identity_contexts").fetchone()[0],
            1,
        )
        self.assertEqual(
            conn.execute("SELECT count(*) FROM audit_events").fetchone()[0],
            2,
        )
        self.assertEqual(
            conn.execute("SELECT run_id FROM execution_identity_contexts").fetchone()[0],
            RUN_ID,
        )
        self.assertEqual(
            {r[0] for r in conn.execute("SELECT action FROM audit_events")},
            {"agent.run.started", "agent.run.finished"},
        )
        raw = conn.execute(
            "SELECT context_json FROM execution_identity_contexts"
        ).fetchone()[0]
        self.assertEqual(json.loads(raw)["agentPrincipal"]["principalRef"], AGENT)
        self.assertNotIn(
            "session_transcripts",
            {r[0] for r in conn.execute("SELECT name FROM sqlite_schema WHERE type='table'")},
        )
        self.assertNotIn("PRIVATE_TRANSCRIPT_SENTINEL", raw)
        try:
            conn.execute("CREATE TABLE forbidden_write(x)")
            self.fail("snapshot unexpectedly accepted a write")
        except sqlite3.OperationalError as exc:
            self.assertIn("readonly", str(exc).lower())
        conn.close()

        self.assertEqual(
            self.source_conn.execute("PRAGMA data_version").fetchone()[0],
            data_version_before,
        )
        self.assertEqual(
            self.source_conn.execute("SELECT count(*) FROM execution_identity_contexts").fetchone()[0],
            source_count_before,
        )
        self.assertEqual(
            self.source_conn.execute(
                "SELECT message FROM session_transcripts"
            ).fetchone()[0],
            "PRIVATE_TRANSCRIPT_SENTINEL",
        )

        request = {
            "kind": READER.REQUEST_KIND,
            "runId": RUN_ID,
            "executionId": EXECUTION_ID,
            "contextId": CONTEXT_ID,
            "reviewerAgentId": AGENT,
        }
        readback = READER.read_context_from_database(
            request, database_path=str(target),
            expected_db_uid=os.geteuid(), expected_db_gid=os.getegid(),
            now_ms=NOW,
        )
        self.assertEqual(readback["agentId"], AGENT)
        self.assertEqual(readback["runtimeInstanceKind"], "embedded")
        self.assertEqual(readback["gatewayTrustDomainKind"], "gateway-cell")

        discovery = READER.discover_completed_review_execution(
            {
                "kind": READER.DISCOVERY_REQUEST_KIND,
                "runId": RUN_ID,
                "reviewerAgentId": AGENT,
            },
            database_path=str(target),
            expected_db_uid=os.geteuid(), expected_db_gid=os.getegid(),
            now_ms=NOW,
        )
        self.assertEqual(discovery["terminalStatus"], "succeeded")
        self.assertEqual(discovery["runId"], RUN_ID)

    def test_source_is_never_modified_by_backup_or_projection(self):
        before = self.source_conn.execute(
            "SELECT count(*) FROM audit_events"
        ).fetchone()[0]
        result = self.generate()
        self.assertGreaterEqual(result["auditEventRows"], 2)
        after = self.source_conn.execute(
            "SELECT count(*) FROM audit_events"
        ).fetchone()[0]
        self.assertEqual(before, after)

    def test_rejects_source_symlink(self):
        link = self.root / "source-link.sqlite"
        link.symlink_to(self.source)
        with self.assertRaisesRegex(GENERATOR.SnapshotError, "SNAPSHOT_SOURCE_PATH_SYMLINK"):
            self.generate(source_db=str(link))

    def test_rejects_wrong_source_owner_pin(self):
        with self.assertRaisesRegex(GENERATOR.SnapshotError, "SNAPSHOT_SOURCE_CUSTODY_INVALID"):
            self.generate(expected_source_uid=self.source_uid + 1)

    def test_rejects_output_directory_with_group_write(self):
        os.chmod(self.output, 0o770)
        with self.assertRaisesRegex(
            GENERATOR.SnapshotError, "SNAPSHOT_OUTPUT_DIRECTORY_CUSTODY_INVALID"
        ):
            self.generate()

    def test_rejects_staging_directory_with_unsafe_mode(self):
        os.chmod(self.stage, 0o755)
        with self.assertRaisesRegex(
            GENERATOR.SnapshotError, "SNAPSHOT_STAGING_DIRECTORY_CUSTODY_INVALID"
        ):
            self.generate()

    def test_rejects_existing_output_symlink(self):
        target = self.output / GENERATOR.SNAPSHOT_FILENAME
        target.symlink_to(self.source)
        with self.assertRaisesRegex(
            GENERATOR.SnapshotError, "SNAPSHOT_EXISTING_OUTPUT_CUSTODY_INVALID"
        ):
            self.generate()

    def test_failed_refresh_preserves_previous_published_snapshot(self):
        self.generate()
        target = self.output / GENERATOR.SNAPSHOT_FILENAME
        before = target.read_bytes()
        with self.assertRaises(GENERATOR.SnapshotError):
            self.generate(expected_source_uid=self.source_uid + 1)
        self.assertEqual(target.read_bytes(), before)

    def test_existing_wal_or_shm_sidecar_refuses_before_replace(self):
        self.generate()
        target = self.output / GENERATOR.SNAPSHOT_FILENAME
        before = target.read_bytes()
        for suffix in ("-wal", "-shm"):
            with self.subTest(sidecar=suffix):
                sidecar = Path(str(target) + suffix)
                sidecar.write_bytes(b"pre-existing sidecar sentinel")
                try:
                    with self.assertRaisesRegex(
                        GENERATOR.SnapshotError, "SNAPSHOT_PUBLISHED_SIDECAR_PRESENT"
                    ):
                        self.generate()
                    self.assertEqual(target.read_bytes(), before)
                finally:
                    sidecar.unlink(missing_ok=True)

    def test_systemd_snapshot_candidates_are_dormant_and_least_privilege(self):
        service = (HERE / "issue1968-openclaw-snapshot-dev.service.candidate").read_text()
        timer = (HERE / "issue1968-openclaw-snapshot-dev.timer.candidate").read_text()
        tmpfiles = (HERE / "issue1968-openclaw-snapshot-dev.tmpfiles.conf.candidate").read_text()
        self.assertIn("CST_DEV_ISSUE1968_OPENCLAW_SNAPSHOT_GENERATOR_ENABLED=false", service)
        self.assertIn("ConditionPathExists=/etc/cst-issue1968-reviewer-dev/authorized/enable-openclaw-audit-snapshot", service)
        self.assertIn("User=root", service)
        self.assertIn("Group=cst1968-audits", service)
        self.assertIn("CapabilityBoundingSet=CAP_DAC_READ_SEARCH", service)
        self.assertIn("AmbientCapabilities=CAP_DAC_READ_SEARCH", service)
        self.assertIn("PrivateNetwork=yes", service)
        self.assertIn("RestrictAddressFamilies=AF_UNIX", service)
        self.assertIn("ReadOnlyPaths=/var/lib/docker/volumes/ai-core-workers_openclaw-state/_data/state", service)
        self.assertIn("ReadWritePaths=/var/lib/cst1968-audit-snapshot", service)
        self.assertIn("InaccessiblePaths=", service)
        self.assertIn("/_data/agents", service)
        self.assertIn("/_data/workspace", service)
        self.assertIn("/etc/credstore.encrypted", service)
        self.assertIn("/state/openclaw-quarantine.sqlite", service)
        self.assertIn("/state/openclaw.sqlite.bak-stale-gateway-lease-20261008", service)
        self.assertNotIn("/var/run/docker.sock", service)
        self.assertNotIn("LoadCredential", service)
        self.assertIn("OnUnitActiveSec=60s", timer)
        self.assertIn("WantedBy=timers.target", timer)
        self.assertIn("0750 root cst1968-audits", tmpfiles)

    def test_default_off_cli_refuses_without_enable_environment(self):
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr):
            with mock.patch.dict(
                os.environ,
                {"CST_DEV_ISSUE1968_OPENCLAW_SNAPSHOT_GENERATOR_ENABLED": "false"},
                clear=True,
            ):
                self.assertEqual(GENERATOR.main(), 78)
        self.assertIn("SNAPSHOT_GENERATOR_DEFAULT_OFF", stderr.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=2)