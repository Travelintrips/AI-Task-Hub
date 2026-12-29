#!/usr/bin/env python3
"""Publish a minimal read-only snapshot of reviewer read-tool metadata.

Only run/session identifiers, path hashes, offsets, result metadata and
timestamps are retained. Tool output, prompts, credentials, raw paths and
message bodies are never copied to the published snapshot. Candidate default OFF.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
import stat
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

ENABLED_ENV = "CST_DEV_ISSUE1968_OPENCLAW_COVERAGE_SNAPSHOT_GENERATOR_ENABLED"
REVIEWER_AGENT = "cst-engineering-reviewer"
SESSION_PREFIX = "agent:cst-engineering-reviewer:"
REVIEWER_WORKSPACE_ROOT = "/home/node/.openclaw/workspace/cst-engineering-reviewer/"
DEFAULT_SOURCE_DB = "/run/cst1968-openclaw-coverage-stage/openclaw-agent.sqlite"
DEFAULT_TARGET_DIR = "/var/lib/cst1968-audit-snapshot"
DEFAULT_STAGING_DIR = "/run/cst1968-openclaw-coverage-stage"
DEFAULT_TARGET_NAME = "openclaw-coverage.sqlite"
DEFAULT_SOURCE_UID = 1000
DEFAULT_SOURCE_GID = 1000
DEFAULT_OUTPUT_UID = 0
DEFAULT_OUTPUT_GID = 971
SNAPSHOT_APPLICATION_ID = 0x43313937
SNAPSHOT_SCHEMA_VERSION = 1
SNAPSHOT_MAX_AGE_MS = 120_000
RETENTION_MS = 30 * 24 * 60 * 60 * 1000
MAX_SOURCE_EVENTS = 250_000
MAX_READ_EVENTS = 20_000
MAX_EVENT_JSON_BYTES = 2 * 1024 * 1024

RUN_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$")
SESSION_ID = re.compile(r"^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")
TOOL_CALL_ID = re.compile(r"^[A-Za-z0-9._:-]{1,256}$")
HEX64 = re.compile(r"^[a-f0-9]{64}$")

METADATA_COLUMNS = (
    "singleton", "schema_version", "generated_at_ms",
    "source_db_uid", "source_db_gid", "source_db_size_bytes",
    "source_db_mtime_ns", "tool_read_event_count",
    "bundle_path_sha256", "bundle_sha256", "bundle_line_count", "bundle_changed_at_ms",
)
READ_COLUMNS = (
    "run_id", "session_id", "call_seq", "result_seq",
    "tool_call_id_sha256", "path_sha256", "offset", "line_limit",
    "result_success", "details_kind", "output_lines", "total_lines",
    "last_line_partial", "first_line_exceeds_limit", "truncated_by",
    "output_bytes", "call_at_ms", "result_at_ms",
)


class SnapshotError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def deny(code: str) -> None:
    raise SnapshotError(code)


def is_int(value: Any) -> bool:
    return type(value) is int


def sha256(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def no_symlink_components(path: Path) -> None:
    absolute = Path(os.path.abspath(path))
    for component in reversed((absolute, *absolute.parents)):
        try:
            item = os.lstat(component)
        except OSError:
            deny("COVERAGE_SOURCE_PATH_MISSING")
        if stat.S_ISLNK(item.st_mode):
            deny("COVERAGE_SOURCE_PATH_SYMLINK")
        if component != absolute and not stat.S_ISDIR(item.st_mode):
            deny("COVERAGE_SOURCE_PARENT_NOT_DIRECTORY")


def check_source(path: Path, uid: int, gid: int) -> os.stat_result:
    no_symlink_components(path)
    try:
        item = os.lstat(path)
    except OSError:
        deny("COVERAGE_SOURCE_MISSING")
    if (
        stat.S_ISLNK(item.st_mode)
        or not stat.S_ISREG(item.st_mode)
        or item.st_uid != uid
        or item.st_gid != gid
        or item.st_size <= 0
        or stat.S_IMODE(item.st_mode) & 0o022
    ):
        deny("COVERAGE_SOURCE_CUSTODY_INVALID")
    return item


def check_directory(path: Path, *, uid: int, gid: int, mode: int, code: str) -> None:
    try:
        item = os.lstat(path)
    except OSError:
        deny(code)
    if (
        stat.S_ISLNK(item.st_mode)
        or not stat.S_ISDIR(item.st_mode)
        or item.st_uid != uid
        or item.st_gid != gid
        or stat.S_IMODE(item.st_mode) != mode
    ):
        deny(code)


def required_columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {row[1] for row in conn.execute(f'PRAGMA table_info("{table}")')}


def safe_int(value: Any) -> int | None:
    return value if is_int(value) and value >= 0 else None


def parse_result_details(data: dict[str, Any]) -> dict[str, Any]:
    if data.get("success") is not True:
        return {
            "result_success": 0, "details_kind": "failed",
            "output_lines": None, "total_lines": None,
            "last_line_partial": 0, "first_line_exceeds_limit": 0,
            "truncated_by": None, "output_bytes": None,
        }
    result = data.get("result")
    details = result.get("details") if type(result) is dict else None
    if type(details) is not dict:
        deny("COVERAGE_SOURCE_RESULT_DETAILS_INVALID")
    kind = details.get("kind")
    if kind == "text":
        # OpenClaw may redact oversized diagnostic content while preserving the
        # successful, non-truncated result kind. The reader infers EOF from the
        # pinned bundle line count and the absence of truncation metadata.
        if "truncation" in details:
            deny("COVERAGE_SOURCE_TEXT_RESULT_HAS_TRUNCATION")
        return {
            "result_success": 1, "details_kind": "text",
            "output_lines": None, "total_lines": None,
            "last_line_partial": 0, "first_line_exceeds_limit": 0,
            "truncated_by": None, "output_bytes": None,
        }
    if kind == "truncated":
        truncation = details.get("truncation")
        if type(truncation) is not dict:
            deny("COVERAGE_SOURCE_TRUNCATION_METADATA_MISSING")
        return {
            "result_success": 1, "details_kind": "truncated",
            "output_lines": safe_int(truncation.get("outputLines")),
            "total_lines": safe_int(truncation.get("totalLines")),
            "last_line_partial": 1 if truncation.get("lastLinePartial") is True else 0,
            "first_line_exceeds_limit": 1 if truncation.get("firstLineExceedsLimit") is True else 0,
            "truncated_by": truncation.get("truncatedBy") if isinstance(truncation.get("truncatedBy"), str) else None,
            "output_bytes": safe_int(truncation.get("outputBytes")),
        }
    deny("COVERAGE_SOURCE_RESULT_KIND_UNSUPPORTED")


def project_read_events(
    conn: sqlite3.Connection,
    *,
    cutoff_ms: int,
    now_ms: int,
    target_path_sha256: str,
) -> list[tuple[Any, ...]]:
    exists = conn.execute(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='trajectory_runtime_events'"
    ).fetchone()
    if not exists:
        deny("COVERAGE_SOURCE_TRAJECTORY_TABLE_MISSING")
    required = {"session_id", "seq", "run_id", "event_json", "created_at"}
    if not required.issubset(required_columns(conn, "trajectory_runtime_events")):
        deny("COVERAGE_SOURCE_TRAJECTORY_SCHEMA_INVALID")

    rows = conn.execute(
        "SELECT session_id, seq, run_id, event_json, created_at "
        "FROM trajectory_runtime_events "
        "WHERE run_id IS NOT NULL AND created_at>=? AND created_at<=? "
        "ORDER BY run_id, session_id, seq LIMIT ?",
        (cutoff_ms, now_ms + 30_000, MAX_SOURCE_EVENTS + 1),
    ).fetchall()
    if len(rows) > MAX_SOURCE_EVENTS:
        deny("COVERAGE_SOURCE_EVENT_LIMIT_EXCEEDED")

    calls: dict[tuple[str, str, str], dict[str, Any]] = {}
    results: dict[tuple[str, str, str], dict[str, Any]] = {}

    for row in rows:
        run_id = row["run_id"]
        session_id = row["session_id"]
        seq = row["seq"]
        created_at = row["created_at"]
        raw = row["event_json"]
        if not isinstance(raw, str):
            deny("COVERAGE_SOURCE_EVENT_JSON_INVALID")
        if len(raw.encode("utf-8")) > MAX_EVENT_JSON_BYTES:
            deny("COVERAGE_SOURCE_EVENT_TOO_LARGE")
        try:
            event = json.loads(raw)
        except Exception:
            deny("COVERAGE_SOURCE_EVENT_JSON_INVALID")
        if type(event) is not dict or event.get("type") not in ("tool.call", "tool.result"):
            continue
        data = event.get("data")
        if type(data) is not dict or data.get("name") != "read":
            continue

        if event["type"] == "tool.call":
            args = data.get("args")
            if type(args) is not dict:
                args = data.get("arguments")
            if type(args) is not dict:
                continue
            path_value = args.get("path")
            if (
                not isinstance(path_value, str)
                or len(path_value.encode("utf-8")) > 4096
                or sha256(path_value.encode("utf-8")) != target_path_sha256
            ):
                continue
        else:
            call_id_hint = data.get("toolCallId")
            if not isinstance(call_id_hint, str) or not TOOL_CALL_ID.fullmatch(call_id_hint):
                continue
            if (run_id, session_id, call_id_hint) not in calls:
                continue

        if (
            not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id)
            or not isinstance(session_id, str) or not SESSION_ID.fullmatch(session_id)
            or not is_int(seq) or seq < 0
            or not is_int(created_at) or created_at <= 0
            or not isinstance(raw, str)
        ):
            deny("COVERAGE_SOURCE_EVENT_IDENTITY_INVALID")
        if (
            event.get("runId") != run_id
            or event.get("sessionId") != session_id
            or not isinstance(event.get("sessionKey"), str)
            or not event["sessionKey"].startswith(SESSION_PREFIX)
            or not is_int(event.get("seq"))
            or event.get("seq") < 1
        ):
            deny("COVERAGE_SOURCE_EVENT_SESSION_MISMATCH")

        call_id = data.get("toolCallId")
        if not isinstance(call_id, str) or not TOOL_CALL_ID.fullmatch(call_id):
            deny("COVERAGE_SOURCE_TOOL_CALL_ID_INVALID")
        key = (run_id, session_id, call_id)

        if event["type"] == "tool.call":
            if key in calls:
                deny("COVERAGE_SOURCE_TOOL_CALL_NOT_UNIQUE")
            offset = args.get("offset", 1)
            limit = args.get("limit")
            if not is_int(offset) or offset < 1:
                deny("COVERAGE_SOURCE_READ_OFFSET_INVALID")
            if limit is not None and (not is_int(limit) or limit < 1):
                deny("COVERAGE_SOURCE_READ_LIMIT_INVALID")
            calls[key] = {
                "run_id": run_id,
                "session_id": session_id,
                "call_seq": seq,
                "tool_call_id_sha256": sha256(call_id.encode("utf-8")),
                "path_sha256": target_path_sha256,
                "offset": offset,
                "line_limit": limit,
                "call_at_ms": created_at,
            }
        else:
            if key in results:
                deny("COVERAGE_SOURCE_TOOL_RESULT_NOT_UNIQUE")
            results[key] = {
                "result_seq": seq,
                "result_at_ms": created_at,
                **parse_result_details(data),
            }

    projected: list[tuple[Any, ...]] = []
    for key, call in calls.items():
        result = results.get(key)
        # Missing results are not evidence. The final coverage reader rejects
        # any resulting gap; unrelated incomplete historical calls do not
        # poison the snapshot for other runs.
        if result is None:
            continue
        if result["result_seq"] <= call["call_seq"] or result["result_at_ms"] < call["call_at_ms"]:
            deny("COVERAGE_SOURCE_TOOL_RESULT_ORDER_INVALID")
        projected.append((
            call["run_id"], call["session_id"], call["call_seq"],
            result["result_seq"], call["tool_call_id_sha256"],
            call["path_sha256"], call["offset"], call["line_limit"],
            result["result_success"], result["details_kind"],
            result["output_lines"], result["total_lines"],
            result["last_line_partial"], result["first_line_exceeds_limit"],
            result["truncated_by"], result["output_bytes"],
            call["call_at_ms"], result["result_at_ms"],
        ))

    if len(projected) > MAX_READ_EVENTS:
        deny("COVERAGE_READ_EVENT_LIMIT_EXCEEDED")
    projected.sort(key=lambda row: (row[0], row[1], row[2], row[4]))
    return projected



def inspect_bundle_file(
    path: Path,
    original_path: str,
    *,
    expected_uid: int,
    expected_gid: int,
) -> tuple[str, str, int, int]:
    if (
        not isinstance(original_path, str)
        or len(original_path) > 1024
        or not original_path.startswith(REVIEWER_WORKSPACE_ROOT)
        or "\x00" in original_path
        or "\\" in original_path
        or Path(original_path).as_posix() != original_path
        or any(part in ("", ".", "..") for part in original_path.split("/")[1:])
    ):
        deny("COVERAGE_BUNDLE_ORIGINAL_PATH_INVALID")
    no_symlink_components(path)
    try:
        parent = os.lstat(path.parent)
        if parent.st_uid != expected_uid or stat.S_IMODE(parent.st_mode) & 0o022:
            deny("COVERAGE_BUNDLE_PARENT_CUSTODY_INVALID")
        before = os.lstat(path)
    except OSError:
        deny("COVERAGE_BUNDLE_FILE_MISSING")
    if (
        stat.S_ISLNK(before.st_mode)
        or not stat.S_ISREG(before.st_mode)
        or before.st_uid != expected_uid
        or before.st_gid != expected_gid
        or stat.S_IMODE(before.st_mode) & 0o022
        or before.st_size <= 0
        or before.st_size > 50 * 1024 * 1024
    ):
        deny("COVERAGE_BUNDLE_FILE_CUSTODY_INVALID")

    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(path, flags)
    except OSError:
        deny("COVERAGE_BUNDLE_FILE_OPEN_FAILED")
    digest = hashlib.sha256()
    newline_count = 0
    last_byte = b""
    byte_count = 0
    try:
        opened = os.fstat(fd)
        if (
            not stat.S_ISREG(opened.st_mode)
            or opened.st_dev != before.st_dev
            or opened.st_ino != before.st_ino
            or opened.st_size != before.st_size
            or opened.st_uid != expected_uid
            or opened.st_gid != expected_gid
        ):
            deny("COVERAGE_BUNDLE_FILE_CHANGED")
        while True:
            chunk = os.read(fd, 1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
            byte_count += len(chunk)
            newline_count += chunk.count(b"\n")
            last_byte = chunk[-1:]
        after = os.fstat(fd)
        if (
            byte_count != before.st_size
            or after.st_size != before.st_size
            or after.st_mtime_ns != before.st_mtime_ns
            or after.st_ctime_ns != before.st_ctime_ns
            or os.lstat(path).st_ino != before.st_ino
            or os.lstat(path).st_dev != before.st_dev
            or after.st_ino != before.st_ino
        ):
            deny("COVERAGE_BUNDLE_FILE_CHANGED")
    finally:
        os.close(fd)

    line_count = newline_count + (1 if byte_count and last_byte != b"\n" else 0)
    if line_count < 1 or line_count > 1_000_000:
        deny("COVERAGE_BUNDLE_LINE_COUNT_INVALID")
    return (
        hashlib.sha256(original_path.encode("utf-8")).hexdigest(),
        digest.hexdigest(),
        line_count,
        (max(after.st_mtime_ns, after.st_ctime_ns) + 999_999) // 1_000_000,
    )

def create_schema(conn: sqlite3.Connection) -> None:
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
            source_db_mtime_ns INTEGER NOT NULL,
            tool_read_event_count INTEGER NOT NULL,
            bundle_path_sha256 TEXT NOT NULL,
            bundle_sha256 TEXT NOT NULL,
            bundle_line_count INTEGER NOT NULL,
            bundle_changed_at_ms INTEGER NOT NULL
        );
        CREATE TABLE tool_read_events (
            run_id TEXT NOT NULL,
            session_id TEXT NOT NULL,
            call_seq INTEGER NOT NULL,
            result_seq INTEGER NOT NULL,
            tool_call_id_sha256 TEXT NOT NULL,
            path_sha256 TEXT NOT NULL,
            offset INTEGER NOT NULL,
            line_limit INTEGER,
            result_success INTEGER NOT NULL CHECK (result_success IN (0,1)),
            details_kind TEXT NOT NULL,
            output_lines INTEGER,
            total_lines INTEGER,
            last_line_partial INTEGER NOT NULL CHECK (last_line_partial IN (0,1)),
            first_line_exceeds_limit INTEGER NOT NULL CHECK (first_line_exceeds_limit IN (0,1)),
            truncated_by TEXT,
            output_bytes INTEGER,
            call_at_ms INTEGER NOT NULL,
            result_at_ms INTEGER NOT NULL
        );
        CREATE INDEX issue1968_read_coverage_lookup
            ON tool_read_events(run_id, session_id, path_sha256, offset);
    """)


