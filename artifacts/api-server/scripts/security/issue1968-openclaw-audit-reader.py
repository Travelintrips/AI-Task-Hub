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
ERROR_KIND = "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_ERROR_V1"
REVIEWER_AGENT = "cst-engineering-reviewer"
RUNTIME_INSTANCE_KIND = "embedded"
GATEWAY_TRUST_DOMAIN_KIND = "gateway-cell"
INGRESS_KIND = "gateway-client"
MAX_FRAME = 8 * 1024
CONTEXT_MAX_BYTES = 16 * 1024
RETENTION_MS = 30 * 24 * 60 * 60 * 1000
SNAPSHOT_SCHEMA_VERSION = 1
SNAPSHOT_APPLICATION_ID = 0x43313936  # ASCII "C196"
SNAPSHOT_MAX_AGE_MS = 120 * 1000
SNAPSHOT_TABLES = {
    "snapshot_metadata", "execution_identity_contexts", "audit_events",
}
SNAPSHOT_METADATA_COLUMNS = (
    "singleton", "schema_version", "generated_at_ms", "source_db_uid",
    "source_db_gid", "source_db_size_bytes", "source_db_mtime_ns",
)
SNAPSHOT_CONTEXT_COLUMNS = (
    "context_id", "execution_id", "run_id", "created_at",
    "coverage_state", "context_json", "context_bytes",
)
SNAPSHOT_EVENT_COLUMNS = (
    "event_id", "kind", "action", "status", "agent_id", "run_id", "occurred_at",
)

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


def validate_snapshot_database(
    conn: sqlite3.Connection, db_stat: os.stat_result, now_ms: int
) -> None:
    try:
        application_id = conn.execute("PRAGMA application_id").fetchone()[0]
        user_version = conn.execute("PRAGMA user_version").fetchone()[0]
        tables = {
            row[0] for row in conn.execute(
                "SELECT name FROM sqlite_schema WHERE type='table'"
            )
        }
        views_or_triggers = conn.execute(
            "SELECT count(*) FROM sqlite_schema WHERE type IN ('view','trigger')"
        ).fetchone()[0]
        metadata_columns = tuple(
            row[1] for row in conn.execute("PRAGMA table_info(snapshot_metadata)")
        )
        context_columns = tuple(
            row[1] for row in conn.execute("PRAGMA table_info(execution_identity_contexts)")
        )
        event_columns = tuple(
            row[1] for row in conn.execute("PRAGMA table_info(audit_events)")
        )
        if (
            application_id != SNAPSHOT_APPLICATION_ID
            or user_version != SNAPSHOT_SCHEMA_VERSION
            or tables != SNAPSHOT_TABLES
            or views_or_triggers != 0
            or metadata_columns != SNAPSHOT_METADATA_COLUMNS
            or context_columns != SNAPSHOT_CONTEXT_COLUMNS
            or event_columns != SNAPSHOT_EVENT_COLUMNS
        ):
            deny("OPENCLAW_AUDIT_SNAPSHOT_SCHEMA_INVALID")
        metadata = conn.execute(
            "SELECT singleton, schema_version, generated_at_ms, source_db_uid, "
            "source_db_gid, source_db_size_bytes, source_db_mtime_ns "
            "FROM snapshot_metadata"
        ).fetchall()
        if len(metadata) != 1:
            deny("OPENCLAW_AUDIT_SNAPSHOT_METADATA_NOT_UNIQUE")
        row = metadata[0]
        values = (
            row["singleton"], row["schema_version"], row["generated_at_ms"],
            row["source_db_uid"], row["source_db_gid"],
            row["source_db_size_bytes"], row["source_db_mtime_ns"],
        )
        if any(type(value) is not int for value in values):
            deny("OPENCLAW_AUDIT_SNAPSHOT_METADATA_INVALID")
        if (
            row["singleton"] != 1
            or row["schema_version"] != SNAPSHOT_SCHEMA_VERSION
            or row["source_db_uid"] < 0
            or row["source_db_gid"] < 0
            or row["source_db_size_bytes"] <= 0
            or row["source_db_mtime_ns"] <= 0
        ):
            deny("OPENCLAW_AUDIT_SNAPSHOT_SOURCE_CUSTODY_INVALID")
        generated_at = row["generated_at_ms"]
        if (
            generated_at <= 0
            or generated_at > now_ms + 30_000
            or now_ms - generated_at > SNAPSHOT_MAX_AGE_MS
            or db_stat.st_mtime_ns <= 0
        ):
            deny("OPENCLAW_AUDIT_SNAPSHOT_STALE")
    except AuditReaderError:
        raise
    except Exception:
        deny("OPENCLAW_AUDIT_SNAPSHOT_METADATA_INVALID")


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
        validate_snapshot_database(conn, st, now)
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
        validate_snapshot_database(conn, st, now)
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


