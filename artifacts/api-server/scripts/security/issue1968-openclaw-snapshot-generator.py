#!/usr/bin/env python3
"""Root-only, read-only-source OpenClaw identity snapshot generator for Issue #1968.

The source Gateway database is opened read-only and copied with SQLite's online
backup API into a private, short-lived staging directory. Only the two narrowly
scoped metadata tables needed by the Audit Reader are projected into the
published snapshot. No transcripts, messages, prompts, tool arguments,
credentials, agent workspaces, or unrelated audit events are published.

The service and timer candidates are dormant by default. This module's CLI also
requires an explicit enable environment variable. It never writes to the source
database and publishes the final file with an atomic same-directory replace.
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import stat
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

REVIEWER_AGENT = "cst-engineering-reviewer"
TRUST_DOMAIN_KIND = "gateway-cell"
RUNTIME_KIND = "embedded"
INGRESS_KIND = "gateway-client"
MAX_CONTEXT_BYTES = 16 * 1024
RETENTION_MS = 30 * 24 * 60 * 60 * 1000
SNAPSHOT_SCHEMA_VERSION = 1
SNAPSHOT_APPLICATION_ID = 0x43313936  # ASCII "C196"
SNAPSHOT_FILENAME = "openclaw-identity.sqlite"
DEFAULT_SOURCE_DB = (
    "/var/lib/docker/volumes/ai-core-workers_openclaw-state/"
    "_data/state/openclaw.sqlite"
)
DEFAULT_TARGET_DIR = "/var/lib/cst1968-audit-snapshot"
DEFAULT_STAGING_DIR = "/run/cst1968-openclaw-snapshot-stage"
DEFAULT_SOURCE_UID = 1000
DEFAULT_SOURCE_GID = 1000
DEFAULT_OUTPUT_UID = 0
DEFAULT_OUTPUT_GID = 971

CONTEXT_COLUMNS = (
    "context_id", "execution_id", "run_id", "created_at",
    "coverage_state", "context_json", "context_bytes",
)
EVENT_COLUMNS = (
    "event_id", "kind", "action", "status", "agent_id", "run_id", "occurred_at",
)
SNAPSHOT_TABLES = {
    "snapshot_metadata", "execution_identity_contexts", "audit_events",
}
METADATA_COLUMNS = (
    "singleton", "schema_version", "generated_at_ms", "source_db_uid",
    "source_db_gid", "source_db_size_bytes", "source_db_mtime_ns",
)


class SnapshotError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def deny(code: str) -> None:
    raise SnapshotError(code)


def _lstat(path: Path, missing_code: str) -> os.stat_result:
    try:
        return os.lstat(path)
    except OSError:
        deny(missing_code)


def _check_no_symlink_components(path: Path) -> None:
    absolute = Path(os.path.abspath(path))
    for component in reversed((absolute, *absolute.parents)):
        try:
            st = os.lstat(component)
        except OSError:
            deny("SNAPSHOT_SOURCE_PATH_MISSING")
        if stat.S_ISLNK(st.st_mode):
            deny("SNAPSHOT_SOURCE_PATH_SYMLINK")
        if component != absolute and not stat.S_ISDIR(st.st_mode):
            deny("SNAPSHOT_SOURCE_PARENT_NOT_DIRECTORY")


def _check_source_file(
    source_path: Path, *, expected_uid: int, expected_gid: int
) -> os.stat_result:
    _check_no_symlink_components(source_path)
    st = _lstat(source_path, "SNAPSHOT_SOURCE_MISSING")
    if (
        stat.S_ISLNK(st.st_mode)
        or not stat.S_ISREG(st.st_mode)
        or st.st_uid != expected_uid
        or st.st_gid != expected_gid
        or st.st_size <= 0
        or stat.S_IMODE(st.st_mode) & 0o022
    ):
        deny("SNAPSHOT_SOURCE_CUSTODY_INVALID")
    return st


def _check_directory(
    path: Path, *, expected_uid: int, expected_gid: int, expected_mode: int,
    code: str,
) -> os.stat_result:
    st = _lstat(path, code)
    if (
        stat.S_ISLNK(st.st_mode)
        or not stat.S_ISDIR(st.st_mode)
        or st.st_uid != expected_uid
        or st.st_gid != expected_gid
        or stat.S_IMODE(st.st_mode) != expected_mode
    ):
        deny(code)
    return st


def _required_columns(conn: sqlite3.Connection, table: str) -> set[str]:
    # Table names are fixed constants, never supplied by an external request.
    return {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}


def _validate_source_schema(conn: sqlite3.Connection) -> None:
    tables = {
        row[0] for row in conn.execute(
            "SELECT name FROM sqlite_schema WHERE type='table'"
        )
    }
    if "execution_identity_contexts" not in tables:
        deny("SNAPSHOT_SOURCE_IDENTITY_TABLE_MISSING")
    if "audit_events" not in tables:
        deny("SNAPSHOT_SOURCE_AUDIT_TABLE_MISSING")
    if not set(CONTEXT_COLUMNS).issubset(
        _required_columns(conn, "execution_identity_contexts")
    ):
        deny("SNAPSHOT_SOURCE_IDENTITY_SCHEMA_INVALID")
    if not set(EVENT_COLUMNS).issubset(_required_columns(conn, "audit_events")):
        deny("SNAPSHOT_SOURCE_AUDIT_SCHEMA_INVALID")


def _is_reviewer_gateway_context(raw: Any) -> bool:
    if not isinstance(raw, str):
        return False
    encoded = raw.encode("utf-8")
    if len(encoded) < 2 or len(encoded) > MAX_CONTEXT_BYTES:
        return False
    try:
        value = json.loads(raw)
    except Exception:
        return False
    if type(value) is not dict:
        return False
    principal = value.get("agentPrincipal")
    trust = value.get("trustDomain")
    runtime = value.get("runtimeInstance")
    ingress = value.get("ingress")
    return (
        type(principal) is dict
        and principal.get("principalRef") == REVIEWER_AGENT
        and type(trust) is dict
        and trust.get("kind") == TRUST_DOMAIN_KIND
        and type(runtime) is dict
        and runtime.get("kind") == RUNTIME_KIND
        and type(ingress) is dict
        and ingress.get("kind") == INGRESS_KIND
    )


def _create_snapshot_schema(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA journal_mode=DELETE")
    conn.execute("PRAGMA synchronous=FULL")
    conn.execute(f"PRAGMA application_id={SNAPSHOT_APPLICATION_ID}")
    conn.execute(f"PRAGMA user_version={SNAPSHOT_SCHEMA_VERSION}")
    conn.executescript("""
        CREATE TABLE snapshot_metadata (
            singleton INTEGER PRIMARY KEY CHECK (singleton=1),
            schema_version INTEGER NOT NULL CHECK (schema_version=1),
            generated_at_ms INTEGER NOT NULL,
            source_db_uid INTEGER NOT NULL,
            source_db_gid INTEGER NOT NULL,
            source_db_size_bytes INTEGER NOT NULL,
            source_db_mtime_ns INTEGER NOT NULL
        );
        CREATE TABLE execution_identity_contexts (
            context_id TEXT NOT NULL,
            execution_id TEXT NOT NULL,
            run_id TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            coverage_state TEXT NOT NULL,
            context_json TEXT NOT NULL,
            context_bytes INTEGER NOT NULL
        );
        CREATE INDEX issue1968_identity_lookup
            ON execution_identity_contexts(execution_id, context_id, run_id);
        CREATE TABLE audit_events (
            event_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            action TEXT NOT NULL,
            status TEXT NOT NULL,
            agent_id TEXT NOT NULL,
            run_id TEXT NOT NULL,
            occurred_at INTEGER NOT NULL
        );
        CREATE INDEX issue1968_reviewer_event_lookup
            ON audit_events(run_id, agent_id, kind, action, occurred_at);
    """)


def _validate_published_snapshot(path: Path) -> tuple[int, int]:
    uri = path.resolve().as_uri() + "?mode=ro"
    try:
        conn = sqlite3.connect(uri, uri=True, timeout=3.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA query_only=ON")
        conn.execute("PRAGMA trusted_schema=OFF")
        integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
        if integrity != "ok":
            deny("SNAPSHOT_OUTPUT_INTEGRITY_FAILED")
        app_id = conn.execute("PRAGMA application_id").fetchone()[0]
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        tables = {
            row[0] for row in conn.execute(
                "SELECT name FROM sqlite_schema WHERE type='table'"
            )
        }
        if (
            app_id != SNAPSHOT_APPLICATION_ID
            or version != SNAPSHOT_SCHEMA_VERSION
            or tables != SNAPSHOT_TABLES
        ):
            deny("SNAPSHOT_OUTPUT_SCHEMA_INVALID")
        contexts = conn.execute(
            "SELECT count(*) FROM execution_identity_contexts"
        ).fetchone()[0]
        events = conn.execute("SELECT count(*) FROM audit_events").fetchone()[0]
        metadata = conn.execute(
            "SELECT singleton, schema_version, generated_at_ms, source_db_uid, "
            "source_db_gid, source_db_size_bytes, source_db_mtime_ns "
            "FROM snapshot_metadata"
        ).fetchall()
        if len(metadata) != 1 or metadata[0]["singleton"] != 1:
            deny("SNAPSHOT_OUTPUT_METADATA_INVALID")
        return contexts, events
    except SnapshotError:
        raise
    except Exception:
        deny("SNAPSHOT_OUTPUT_VALIDATION_FAILED")
    finally:
        try:
            conn.close()
        except Exception:
            pass


def generate_snapshot(
    source_db: str,
    target_dir: str,
    staging_dir: str,
    *,
    expected_source_uid: int,
    expected_source_gid: int,
    output_uid: int,
    output_gid: int,
    staging_uid: int | None = None,
    staging_gid: int | None = None,
    now_ms: int | None = None,
    target_name: str = SNAPSHOT_FILENAME,
) -> dict[str, Any]:
    source_path = Path(source_db)
    output_path = Path(target_dir)
    stage_path = Path(staging_dir)
    if (
        not isinstance(target_name, str)
        or not target_name
        or Path(target_name).name != target_name
        or target_name in (".", "..")
    ):
        deny("SNAPSHOT_TARGET_NAME_INVALID")
    staging_uid = os.geteuid() if staging_uid is None else staging_uid
    staging_gid = os.getegid() if staging_gid is None else staging_gid
    now = int(time.time() * 1000) if now_ms is None else now_ms
    if type(now) is not int or now <= 0:
        deny("SNAPSHOT_CLOCK_INVALID")

    source_stat = _check_source_file(
        source_path,
        expected_uid=expected_source_uid,
        expected_gid=expected_source_gid,
    )
    _check_directory(
        output_path, expected_uid=output_uid, expected_gid=output_gid,
        expected_mode=0o750, code="SNAPSHOT_OUTPUT_DIRECTORY_CUSTODY_INVALID",
    )
    _check_directory(
        stage_path, expected_uid=staging_uid, expected_gid=staging_gid,
        expected_mode=0o700, code="SNAPSHOT_STAGING_DIRECTORY_CUSTODY_INVALID",
    )

    published_path = output_path / target_name
    try:
        existing = os.lstat(published_path)
    except FileNotFoundError:
        existing = None
    if existing is not None and (
        stat.S_ISLNK(existing.st_mode)
        or not stat.S_ISREG(existing.st_mode)
        or existing.st_uid != output_uid
        or existing.st_gid != output_gid
        or stat.S_IMODE(existing.st_mode) & 0o022
    ):
        deny("SNAPSHOT_EXISTING_OUTPUT_CUSTODY_INVALID")

    generated_at = int(time.time() * 1000) if now_ms is None else now
    cutoff = generated_at - RETENTION_MS
    contexts: list[tuple[Any, ...]] = []
    events: list[tuple[Any, ...]] = []
    run_ids: set[str] = set()
    temp_output: str | None = None

    try:
        with tempfile.TemporaryDirectory(
            prefix="issue1968-source-", dir=str(stage_path)
        ) as work_dir:
            full_copy_path = Path(work_dir) / "gateway-source.sqlite"
            source_uri = source_path.absolute().as_uri() + "?mode=ro"
            try:
                source_conn = sqlite3.connect(
                    source_uri, uri=True, timeout=5.0
                )
                source_conn.execute("PRAGMA query_only=ON")
                source_conn.execute("PRAGMA trusted_schema=OFF")
                source_conn.execute("PRAGMA busy_timeout=5000")
                full_conn = sqlite3.connect(str(full_copy_path), timeout=5.0)
                source_conn.backup(full_conn, pages=256, sleep=0.05)
                full_conn.close()
            except Exception:
                deny("SNAPSHOT_SOURCE_BACKUP_FAILED")
            finally:
                try:
                    source_conn.close()
                except Exception:
                    pass

            try:
                full_conn = sqlite3.connect(
                    full_copy_path.resolve().as_uri() + "?mode=ro",
                    uri=True, timeout=5.0,
                )
                full_conn.row_factory = sqlite3.Row
                full_conn.execute("PRAGMA query_only=ON")
                full_conn.execute("PRAGMA trusted_schema=OFF")
                if full_conn.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    deny("SNAPSHOT_SOURCE_BACKUP_INTEGRITY_FAILED")
                _validate_source_schema(full_conn)

                context_sql = (
                    "SELECT context_id, execution_id, run_id, created_at, "
                    "coverage_state, context_json, context_bytes "
                    "FROM execution_identity_contexts "
                    "WHERE created_at>=? AND created_at<=? ORDER BY created_at ASC"
                )
                for row in full_conn.execute(context_sql, (cutoff, generated_at + 30_000)):
                    raw = row["context_json"]
                    if not _is_reviewer_gateway_context(raw):
                        continue
                    raw_bytes = raw.encode("utf-8")
                    if (
                        type(row["context_bytes"]) is not int
                        or row["context_bytes"] != len(raw_bytes)
                        or not isinstance(row["run_id"], str)
                    ):
                        continue
                    contexts.append(tuple(row[column] for column in CONTEXT_COLUMNS))
                    run_ids.add(row["run_id"])

                if run_ids:
                    event_sql = (
                        "SELECT event_id, kind, action, status, agent_id, run_id, occurred_at "
                        "FROM audit_events WHERE agent_id=? AND kind='agent_run' "
                        "AND action IN ('agent.run.started','agent.run.finished') "
                        "AND occurred_at>=? AND occurred_at<=? ORDER BY occurred_at ASC"
                    )
                    for row in full_conn.execute(
                        event_sql, (REVIEWER_AGENT, cutoff, generated_at + 30_000)
                    ):
                        if row["run_id"] in run_ids:
                            events.append(tuple(row[column] for column in EVENT_COLUMNS))
                full_conn.close()
            except SnapshotError:
                raise
            except Exception:
                deny("SNAPSHOT_SOURCE_PROJECTION_FAILED")

            fd, temp_output = tempfile.mkstemp(
                prefix=".openclaw-identity-", suffix=".tmp", dir=str(output_path)
            )
            os.close(fd)
            out = sqlite3.connect(temp_output, timeout=5.0)
            try:
                _create_snapshot_schema(out)
                out.executemany(
                    "INSERT INTO execution_identity_contexts "
                    "(context_id,execution_id,run_id,created_at,coverage_state,context_json,context_bytes) "
                    "VALUES (?,?,?,?,?,?,?)",
                    contexts,
                )
                out.executemany(
                    "INSERT INTO audit_events "
                    "(event_id,kind,action,status,agent_id,run_id,occurred_at) "
                    "VALUES (?,?,?,?,?,?,?)",
                    events,
                )
                out.execute(
                    "INSERT INTO snapshot_metadata "
                    "(singleton,schema_version,generated_at_ms,source_db_uid,source_db_gid,"
                    "source_db_size_bytes,source_db_mtime_ns) VALUES (1,?,?,?,?,?,?)",
                    (
                        SNAPSHOT_SCHEMA_VERSION,
                        generated_at,
                        source_stat.st_uid,
                        source_stat.st_gid,
                        source_stat.st_size,
                        source_stat.st_mtime_ns,
                    ),
                )
                out.commit()
                if out.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    deny("SNAPSHOT_OUTPUT_INTEGRITY_FAILED")
            finally:
                out.close()

        os.chown(temp_output, output_uid, output_gid)
        os.chmod(temp_output, 0o440)
        os.utime(
            temp_output,
            ns=(generated_at * 1_000_000, generated_at * 1_000_000),
        )
        with open(temp_output, "rb") as handle:
            os.fsync(handle.fileno())
        _validate_published_snapshot(Path(temp_output))

        # Every check that can refuse publication must happen before os.replace.
        # SQLite sidecars at the destination would otherwise make a post-replace
        # refusal destructive to the previously published snapshot.
        for suffix in ("-wal", "-shm"):
            sidecar = Path(str(published_path) + suffix)
            try:
                os.lstat(sidecar)
            except FileNotFoundError:
                continue
            deny("SNAPSHOT_PUBLISHED_SIDECAR_PRESENT")

        staged_stat = os.lstat(temp_output)
        if (
            stat.S_ISLNK(staged_stat.st_mode)
            or not stat.S_ISREG(staged_stat.st_mode)
            or staged_stat.st_uid != output_uid
            or staged_stat.st_gid != output_gid
            or stat.S_IMODE(staged_stat.st_mode) != 0o440
        ):
            deny("SNAPSHOT_PUBLISHED_FILE_CUSTODY_INVALID")

        # Open the directory before publication so an open failure also leaves
        # the old snapshot intact. os.replace is the final publication step.
        dir_fd = os.open(output_path, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
        try:
            os.fsync(dir_fd)
            os.replace(temp_output, published_path)
            temp_output = None
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)

        final_stat = staged_stat
        return {
            "path": str(published_path),
            "generatedAtMs": generated_at,
            "contextRows": len(contexts),
            "auditEventRows": len(events),
            "sourceUid": source_stat.st_uid,
            "sourceGid": source_stat.st_gid,
            "outputUid": final_stat.st_uid,
            "outputGid": final_stat.st_gid,
            "outputMode": stat.S_IMODE(final_stat.st_mode),
        }
    finally:
        if temp_output is not None:
            try:
                os.unlink(temp_output)
            except FileNotFoundError:
                pass


def main() -> int:
    try:
        if os.environ.get("CST_DEV_ISSUE1968_OPENCLAW_SNAPSHOT_GENERATOR_ENABLED") != "true":
            deny("SNAPSHOT_GENERATOR_DEFAULT_OFF")
        parser = argparse.ArgumentParser()
        parser.add_argument("--source-db", default=DEFAULT_SOURCE_DB)
        parser.add_argument("--target-dir", default=DEFAULT_TARGET_DIR)
        parser.add_argument("--staging-dir", default=DEFAULT_STAGING_DIR)
        parser.add_argument("--source-uid", type=int, default=DEFAULT_SOURCE_UID)
        parser.add_argument("--source-gid", type=int, default=DEFAULT_SOURCE_GID)
        parser.add_argument("--output-uid", type=int, default=DEFAULT_OUTPUT_UID)
        parser.add_argument("--output-gid", type=int, default=DEFAULT_OUTPUT_GID)
        args = parser.parse_args()
        result = generate_snapshot(
            args.source_db, args.target_dir, args.staging_dir,
            expected_source_uid=args.source_uid,
            expected_source_gid=args.source_gid,
            output_uid=args.output_uid,
            output_gid=args.output_gid,
        )
        print(
            "ISSUE1968_OPENCLAW_SNAPSHOT_RESULT=PASS "
            f"context_rows={result['contextRows']} "
            f"audit_event_rows={result['auditEventRows']} "
            f"mode={result['outputMode']:04o}"
        )
        return 0
    except SnapshotError as exc:
        print("ISSUE1968_OPENCLAW_SNAPSHOT_REFUSED=" + exc.code, file=sys.stderr)
        return 78
    except Exception:
        print("ISSUE1968_OPENCLAW_SNAPSHOT_REFUSED=STARTUP_FAILURE", file=sys.stderr)
        return 78


if __name__ == "__main__":
    raise SystemExit(main())