def validate_snapshot(path: Path, *, now_ms: int) -> int:
    conn = None
    try:
        conn = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=3.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA query_only=ON")
        conn.execute("PRAGMA trusted_schema=OFF")
        if conn.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            deny("COVERAGE_OUTPUT_INTEGRITY_FAILED")
        if (
            conn.execute("PRAGMA application_id").fetchone()[0] != SNAPSHOT_APPLICATION_ID
            or conn.execute("PRAGMA user_version").fetchone()[0] != SNAPSHOT_SCHEMA_VERSION
        ):
            deny("COVERAGE_OUTPUT_SCHEMA_INVALID")
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_schema WHERE type='table'")}
        extras = conn.execute("SELECT count(*) FROM sqlite_schema WHERE type IN ('view','trigger')").fetchone()[0]
        if tables != {"snapshot_metadata", "tool_read_events"} or extras:
            deny("COVERAGE_OUTPUT_SCHEMA_INVALID")
        if tuple(r[1] for r in conn.execute("PRAGMA table_info(snapshot_metadata)")) != METADATA_COLUMNS:
            deny("COVERAGE_OUTPUT_METADATA_COLUMNS_INVALID")
        if tuple(r[1] for r in conn.execute("PRAGMA table_info(tool_read_events)")) != READ_COLUMNS:
            deny("COVERAGE_OUTPUT_READ_COLUMNS_INVALID")
        metadata = conn.execute("SELECT * FROM snapshot_metadata").fetchall()
        if len(metadata) != 1 or metadata[0]["singleton"] != 1:
            deny("COVERAGE_OUTPUT_METADATA_INVALID")
        generated = metadata[0]["generated_at_ms"]
        if not is_int(generated) or generated <= 0 or generated > now_ms + 30_000 or now_ms - generated > SNAPSHOT_MAX_AGE_MS:
            deny("COVERAGE_OUTPUT_STALE")
        if (
            not isinstance(metadata[0]["bundle_path_sha256"], str)
            or not HEX64.fullmatch(metadata[0]["bundle_path_sha256"])
            or not isinstance(metadata[0]["bundle_sha256"], str)
            or not HEX64.fullmatch(metadata[0]["bundle_sha256"])
            or not is_int(metadata[0]["bundle_line_count"])
            or metadata[0]["bundle_line_count"] < 1
            or metadata[0]["bundle_line_count"] > 1_000_000
        ):
            deny("COVERAGE_OUTPUT_BUNDLE_METADATA_INVALID")
        count = conn.execute("SELECT count(*) FROM tool_read_events").fetchone()[0]
        if count != metadata[0]["tool_read_event_count"] or count > MAX_READ_EVENTS:
            deny("COVERAGE_OUTPUT_ROW_COUNT_INVALID")
        return count
    except SnapshotError:
        raise
    except Exception:
        deny("COVERAGE_OUTPUT_VALIDATION_FAILED")
    finally:
        if conn is not None:
            conn.close()