def handle_client(conn: socket.socket, *, allowed_uid: int, allowed_gid: int,
                  database_path: str, expected_db_uid: int, expected_db_gid: int,
                  now_ms: int | None = None) -> None:
    try:
        peer_pid, uid, gid = peercred(conn)
        if peer_pid <= 0:
            deny("AUDIT_SOCKET_CLIENT_PEER_INVALID")
        if uid != allowed_uid or gid != allowed_gid:
            deny("AUDIT_SOCKET_CLIENT_PEER_DENIED")
        request = read_frame(conn)
        if request.get("kind") == DISCOVERY_REQUEST_KIND:
            response = discover_completed_review_execution(
                request, database_path=database_path,
                expected_db_uid=expected_db_uid, expected_db_gid=expected_db_gid,
                now_ms=now_ms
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


def create_listener(socket_path: str, *, expected_uid: int,
                    expected_gid: int, socket_gid: int) -> socket.socket:
    path = Path(socket_path)
    parent = os.lstat(str(path.parent))
    if (stat.S_ISLNK(parent.st_mode) or not stat.S_ISDIR(parent.st_mode)
            or parent.st_uid != expected_uid or parent.st_gid != socket_gid
            or stat.S_IMODE(parent.st_mode) != 0o710):
        deny("AUDIT_READER_SOCKET_PARENT_CUSTODY_INVALID")
    if socket_gid not in os.getgroups() and socket_gid != os.getegid():
        deny("AUDIT_READER_SOCKET_GROUP_NOT_AVAILABLE")
    try:
        existing = os.lstat(str(path))
    except FileNotFoundError:
        pass
    else:
        if (stat.S_ISLNK(existing.st_mode) or not stat.S_ISSOCK(existing.st_mode)
                or existing.st_uid != expected_uid or existing.st_gid != socket_gid
                or stat.S_IMODE(existing.st_mode) != 0o660):
            deny("AUDIT_READER_STALE_SOCKET_CUSTODY_INVALID")
        os.unlink(path)

    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        server.bind(str(path))
        os.chown(path, expected_uid, socket_gid)
        os.chmod(path, 0o660)
        server.listen(16)
        sock_stat = os.lstat(str(path))
        if (stat.S_ISLNK(sock_stat.st_mode) or not stat.S_ISSOCK(sock_stat.st_mode)
                or sock_stat.st_uid != expected_uid or sock_stat.st_gid != socket_gid
                or stat.S_IMODE(sock_stat.st_mode) != 0o660):
            deny("AUDIT_READER_SOCKET_CUSTODY_INVALID")
        return server
    except Exception:
        server.close()
        try:
            failed = os.lstat(str(path))
            if (stat.S_ISSOCK(failed.st_mode) and failed.st_uid == expected_uid
                    and failed.st_gid == socket_gid):
                os.unlink(path)
        except Exception:
            pass
        raise


def remove_owned_socket(socket_path: str, *, expected_uid: int,
                        socket_gid: int) -> None:
    try:
        current = os.lstat(socket_path)
    except FileNotFoundError:
        return
    if (stat.S_ISSOCK(current.st_mode) and current.st_uid == expected_uid
            and current.st_gid == socket_gid):
        os.unlink(socket_path)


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
        allowed_uid = env.get("CST_DEV_ISSUE1968_ALLOWED_EVIDENCE_READER_UID", "")
        allowed_gid = env.get("CST_DEV_ISSUE1968_ALLOWED_EVIDENCE_READER_GID", "")
        if not allowed_uid.isdigit() or not allowed_gid.isdigit():
            deny("AUDIT_READER_CLIENT_PEER_CONFIGURATION_REQUIRED")
        socket_path = env.get(
            "CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_SOCKET",
            "/run/cst1968-audit/read.sock",
        )
        expected_uid = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_UID", "")
        expected_gid = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_GID", "")
        socket_gid = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_SOCKET_GID", "")
        if not expected_uid.isdigit() or not expected_gid.isdigit() or not socket_gid.isdigit():
            deny("AUDIT_READER_SOCKET_CUSTODY_CONFIGURATION_REQUIRED")
        expected_uid_int, expected_gid_int, socket_gid_int = (
            int(expected_uid), int(expected_gid), int(socket_gid)
        )
        if os.geteuid() != expected_uid_int or os.getegid() != expected_gid_int:
            deny("AUDIT_READER_PROCESS_IDENTITY_MISMATCH")
        server = create_listener(
            socket_path, expected_uid=expected_uid_int,
            expected_gid=expected_gid_int, socket_gid=socket_gid_int
        )
        try:
            while True:
                conn, _ = server.accept()
                try:
                    conn.settimeout(3.0)
                    handle_client(
                        conn, allowed_uid=int(allowed_uid), allowed_gid=int(allowed_gid),
                        database_path=database_path, expected_db_uid=int(db_owner_uid),
                        expected_db_gid=int(db_owner_gid),
                    )
                finally:
                    conn.close()
        finally:
            server.close()
            remove_owned_socket(
                socket_path, expected_uid=expected_uid_int, socket_gid=socket_gid_int
            )
    except AuditReaderError as exc:
        print("ISSUE1968_OPENCLAW_AUDIT_READER_REFUSED=" + exc.code, file=sys.stderr)
        return 78
    except Exception:
        print("ISSUE1968_OPENCLAW_AUDIT_READER_REFUSED=STARTUP_FAILURE", file=sys.stderr)
        return 78
    return 0


if __name__ == "__main__":
    raise SystemExit(main())