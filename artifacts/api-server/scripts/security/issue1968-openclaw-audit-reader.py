#!/usr/bin/env python3
"""Read-only OpenClaw Gateway execution-identity reader for Issue #1968.

The reader exposes only a minimal identity projection from OpenClaw's native
execution_identity_contexts table. It never reads message bodies, prompts,
transcripts, tool arguments, credentials, or agent workspaces.
Default OFF; candidate source only; no service is installed by this file.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import socket
import sqlite3
import stat
import struct
import sys
import time
from pathlib import Path
from typing import Any

REQUEST_KIND = "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_READ_REQUEST_V1"
RESPONSE_KIND = "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_READBACK_V1"
DISCOVERY_REQUEST_KIND = "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V1"
DISCOVERY_RESPONSE_KIND = "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V1"
COVERAGE_DISCOVERY_REQUEST_KIND = "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V2"
COVERAGE_DISCOVERY_RESPONSE_KIND = "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V2"
REVIEWER_WORKSPACE_ROOT = "/home/node/.openclaw/workspace/cst-engineering-reviewer/"
COVERAGE_APPLICATION_ID = 0x43313937
COVERAGE_SCHEMA_VERSION = 1
COVERAGE_SNAPSHOT_MAX_AGE_MS = 120_000
MAX_REVIEW_BUNDLE_LINES = 1_000_000
MAX_REVIEW_READ_EVENTS = 2_000
MAX_REVIEW_READ_LIMIT = 2_000
DEFAULT_READ_LINE_LIMIT = 400
ERROR_KIND = "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_ERROR_V1"
REVIEWER_AGENT = "cst-engineering-reviewer"
RUNTIME_INSTANCE_KIND = "embedded"
GATEWAY_TRUST_DOMAIN_KIND = "gateway-cell"
INGRESS_KIND = "gateway-client"
MAX_FRAME = 8 * 1024
CONTEXT_MAX_BYTES = 16 * 1024
RETENTION_MS = 30 * 24 * 60 * 60 * 1000

UUID = re.compile(r"^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")
RUN_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$")
IDENTITY_REF = re.compile(r"^[\x21-\x7e]{1,256}$")
REQUEST_KEYS = {"kind", "runId", "executionId", "contextId", "reviewerAgentId"}
RESPONSE_KEYS = {
    "kind", "runId", "executionId", "contextId", "createdAtMs", "agentId",
    "agentPrincipalVerified", "agentDefinitionVerified", "runtimeInstanceKind", "gatewayTrustDomainKind",
    "ingressKind", "ingressState", "coverageState", "contextSha256",
}


class AuditReaderError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def deny(code: str) -> None:
    raise AuditReaderError(code)


def exact(value: Any, keys: set[str]) -> bool:
    return type(value) is dict and set(value) == keys


def canonical(value: Any) -> bytes:
    # OpenClaw stores context_json using JavaScript JSON.stringify property order.
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def canonical_frame(value: Any) -> bytes:
    # Inter-service AF_UNIX frames use the sorted-key canonical JSON contract.
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def sha256(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def validate_request(request: Any) -> None:
    if not exact(request, REQUEST_KEYS) or request.get("kind") != REQUEST_KIND:
        deny("AUDIT_REQUEST_SHAPE_INVALID")
    if request.get("reviewerAgentId") != REVIEWER_AGENT:
        deny("AUDIT_REQUEST_AGENT_NOT_ALLOWED")
    if not isinstance(request.get("runId"), str) or not RUN_ID.fullmatch(request["runId"]):
        deny("AUDIT_REQUEST_RUN_ID_INVALID")
    for field in ("executionId", "contextId"):
        if not isinstance(request.get(field), str) or not IDENTITY_REF.fullmatch(request[field]):
            deny("AUDIT_REQUEST_EXECUTION_ID_INVALID")


def validate_context_row(row: sqlite3.Row, request: dict[str, Any], now_ms: int) -> dict[str, Any]:
    context_json = row["context_json"]
    if not isinstance(context_json, str):
        deny("AUDIT_CONTEXT_JSON_INVALID")
    raw = context_json.encode("utf-8")
    if len(raw) < 2 or len(raw) > CONTEXT_MAX_BYTES or type(row["context_bytes"]) is not int or row["context_bytes"] != len(raw):
        deny("AUDIT_CONTEXT_SIZE_INVALID")
    try:
        context = json.loads(context_json)
    except Exception:
        deny("AUDIT_CONTEXT_JSON_INVALID")
    if type(context) is not dict or canonical(context) != raw:
        deny("AUDIT_CONTEXT_CANONICAL_INVALID")
    if (context.get("schemaVersion") != 1
            or context.get("contextId") != row["context_id"]
            or context.get("executionId") != row["execution_id"]
            or context.get("runId") != row["run_id"]
            or context.get("createdAt") != row["created_at"]
            or context.get("coverageState") != row["coverage_state"]):
        deny("AUDIT_CONTEXT_INDEX_MISMATCH")
    if (context.get("contextId") != request["contextId"]
            or context.get("executionId") != request["executionId"]
            or context.get("runId") != request["runId"]):
        deny("AUDIT_CONTEXT_TARGET_MISMATCH")

    created_at = context.get("createdAt")
    if type(created_at) is not int or created_at <= 0 or created_at > now_ms + 30_000 or now_ms - created_at > RETENTION_MS:
        deny("AUDIT_CONTEXT_STALE_OR_FUTURE")

    trust = context.get("trustDomain")
    principal = context.get("agentPrincipal")
    definition = context.get("agentDefinition")
    runtime = context.get("runtimeInstance")
    ingress = context.get("ingress")
    if (type(trust) is not dict or trust.get("kind") != GATEWAY_TRUST_DOMAIN_KIND
            or trust.get("state") != "present"
            or not isinstance(trust.get("domainRef"), str)
            or not IDENTITY_REF.fullmatch(trust["domainRef"])):
        deny("AUDIT_CONTEXT_TRUST_DOMAIN_INVALID")
    if (type(principal) is not dict or principal.get("kind") != "agent"
            or principal.get("principalRef") != REVIEWER_AGENT
            or principal.get("domainRef") != trust["domainRef"]):
        deny("AUDIT_CONTEXT_AGENT_PRINCIPAL_MISMATCH")
    if (type(definition) is not dict or definition.get("definitionRef") != REVIEWER_AGENT
            or definition.get("state") != "present"):
        deny("AUDIT_CONTEXT_AGENT_DEFINITION_MISMATCH")
    if (type(runtime) is not dict or runtime.get("kind") != RUNTIME_INSTANCE_KIND
            or runtime.get("state") != "present"
            or not isinstance(runtime.get("runtimeRef"), str)
            or not IDENTITY_REF.fullmatch(runtime["runtimeRef"])):
        deny("AUDIT_CONTEXT_RUNTIME_MISMATCH")
    if (type(ingress) is not dict or ingress.get("kind") != INGRESS_KIND
            or ingress.get("state") != "present"
            or not isinstance(ingress.get("boundary"), str)
            or not IDENTITY_REF.fullmatch(ingress["boundary"])):
        deny("AUDIT_CONTEXT_INGRESS_MISMATCH")
    coverage = context.get("coverageState")
    if coverage not in ("unattributed", "attribution-only"):
        deny("AUDIT_CONTEXT_COVERAGE_UNSUPPORTED")

    return {
        "kind": RESPONSE_KIND,
        "runId": context["runId"],
        "executionId": context["executionId"],
        "contextId": context["contextId"],
        "createdAtMs": created_at,
        "agentId": REVIEWER_AGENT,
        "agentPrincipalVerified": True,
        "agentDefinitionVerified": True,
        "runtimeInstanceKind": RUNTIME_INSTANCE_KIND,
        "gatewayTrustDomainKind": GATEWAY_TRUST_DOMAIN_KIND,
        "ingressKind": INGRESS_KIND,
        "ingressState": "present",
        "coverageState": coverage,
        "contextSha256": sha256(raw),
    }


def read_context_from_database(request: dict[str, Any], *, database_path: str,
                               expected_db_uid: int, expected_db_gid: int,
                               now_ms: int | None = None, connect_factory=None) -> dict[str, Any]:
    validate_request(request)
    now = int(time.time() * 1000) if now_ms is None else now_ms
    path = Path(database_path)
    try:
        st = os.lstat(path)
    except OSError:
        deny("OPENCLAW_AUDIT_DATABASE_MISSING")
    if (type(expected_db_uid) is not int or expected_db_uid < 0
            or type(expected_db_gid) is not int or expected_db_gid < 0):
        deny("OPENCLAW_AUDIT_DATABASE_OWNER_PIN_REQUIRED")
    if (stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode)
            or st.st_uid != expected_db_uid or st.st_gid != expected_db_gid
            or stat.S_IMODE(st.st_mode) & 0o022):
        deny("OPENCLAW_AUDIT_DATABASE_CUSTODY_INVALID")
    if connect_factory is None:
        uri = path.resolve().as_uri() + "?mode=ro"
        try:
            conn = sqlite3.connect(uri, uri=True, timeout=2.0)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA query_only=ON")
            conn.execute("PRAGMA trusted_schema=OFF")
            conn.execute("PRAGMA busy_timeout=2000")
        except Exception:
            deny("OPENCLAW_AUDIT_DATABASE_OPEN_FAILED")
    else:
        try:
            conn = connect_factory()
        except Exception:
            deny("OPENCLAW_AUDIT_DATABASE_OPEN_FAILED")
    try:
        exists = conn.execute(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='execution_identity_contexts'"
        ).fetchone()
        if not exists:
            deny("OPENCLAW_AUDIT_IDENTITY_CONTEXT_TABLE_MISSING")
        rows = conn.execute(
            "SELECT context_id, execution_id, run_id, created_at, coverage_state, context_json, context_bytes "
            "FROM execution_identity_contexts WHERE execution_id=? AND context_id=? AND run_id=? LIMIT 2",
            (request["executionId"], request["contextId"], request["runId"]),
        ).fetchall()
        if len(rows) != 1:
            deny("OPENCLAW_AUDIT_IDENTITY_CONTEXT_NOT_UNIQUE")
        return validate_context_row(rows[0], request, now)
    except AuditReaderError:
        raise
    except Exception:
        deny("OPENCLAW_AUDIT_DATABASE_QUERY_FAILED")
    finally:
        try:
            conn.close()
        except Exception:
            pass


def discover_completed_review_execution(request: dict[str, Any], *, database_path: str,
                                       expected_db_uid: int, expected_db_gid: int,
                                       now_ms: int | None = None) -> dict[str, Any]:
    discovery_keys = {"kind", "runId", "reviewerAgentId"}
    if not exact(request, discovery_keys) or request.get("kind") != DISCOVERY_REQUEST_KIND:
        deny("AUDIT_DISCOVERY_REQUEST_SHAPE_INVALID")
    if request.get("reviewerAgentId") != REVIEWER_AGENT:
        deny("AUDIT_DISCOVERY_AGENT_NOT_ALLOWED")
    run_id = request.get("runId")
    if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id):
        deny("AUDIT_DISCOVERY_RUN_ID_INVALID")
    if type(expected_db_uid) is not int or expected_db_uid < 0 or type(expected_db_gid) is not int or expected_db_gid < 0:
        deny("OPENCLAW_AUDIT_DATABASE_OWNER_PIN_REQUIRED")
    path = Path(database_path)
    try:
        st = os.lstat(path)
    except OSError:
        deny("OPENCLAW_AUDIT_DATABASE_MISSING")
    if (stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode)
            or st.st_uid != expected_db_uid or st.st_gid != expected_db_gid
            or stat.S_IMODE(st.st_mode) & 0o022):
        deny("OPENCLAW_AUDIT_DATABASE_CUSTODY_INVALID")
    now = int(time.time() * 1000) if now_ms is None else now_ms
    try:
        conn = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=2.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA query_only=ON")
        conn.execute("PRAGMA trusted_schema=OFF")
        conn.execute("PRAGMA busy_timeout=2000")
    except Exception:
        deny("OPENCLAW_AUDIT_DATABASE_OPEN_FAILED")
    try:
        tables = {
            row["name"] for row in conn.execute(
                "SELECT name FROM sqlite_schema WHERE type='table' AND name IN (?, ?)",
                ("execution_identity_contexts", "audit_events")
            ).fetchall()
        }
        if "execution_identity_contexts" not in tables:
            deny("OPENCLAW_AUDIT_IDENTITY_CONTEXT_TABLE_MISSING")
        if "audit_events" not in tables:
            deny("OPENCLAW_AUDIT_ACTIVITY_TABLE_MISSING")
        contexts = conn.execute(
            "SELECT context_id, execution_id, run_id, created_at, coverage_state, context_json, context_bytes "
            "FROM execution_identity_contexts WHERE run_id=? LIMIT 2",
            (run_id,),
        ).fetchall()
        if len(contexts) != 1:
            deny("OPENCLAW_AUDIT_RUN_CONTEXT_NOT_UNIQUE")
        row = contexts[0]
        context_request = {
            "kind": REQUEST_KIND, "runId": run_id,
            "executionId": row["execution_id"], "contextId": row["context_id"],
            "reviewerAgentId": REVIEWER_AGENT,
        }
        identity = validate_context_row(row, context_request, now)
        events = conn.execute(
            "SELECT event_id, kind, action, status, agent_id, run_id, occurred_at "
            "FROM audit_events WHERE run_id=? AND agent_id=? AND kind='agent_run' "
            "AND action IN ('agent.run.started', 'agent.run.finished') "
            "AND occurred_at>=? ORDER BY occurred_at ASC LIMIT 3",
            (run_id, REVIEWER_AGENT, now - RETENTION_MS),
        ).fetchall()
        if len(events) != 2:
            deny("OPENCLAW_AUDIT_RUN_TERMINAL_EVENTS_NOT_UNIQUE")
        started, finished = events
        if (started["action"] != "agent.run.started" or started["status"] != "started"
                or finished["action"] != "agent.run.finished" or finished["status"] != "succeeded"
                or started["run_id"] != run_id or finished["run_id"] != run_id
                or started["agent_id"] != REVIEWER_AGENT or finished["agent_id"] != REVIEWER_AGENT
                or type(started["occurred_at"]) is not int or type(finished["occurred_at"]) is not int
                or started["occurred_at"] <= 0 or finished["occurred_at"] < started["occurred_at"]
                or finished["occurred_at"] > now + 30_000
                or now - finished["occurred_at"] > RETENTION_MS
                or started["occurred_at"] < identity["createdAtMs"] - 30_000):
            deny("OPENCLAW_AUDIT_REVIEW_EXECUTION_NOT_SUCCESSFUL")
        event_projection = {
            "runId": run_id,
            "agentId": REVIEWER_AGENT,
            "startedAtMs": started["occurred_at"],
            "finishedAtMs": finished["occurred_at"],
            "terminalAction": finished["action"],
            "terminalStatus": finished["status"],
        }
        return {
            "kind": DISCOVERY_RESPONSE_KIND,
            "runId": identity["runId"],
            "executionId": identity["executionId"],
            "contextId": identity["contextId"],
            "createdAtMs": identity["createdAtMs"],
            "agentId": identity["agentId"],
            "agentPrincipalVerified": identity["agentPrincipalVerified"],
            "agentDefinitionVerified": identity["agentDefinitionVerified"],
            "runtimeInstanceKind": identity["runtimeInstanceKind"],
            "gatewayTrustDomainKind": identity["gatewayTrustDomainKind"],
            "ingressKind": identity["ingressKind"],
            "ingressState": identity["ingressState"],
            "coverageState": identity["coverageState"],
            "contextSha256": identity["contextSha256"],
            "startedAtMs": started["occurred_at"],
            "finishedAtMs": finished["occurred_at"],
            "terminalAction": finished["action"],
            "terminalStatus": finished["status"],
            "terminalEventSha256": sha256(canonical(event_projection)),
        }
    except AuditReaderError:
        raise
    except Exception:
        deny("OPENCLAW_AUDIT_DATABASE_QUERY_FAILED")
    finally:
        try:
            conn.close()
        except Exception:
            pass



def validate_review_bundle_pin(request: dict[str, Any]) -> tuple[str, str, int]:
    bundle_path = request.get("bundlePath")
    bundle_sha = request.get("bundleSha256")
    bundle_lines = request.get("bundleLineCount")
    if (
        not isinstance(bundle_path, str)
        or len(bundle_path) > 1024
        or not bundle_path.startswith(REVIEWER_WORKSPACE_ROOT)
        or "\x00" in bundle_path
        or "\\" in bundle_path
        or Path(bundle_path).as_posix() != bundle_path
        or any(part in ("", ".", "..") for part in bundle_path.split("/")[1:])
    ):
        deny("AUDIT_DISCOVERY_BUNDLE_PATH_INVALID")
    if not isinstance(bundle_sha, str) or not re.fullmatch(r"[a-f0-9]{64}", bundle_sha):
        deny("AUDIT_DISCOVERY_BUNDLE_SHA256_INVALID")
    if (
        type(bundle_lines) is not int
        or bundle_lines < 1
        or bundle_lines > MAX_REVIEW_BUNDLE_LINES
    ):
        deny("AUDIT_DISCOVERY_BUNDLE_LINE_COUNT_INVALID")
    return bundle_path, bundle_sha, bundle_lines


def read_review_bundle_coverage(
    *,
    coverage_database_path: str,
    expected_coverage_db_uid: int,
    expected_coverage_db_gid: int,
    expected_source_uid: int,
    expected_source_gid: int,
    run_id: str,
    bundle_path: str,
    bundle_sha256: str,
    bundle_line_count: int,
    started_at_ms: int,
    finished_at_ms: int,
    now_ms: int,
) -> dict[str, Any]:
    validate_review_bundle_pin({
        "bundlePath": bundle_path,
        "bundleSha256": bundle_sha256,
        "bundleLineCount": bundle_line_count,
    })
    if not all(
        type(value) is int and value >= 0
        for value in (
            expected_coverage_db_uid, expected_coverage_db_gid,
            expected_source_uid, expected_source_gid,
        )
    ):
        deny("OPENCLAW_AUDIT_COVERAGE_OWNER_PIN_REQUIRED")

    path = Path(coverage_database_path)
    try:
        item = os.lstat(path)
    except OSError:
        deny("OPENCLAW_AUDIT_COVERAGE_DATABASE_MISSING")
    if (
        stat.S_ISLNK(item.st_mode)
        or not stat.S_ISREG(item.st_mode)
        or item.st_uid != expected_coverage_db_uid
        or item.st_gid != expected_coverage_db_gid
        or stat.S_IMODE(item.st_mode) != 0o440
        or item.st_size <= 0
    ):
        deny("OPENCLAW_AUDIT_COVERAGE_DATABASE_CUSTODY_INVALID")

    conn = None
    try:
        conn = sqlite3.connect(
            path.resolve().as_uri() + "?mode=ro", uri=True, timeout=2.0
        )
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA query_only=ON")
        conn.execute("PRAGMA trusted_schema=OFF")
        conn.execute("PRAGMA busy_timeout=2000")

        if conn.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            deny("OPENCLAW_AUDIT_COVERAGE_DATABASE_INTEGRITY_FAILED")
        tables = {
            row[0] for row in conn.execute(
                "SELECT name FROM sqlite_schema WHERE type='table'"
            )
        }
        extras = conn.execute(
            "SELECT count(*) FROM sqlite_schema WHERE type IN ('view','trigger')"
        ).fetchone()[0]
        metadata_columns = tuple(
            row[1] for row in conn.execute("PRAGMA table_info(snapshot_metadata)")
        )
        read_columns = tuple(
            row[1] for row in conn.execute("PRAGMA table_info(tool_read_events)")
        )
        if (
            conn.execute("PRAGMA application_id").fetchone()[0] != COVERAGE_APPLICATION_ID
            or conn.execute("PRAGMA user_version").fetchone()[0] != COVERAGE_SCHEMA_VERSION
            or tables != {"snapshot_metadata", "tool_read_events"}
            or extras != 0
            or metadata_columns != (
                "singleton", "schema_version", "generated_at_ms",
                "source_db_uid", "source_db_gid", "source_db_size_bytes",
                "source_db_mtime_ns", "tool_read_event_count",
                "bundle_path_sha256", "bundle_sha256", "bundle_line_count", "bundle_changed_at_ms",
            )
            or read_columns != (
                "run_id", "session_id", "call_seq", "result_seq",
                "tool_call_id_sha256", "path_sha256", "offset", "line_limit",
                "result_success", "details_kind", "output_lines", "total_lines",
                "last_line_partial", "first_line_exceeds_limit", "truncated_by",
                "output_bytes", "call_at_ms", "result_at_ms",
            )
        ):
            deny("OPENCLAW_AUDIT_COVERAGE_SCHEMA_INVALID")

        metadata = conn.execute("SELECT * FROM snapshot_metadata").fetchall()
        if len(metadata) != 1 or metadata[0]["singleton"] != 1:
            deny("OPENCLAW_AUDIT_COVERAGE_METADATA_INVALID")
        meta = metadata[0]
        generated = meta["generated_at_ms"]
        if (
            type(generated) is not int
            or generated <= 0
            or generated > now_ms + 30_000
            or now_ms - generated > COVERAGE_SNAPSHOT_MAX_AGE_MS
        ):
            deny("OPENCLAW_AUDIT_COVERAGE_SNAPSHOT_STALE")
        total_rows = conn.execute("SELECT count(*) FROM tool_read_events").fetchone()[0]
        path_sha = sha256(bundle_path.encode("utf-8"))
        if (
            meta["schema_version"] != COVERAGE_SCHEMA_VERSION
            or meta["source_db_uid"] != expected_source_uid
            or meta["source_db_gid"] != expected_source_gid
            or type(meta["source_db_size_bytes"]) is not int
            or meta["source_db_size_bytes"] <= 0
            or type(meta["source_db_mtime_ns"]) is not int
            or meta["source_db_mtime_ns"] <= 0
            or type(meta["tool_read_event_count"]) is not int
            or meta["tool_read_event_count"] != total_rows
            or total_rows > 20_000
            or not isinstance(meta["bundle_path_sha256"], str)
            or not re.fullmatch(r"[a-f0-9]{64}", meta["bundle_path_sha256"])
            or not isinstance(meta["bundle_sha256"], str)
            or not re.fullmatch(r"[a-f0-9]{64}", meta["bundle_sha256"])
            or type(meta["bundle_line_count"]) is not int
            or meta["bundle_path_sha256"] != path_sha
            or meta["bundle_sha256"] != bundle_sha256
            or meta["bundle_line_count"] != bundle_line_count
        ):
            deny("OPENCLAW_AUDIT_COVERAGE_METADATA_INVALID")

        if (type(meta["bundle_changed_at_ms"]) is not int
                or meta["bundle_changed_at_ms"] <= 0
                or meta["bundle_changed_at_ms"] > started_at_ms
                or generated < finished_at_ms):
            deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_CUSTODY_TIME_INVALID")

        rows = conn.execute(
            "SELECT run_id,session_id,call_seq,result_seq,tool_call_id_sha256,path_sha256,"
            "offset,line_limit,result_success,details_kind,output_lines,total_lines,"
            "last_line_partial,first_line_exceeds_limit,truncated_by,output_bytes,"
            "call_at_ms,result_at_ms FROM tool_read_events "
            "WHERE run_id=? AND path_sha256=? "
            "ORDER BY call_seq,tool_call_id_sha256 LIMIT ?",
            (run_id, path_sha, MAX_REVIEW_READ_EVENTS + 1),
        ).fetchall()
        if not rows:
            deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_EVENTS_MISSING")
        if len(rows) > MAX_REVIEW_READ_EVENTS:
            deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_EVENT_LIMIT_EXCEEDED")

        sessions = {row["session_id"] for row in rows}
        if len(sessions) != 1:
            deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_SESSION_NOT_UNIQUE")
        session_id = next(iter(sessions))
        if not isinstance(session_id, str) or not UUID.fullmatch(session_id):
            deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_SESSION_INVALID")

        ranges: list[tuple[int, int]] = []
        event_projection: list[dict[str, Any]] = []
        for row in rows:
            if (
                row["run_id"] != run_id
                or row["path_sha256"] != path_sha
                or not isinstance(row["tool_call_id_sha256"], str)
                or not re.fullmatch(r"[a-f0-9]{64}", row["tool_call_id_sha256"])
                or type(row["call_seq"]) is not int
                or type(row["result_seq"]) is not int
                or row["call_seq"] <= 0
                or row["result_seq"] <= row["call_seq"]
                or type(row["call_at_ms"]) is not int
                or type(row["result_at_ms"]) is not int
                or row["call_at_ms"] < started_at_ms
                or row["result_at_ms"] < row["call_at_ms"]
                or row["result_at_ms"] > finished_at_ms
                or row["offset"] is None
                or type(row["offset"]) is not int
                or row["offset"] < 1
                or (
                    row["line_limit"] is not None
                    and (
                        type(row["line_limit"]) is not int
                        or row["line_limit"] < 1
                        or row["line_limit"] > MAX_REVIEW_READ_LIMIT
                    )
                )
            ):
                deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_EVENT_INVALID")

            if row["result_success"] == 0:
                continue
            if row["result_success"] != 1:
                deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_EVENT_INVALID")
            if row["last_line_partial"] != 0 or row["first_line_exceeds_limit"] != 0:
                deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_PARTIAL_RESULT")

            remaining = bundle_line_count - row["offset"] + 1
            if remaining <= 0:
                deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_OFFSET_INVALID")

            if row["details_kind"] == "truncated":
                if (
                    row["truncated_by"] != "lines"
                    or type(row["output_lines"]) is not int
                    or row["output_lines"] < 1
                    or row["output_lines"] > DEFAULT_READ_LINE_LIMIT
                    or type(row["total_lines"]) is not int
                    or row["total_lines"] != bundle_line_count
                    or type(row["output_bytes"]) is not int
                    or row["output_bytes"] <= 0
                    or (
                        row["line_limit"] is not None
                        and row["output_lines"] != row["line_limit"]
                    )
                ):
                    deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_TRUNCATION_INVALID")
                output_lines = row["output_lines"]
                end_line = row["offset"] + output_lines - 1
                if end_line >= bundle_line_count:
                    deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_TRUNCATION_INVALID")
            elif row["details_kind"] == "text":
                if (
                    row["output_lines"] is not None
                    or row["total_lines"] is not None
                    or row["truncated_by"] is not None
                    or row["output_bytes"] is not None
                ):
                    deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_TEXT_METADATA_INVALID")
                effective_limit = (
                    row["line_limit"]
                    if row["line_limit"] is not None
                    else DEFAULT_READ_LINE_LIMIT
                )
                if remaining > effective_limit:
                    deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_TEXT_NOT_EOF")
                output_lines = remaining
                end_line = bundle_line_count
            else:
                deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_RESULT_KIND_INVALID")

            ranges.append((row["offset"], end_line))
            event_projection.append({
                "callSeq": row["call_seq"],
                "resultSeq": row["result_seq"],
                "toolCallIdSha256": row["tool_call_id_sha256"],
                "offset": row["offset"],
                "limit": row["line_limit"],
                "startLine": row["offset"],
                "endLine": end_line,
                "detailsKind": row["details_kind"],
            })

        if not ranges:
            deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_EVENTS_MISSING")
        ranges.sort()
        merged: list[list[int]] = []
        for start_line, end_line in ranges:
            if not merged or start_line > merged[-1][1] + 1:
                merged.append([start_line, end_line])
            else:
                merged[-1][1] = max(merged[-1][1], end_line)
        if (
            len(merged) != 1
            or merged[0][0] != 1
            or merged[0][1] != bundle_line_count
        ):
            deny("OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_COVERAGE_INCOMPLETE")

        event_projection.sort(key=lambda item: (
            item["callSeq"], item["resultSeq"], item["toolCallIdSha256"]
        ))
        projection = {
            "kind": "ISSUE1968_REVIEW_BUNDLE_READ_COVERAGE_V1",
            "runId": run_id,
            "sessionIdSha256": sha256(session_id.encode("utf-8")),
            "bundlePathSha256": path_sha,
            "bundleSha256": bundle_sha256,
            "bundleLineCount": bundle_line_count,
            "snapshotGeneratedAtMs": generated,
            "bundleChangedAtMs": meta["bundle_changed_at_ms"],
            "events": event_projection,
        }
        return {
            "bundlePathSha256": path_sha,
            "bundleSha256": bundle_sha256,
            "bundleLineCount": bundle_line_count,
            "readCoverageState": "complete",
            "readCoverageSha256": sha256(canonical_frame(projection)),
            "readEventCount": len(event_projection),
            "readCoveredLineCount": bundle_line_count,
            "readRanges": [{"startLine": 1, "endLine": bundle_line_count}],
        }
    except AuditReaderError:
        raise
    except Exception:
        deny("OPENCLAW_AUDIT_COVERAGE_DATABASE_QUERY_FAILED")
    finally:
        if conn is not None:
            conn.close()


def discover_completed_review_execution_with_coverage(
    request: dict[str, Any],
    *,
    database_path: str,
    expected_db_uid: int,
    expected_db_gid: int,
    coverage_database_path: str,
    expected_coverage_db_uid: int,
    expected_coverage_db_gid: int,
    expected_coverage_source_uid: int,
    expected_coverage_source_gid: int,
    now_ms: int | None = None,
) -> dict[str, Any]:
    expected_keys = {
        "kind", "runId", "reviewerAgentId",
        "bundlePath", "bundleSha256", "bundleLineCount",
    }
    if not exact(request, expected_keys) or request.get("kind") != COVERAGE_DISCOVERY_REQUEST_KIND:
        deny("AUDIT_DISCOVERY_REQUEST_SHAPE_INVALID")
    bundle_path, bundle_sha, bundle_lines = validate_review_bundle_pin(request)
    now = int(time.time() * 1000) if now_ms is None else now_ms
    identity = discover_completed_review_execution(
        {
            "kind": DISCOVERY_REQUEST_KIND,
            "runId": request["runId"],
            "reviewerAgentId": request["reviewerAgentId"],
        },
        database_path=database_path,
        expected_db_uid=expected_db_uid,
        expected_db_gid=expected_db_gid,
        now_ms=now,
    )
    coverage = read_review_bundle_coverage(
        coverage_database_path=coverage_database_path,
        expected_coverage_db_uid=expected_coverage_db_uid,
        expected_coverage_db_gid=expected_coverage_db_gid,
        expected_source_uid=expected_coverage_source_uid,
        expected_source_gid=expected_coverage_source_gid,
        run_id=request["runId"],
        bundle_path=bundle_path,
        bundle_sha256=bundle_sha,
        bundle_line_count=bundle_lines,
        started_at_ms=identity["startedAtMs"],
        finished_at_ms=identity["finishedAtMs"],
        now_ms=now,
    )
    return {
        **identity,
        "kind": COVERAGE_DISCOVERY_RESPONSE_KIND,
        **coverage,
    }


def read_exact(sock: socket.socket, count: int) -> bytes:
    out = b""
    while len(out) < count:
        part = sock.recv(count - len(out))
        if not part:
            deny("AUDIT_FRAME_TRUNCATED")
        out += part
    return out


def read_frame(sock: socket.socket) -> dict[str, Any]:
    size = struct.unpack("!I", read_exact(sock, 4))[0]
    if size < 2 or size > MAX_FRAME:
        deny("AUDIT_FRAME_LENGTH_INVALID")
    raw = read_exact(sock, size)
    try:
        value = json.loads(raw.decode("utf-8"))
    except Exception:
        deny("AUDIT_FRAME_JSON_INVALID")
    if type(value) is not dict or canonical_frame(value) != raw:
        deny("AUDIT_FRAME_NONCANONICAL")
    return value


def send_frame(sock: socket.socket, value: dict[str, Any]) -> None:
    raw = canonical_frame(value)
    if len(raw) > MAX_FRAME:
        deny("AUDIT_FRAME_TOO_LARGE")
    sock.sendall(struct.pack("!I", len(raw)) + raw)


def peercred(sock: socket.socket) -> tuple[int, int, int]:
    if not hasattr(socket, "SO_PEERCRED"):
        deny("AUDIT_SOCKET_PEERCRED_REQUIRED")
    pid, uid, gid = struct.unpack("3i", sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
    return pid, uid, gid


def handle_client(
    conn: socket.socket,
    *,
    allowed_uid: int,
    allowed_gid: int,
    database_path: str,
    expected_db_uid: int,
    expected_db_gid: int,
    coverage_database_path: str | None = None,
    expected_coverage_db_uid: int | None = None,
    expected_coverage_db_gid: int | None = None,
    expected_coverage_source_uid: int | None = None,
    expected_coverage_source_gid: int | None = None,
    now_ms: int | None = None,
) -> None:
    try:
        peer_pid, uid, gid = peercred(conn)
        if peer_pid <= 0:
            deny("AUDIT_SOCKET_CLIENT_PEER_INVALID")
        if uid != allowed_uid or gid != allowed_gid:
            deny("AUDIT_SOCKET_CLIENT_PEER_DENIED")
        request = read_frame(conn)
        if request.get("kind") == COVERAGE_DISCOVERY_REQUEST_KIND:
            if (
                coverage_database_path is None
                or expected_coverage_db_uid is None
                or expected_coverage_db_gid is None
                or expected_coverage_source_uid is None
                or expected_coverage_source_gid is None
            ):
                deny("OPENCLAW_AUDIT_COVERAGE_CONFIGURATION_REQUIRED")
            response = discover_completed_review_execution_with_coverage(
                request,
                database_path=database_path,
                expected_db_uid=expected_db_uid,
                expected_db_gid=expected_db_gid,
                coverage_database_path=coverage_database_path,
                expected_coverage_db_uid=expected_coverage_db_uid,
                expected_coverage_db_gid=expected_coverage_db_gid,
                expected_coverage_source_uid=expected_coverage_source_uid,
                expected_coverage_source_gid=expected_coverage_source_gid,
                now_ms=now_ms,
            )
        elif request.get("kind") == DISCOVERY_REQUEST_KIND:
            response = discover_completed_review_execution(
                request,
                database_path=database_path,
                expected_db_uid=expected_db_uid,
                expected_db_gid=expected_db_gid,
                now_ms=now_ms,
            )
        else:
            response = read_context_from_database(
                request, database_path=database_path,
                expected_db_uid=expected_db_uid, expected_db_gid=expected_db_gid,
                now_ms=now_ms
            )
    except AuditReaderError as exc:
        response = {"kind": ERROR_KIND, "code": exc.code}
    except Exception:
        response = {"kind": ERROR_KIND, "code": "AUDIT_READER_INTERNAL_DENY"}
    try:
        send_frame(conn, response)
    except Exception:
        pass


def main() -> int:
    try:
        env = dict(os.environ)
        if env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_ENABLED") != "true":
            deny("OPENCLAW_AUDIT_READER_DEFAULT_OFF")
        database_path = env.get(
            "CST_DEV_ISSUE1968_OPENCLAW_AUDIT_DB_PATH",
            "/var/lib/cst-issue1968-openclaw-audit/state/openclaw.sqlite",
        )
        db_owner_uid = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_DB_UID", "")
        db_owner_gid = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_DB_GID", "")
        if not db_owner_uid.isdigit() or not db_owner_gid.isdigit():
            deny("OPENCLAW_AUDIT_DATABASE_OWNER_PIN_REQUIRED")
        coverage_database_path = env.get(
            "CST_DEV_ISSUE1968_OPENCLAW_COVERAGE_DB_PATH",
            "/var/lib/cst1968-audit-snapshot/openclaw-coverage.sqlite",
        )
        coverage_db_uid = env.get("CST_DEV_ISSUE1968_OPENCLAW_COVERAGE_DB_UID", "")
        coverage_db_gid = env.get("CST_DEV_ISSUE1968_OPENCLAW_COVERAGE_DB_GID", "")
        coverage_source_uid = env.get("CST_DEV_ISSUE1968_OPENCLAW_COVERAGE_SOURCE_UID", "")
        coverage_source_gid = env.get("CST_DEV_ISSUE1968_OPENCLAW_COVERAGE_SOURCE_GID", "")
        if not all(value.isdigit() for value in (
            coverage_db_uid, coverage_db_gid, coverage_source_uid, coverage_source_gid
        )):
            deny("OPENCLAW_AUDIT_COVERAGE_OWNER_PIN_REQUIRED")
        allowed_uid = env.get("CST_DEV_ISSUE1968_ALLOWED_EVIDENCE_READER_UID", "")
        allowed_gid = env.get("CST_DEV_ISSUE1968_ALLOWED_EVIDENCE_READER_GID", "")
        if not allowed_uid.isdigit() or not allowed_gid.isdigit():
            deny("AUDIT_READER_CLIENT_PEER_CONFIGURATION_REQUIRED")
        listen_fds = env.get("LISTEN_FDS", "")
        listen_pid = env.get("LISTEN_PID", "")
        if listen_fds != "1" or listen_pid != str(os.getpid()):
            deny("AUDIT_READER_SYSTEMD_SOCKET_ACTIVATION_REQUIRED")
        socket_path = env.get(
            "CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_SOCKET",
            "/run/cst-issue1968-openclaw-audit-reader/read.sock",
        )
        expected_uid = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_UID", "")
        expected_gid = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_GID", "")
        socket_gid = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_SOCKET_GID", "")
        if not expected_uid.isdigit() or not expected_gid.isdigit() or not socket_gid.isdigit():
            deny("AUDIT_READER_SOCKET_CUSTODY_CONFIGURATION_REQUIRED")
        if os.geteuid() != int(expected_uid) or os.getegid() != int(expected_gid):
            deny("AUDIT_READER_PROCESS_IDENTITY_MISMATCH")
        parent = os.lstat(str(Path(socket_path).parent))
        sock_stat = os.lstat(socket_path)
        if (stat.S_ISLNK(parent.st_mode) or not stat.S_ISDIR(parent.st_mode)
                or parent.st_uid != 0 or parent.st_gid != int(socket_gid)
                or stat.S_IMODE(parent.st_mode) != 0o750
                or stat.S_ISLNK(sock_stat.st_mode) or not stat.S_ISSOCK(sock_stat.st_mode)
                or sock_stat.st_uid != int(expected_uid) or sock_stat.st_gid != int(socket_gid)
                or stat.S_IMODE(sock_stat.st_mode) != 0o660):
            deny("AUDIT_READER_SOCKET_CUSTODY_INVALID")
        server = socket.socket(fileno=3)
        while True:
            conn, _ = server.accept()
            try:
                conn.settimeout(3.0)
                handle_client(
                    conn, allowed_uid=int(allowed_uid), allowed_gid=int(allowed_gid),
                    database_path=database_path,
                    expected_db_uid=int(db_owner_uid),
                    expected_db_gid=int(db_owner_gid),
                    coverage_database_path=coverage_database_path,
                    expected_coverage_db_uid=int(coverage_db_uid),
                    expected_coverage_db_gid=int(coverage_db_gid),
                    expected_coverage_source_uid=int(coverage_source_uid),
                    expected_coverage_source_gid=int(coverage_source_gid),
                )
            finally:
                conn.close()
    except AuditReaderError as exc:
        print("ISSUE1968_OPENCLAW_AUDIT_READER_REFUSED=" + exc.code, file=sys.stderr)
        return 78
    except Exception:
        print("ISSUE1968_OPENCLAW_AUDIT_READER_REFUSED=STARTUP_FAILURE", file=sys.stderr)
        return 78
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