def generate_snapshot(
    source_db: str,
    target_dir: str,
    staging_dir: str,
    *,
    expected_source_uid: int,
    expected_source_gid: int,
    output_uid: int,
    output_gid: int,
    bundle_file_path: str,
    bundle_original_path: str,
    expected_bundle_uid: int,
    expected_bundle_gid: int,
    now_ms: int | None = None,
    target_name: str = DEFAULT_TARGET_NAME,
) -> dict[str, Any]:
    if (
        not isinstance(target_name, str) or not target_name
        or Path(target_name).name != target_name or target_name in (".", "..")
    ):
        deny("COVERAGE_TARGET_NAME_INVALID")
    now = int(time.time() * 1000) if now_ms is None else now_ms
    if not is_int(now) or now <= 0:
        deny("COVERAGE_CLOCK_INVALID")

    source_path = Path(source_db)
    output_path = Path(target_dir)
    stage_path = Path(staging_dir)
    source_stat = check_source(
        source_path, expected_source_uid, expected_source_gid
    )
    if (
        type(expected_bundle_uid) is not int or expected_bundle_uid < 0
        or type(expected_bundle_gid) is not int or expected_bundle_gid < 0
    ):
        deny("COVERAGE_BUNDLE_OWNER_PIN_REQUIRED")
    bundle_path_sha, bundle_sha, bundle_line_count, bundle_changed_at_ms = inspect_bundle_file(
        Path(bundle_file_path),
        bundle_original_path,
        expected_uid=expected_bundle_uid,
        expected_gid=expected_bundle_gid,
    )
    check_directory(
        output_path, uid=output_uid, gid=output_gid, mode=0o750,
        code="COVERAGE_OUTPUT_DIRECTORY_CUSTODY_INVALID",
    )
    check_directory(
        stage_path, uid=os.geteuid(), gid=os.getegid(), mode=0o700,
        code="COVERAGE_STAGING_DIRECTORY_CUSTODY_INVALID",
    )
    published_path = output_path / target_name
    try:
        existing = os.lstat(published_path)
    except FileNotFoundError:
        existing = None
    if existing is not None and (
        stat.S_ISLNK(existing.st_mode) or not stat.S_ISREG(existing.st_mode)
        or existing.st_uid != output_uid or existing.st_gid != output_gid
        or stat.S_IMODE(existing.st_mode) != 0o440
    ):
        deny("COVERAGE_EXISTING_OUTPUT_CUSTODY_INVALID")

    temp_output = None
    try:
        with tempfile.TemporaryDirectory(
            prefix="issue1968-coverage-source-", dir=str(stage_path)
        ) as work:
            backup_path = Path(work) / "reviewer-agent-source.sqlite"
            source_conn = None
            backup_conn = None
            try:
                source_conn = sqlite3.connect(
                    source_path.absolute().as_uri() + "?mode=ro",
                    uri=True, timeout=5.0,
                )
                source_conn.execute("PRAGMA query_only=ON")
                source_conn.execute("PRAGMA trusted_schema=OFF")
                source_conn.execute("PRAGMA busy_timeout=5000")
                backup_conn = sqlite3.connect(str(backup_path), timeout=5.0)
                source_conn.backup(backup_conn, pages=256, sleep=0.05)
                backup_conn.close()
                backup_conn = None
            except Exception:
                deny("COVERAGE_SOURCE_BACKUP_FAILED")
            finally:
                if source_conn is not None:
                    source_conn.close()
                if backup_conn is not None:
                    backup_conn.close()

            source_copy = None
            try:
                source_copy = sqlite3.connect(
                    backup_path.resolve().as_uri() + "?mode=ro",
                    uri=True, timeout=5.0,
                )
                source_copy.row_factory = sqlite3.Row
                source_copy.execute("PRAGMA query_only=ON")
                source_copy.execute("PRAGMA trusted_schema=OFF")
                if source_copy.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    deny("COVERAGE_SOURCE_BACKUP_INTEGRITY_FAILED")
                rows = project_read_events(
                    source_copy,
                    cutoff_ms=now - RETENTION_MS,
                    now_ms=now,
                    target_path_sha256=bundle_path_sha,
                )
            except SnapshotError:
                raise
            except Exception:
                deny("COVERAGE_SOURCE_PROJECTION_FAILED")
            finally:
                if source_copy is not None:
                    source_copy.close()

            fd, temp_output = tempfile.mkstemp(
                prefix=".openclaw-coverage-", suffix=".tmp", dir=str(output_path)
            )
            os.close(fd)
            out = sqlite3.connect(temp_output, timeout=5.0)
            try:
                create_schema(out)
                out.executemany(
                    "INSERT INTO tool_read_events "
                    "(run_id,session_id,call_seq,result_seq,tool_call_id_sha256,path_sha256,"
                    "offset,line_limit,result_success,details_kind,output_lines,total_lines,"
                    "last_line_partial,first_line_exceeds_limit,truncated_by,output_bytes,"
                    "call_at_ms,result_at_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    rows,
                )
                out.execute(
                    "INSERT INTO snapshot_metadata "
                    "(singleton,schema_version,generated_at_ms,source_db_uid,source_db_gid,"
                    "source_db_size_bytes,source_db_mtime_ns,tool_read_event_count,"
                    "bundle_path_sha256,bundle_sha256,bundle_line_count,bundle_changed_at_ms) "
                    "VALUES (1,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        SNAPSHOT_SCHEMA_VERSION, now, source_stat.st_uid,
                        source_stat.st_gid, source_stat.st_size,
                        source_stat.st_mtime_ns, len(rows),
                        bundle_path_sha, bundle_sha, bundle_line_count, bundle_changed_at_ms,
                    ),
                )
                out.commit()
                if out.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    deny("COVERAGE_OUTPUT_INTEGRITY_FAILED")
            finally:
                out.close()

        if inspect_bundle_file(Path(bundle_file_path), bundle_original_path,
                               expected_uid=expected_bundle_uid, expected_gid=expected_bundle_gid) != (
                bundle_path_sha, bundle_sha, bundle_line_count, bundle_changed_at_ms):
            deny("COVERAGE_BUNDLE_FILE_CHANGED")
        os.chown(temp_output, output_uid, output_gid)
        os.chmod(temp_output, 0o440)
        with open(temp_output, "rb") as stream:
            os.fsync(stream.fileno())
        count = validate_snapshot(Path(temp_output), now_ms=now)
        os.replace(temp_output, published_path)
        temp_output = None
        dir_fd = os.open(output_path, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)
        item = os.lstat(published_path)
        if (
            stat.S_ISLNK(item.st_mode) or not stat.S_ISREG(item.st_mode)
            or item.st_uid != output_uid or item.st_gid != output_gid
            or stat.S_IMODE(item.st_mode) != 0o440
        ):
            deny("COVERAGE_PUBLISHED_OUTPUT_CUSTODY_INVALID")
        return {"readEventRows": count, "outputMode": stat.S_IMODE(item.st_mode)}
    finally:
        if temp_output is not None:
            try:
                os.unlink(temp_output)
            except OSError:
                pass


def main() -> int:
    try:
        if os.environ.get(ENABLED_ENV) != "true":
            deny("COVERAGE_SNAPSHOT_GENERATOR_DEFAULT_OFF")
        parser = argparse.ArgumentParser()
        parser.add_argument("--source-db", default=DEFAULT_SOURCE_DB)
        parser.add_argument("--target-dir", default=DEFAULT_TARGET_DIR)
        parser.add_argument("--staging-dir", default=DEFAULT_STAGING_DIR)
        parser.add_argument("--source-uid", type=int, default=DEFAULT_SOURCE_UID)
        parser.add_argument("--source-gid", type=int, default=DEFAULT_SOURCE_GID)
        parser.add_argument("--bundle-file", required=True)
        parser.add_argument("--bundle-original-path", required=True)
        parser.add_argument("--bundle-uid", type=int, default=0)
        parser.add_argument("--bundle-gid", type=int, default=0)
        parser.add_argument("--output-uid", type=int, default=DEFAULT_OUTPUT_UID)
        parser.add_argument("--output-gid", type=int, default=DEFAULT_OUTPUT_GID)
        args = parser.parse_args()
        result = generate_snapshot(
            args.source_db, args.target_dir, args.staging_dir,
            expected_source_uid=args.source_uid,
            expected_source_gid=args.source_gid,
            bundle_file_path=args.bundle_file,
            bundle_original_path=args.bundle_original_path,
            expected_bundle_uid=args.bundle_uid,
            expected_bundle_gid=args.bundle_gid,
            output_uid=args.output_uid,
            output_gid=args.output_gid,
        )
        print(
            "ISSUE1968_OPENCLAW_COVERAGE_SNAPSHOT_RESULT=PASS "
            f"read_event_rows={result['readEventRows']} "
            f"mode={result['outputMode']:04o}"
        )
        return 0
    except SnapshotError as exc:
        print("ISSUE1968_OPENCLAW_COVERAGE_SNAPSHOT_REFUSED=" + exc.code, file=sys.stderr)
        return 78
    except Exception:
        print("ISSUE1968_OPENCLAW_COVERAGE_SNAPSHOT_REFUSED=STARTUP_FAILURE", file=sys.stderr)
        return 78


if __name__ == "__main__":
    raise SystemExit(main())
