#!/usr/bin/env python3
"""CST-DEV B001-06: passive direct OpenClaw runtime tool-event readback.

This reads existing trajectory_runtime_events directly from an OpenClaw agent's
SQLite store using mode=ro. It cannot authenticate database provenance or
authorize a fourth claim, worker result, ACK, Owner decision, or any execution.
It is deliberately independent of the model's narrative and of OpenClaw CLI.
"""

import argparse
import hashlib
import json
from pathlib import Path
import re
import sqlite3
from datetime import datetime, timezone
from urllib.parse import quote
from contextlib import closing

BATCH = "cca69bba-0582-474b-aec8-1c478afbf09e"
BRIDGE = "978fd789-c82f-487a-8a6c-ba5039f0bf5c"
ORIGINAL_RUN = "3974e24f-803f-44d5-8f92-94632e1ed161"
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", re.I)
DIGEST = re.compile(r"^[0-9a-f]{64}$")
MAX_MATCHING_EVENTS = 2000


class Denied(ValueError):
    pass


def deny(reason):
    raise Denied("B00106_TOOL_TRAJECTORY_" + reason)


def _timestamp(value):
    if not isinstance(value, str):
        deny("INVALID_EVENT_TIMESTAMP")
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        deny("INVALID_EVENT_TIMESTAMP")
    if result.tzinfo is None:
        deny("INVALID_EVENT_TIMESTAMP")
    return result.astimezone(timezone.utc)


def _sha(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _validate_event(raw, *, session_id, session_key, run_id):
    if not isinstance(raw, str) or len(raw) > 262144:
        deny("EVENT_OVERSIZED_OR_MISSING")
    try:
        event = json.loads(raw)
    except (ValueError, TypeError):
        deny("EVENT_JSON_CORRUPT")
    if (not isinstance(event, dict) or event.get("traceSchema") != "openclaw-trajectory"
            or type(event.get("schemaVersion")) is not int or event["schemaVersion"] != 1
            or event.get("source") != "runtime" or event.get("sessionId") != session_id
            or event.get("sessionKey") != session_key or event.get("runId") != run_id
            or not isinstance(event.get("traceId"), str) or not event["traceId"]
            or type(event.get("sourceSeq")) is not int or event["sourceSeq"] < 0
            or not isinstance(event.get("data"), dict)):
        deny("EVENT_SCOPE_OR_SCHEMA_MISMATCH")
    _timestamp(event.get("ts"))
    return event


def inspect_store(store, *, session_id, session_key, run_id, generation_id, qa_command_sha256):
    """Verify a single exact native exec event pair, never its authenticity.

    The expected command digest and run/session IDs must come from a separately
    approved, sealed generation instruction and independent native receipt.
    This function does not accept model-provided replacements for those facts.
    """
    if (not UUID.fullmatch(generation_id or "") or generation_id == BRIDGE
            or not UUID.fullmatch(run_id or "") or run_id == ORIGINAL_RUN
            or not UUID.fullmatch(session_id or "")
            or session_key != f"batch-{BATCH}-B001-06-postnative-initial-{generation_id}"
            or not DIGEST.fullmatch(qa_command_sha256 or "")):
        deny("UNBOUND_FUTURE_GENERATION")
    original_path = Path(store).expanduser()
    if original_path.is_symlink():
        deny("AGENT_DB_SYMLINK_DENIED")
    path = original_path.resolve()
    if not path.is_file() or path.is_symlink():
        deny("AGENT_DB_NOT_REGULAR_FILE")
    # Do not use immutable=1: the live OpenClaw writer may have committed WAL.
    url = "file:" + quote(path.as_posix(), safe="/:") + "?mode=ro"
    try:
        with closing(sqlite3.connect(url, uri=True, timeout=3.0)) as db:
            db.execute("PRAGMA query_only=ON")
            columns = {row[1] for row in db.execute("PRAGMA table_info(trajectory_runtime_events)")}
            if not {"event_json", "session_id", "run_id", "seq"}.issubset(columns):
                deny("NATIVE_TRAJECTORY_STORE_MISSING")
            rows = list(db.execute(
                "SELECT event_json FROM trajectory_runtime_events "
                "WHERE session_id=? AND run_id=? ORDER BY seq LIMIT ?",
                (session_id, run_id, MAX_MATCHING_EVENTS + 1),
            ))
    except sqlite3.Error:
        deny("READ_ONLY_AGENT_STORE_UNAVAILABLE")
    if not rows or len(rows) > MAX_MATCHING_EVENTS:
        deny("RUN_TRACE_ABSENT_OR_UNBOUNDED")

    calls = []
    results = []
    for (raw,) in rows:
        event = _validate_event(raw, session_id=session_id, session_key=session_key, run_id=run_id)
        data = event["data"]
        if event.get("type") == "tool.call" and data.get("name") == "exec":
            # One authorized QA command in this generation. An additional
            # exec (even with a different command) is not an allowed repair.
            args = data.get("args")
            if not (isinstance(args, dict) and isinstance(args.get("command"), str)
                    and _sha(args["command"]) == qa_command_sha256):
                deny("UNPINNED_EXEC_CALL_PRESENT")
            calls.append((event, raw))
        if event.get("type") == "tool.result" and data.get("name") == "exec":
            results.append((event, raw))

    if len(calls) != 1 or len(results) != 1:
        deny("EXACT_ONE_PINNED_QA_CALL_RESULT_REQUIRED")
    call, call_raw = calls[0]
    call_id = call["data"].get("toolCallId")
    if not isinstance(call_id, str) or not call_id or len(call_id) > 200:
        deny("TOOL_CALL_ID_INVALID")
    correlated = [(e, raw) for (e, raw) in results if e["data"].get("toolCallId") == call_id]
    if len(correlated) != 1:
        deny("EXACT_ONE_CORRELATED_TOOL_RESULT_REQUIRED")
    result, result_raw = correlated[0]
    # Tool result must be a follow-on event of the same runtime trace.
    if (result["traceId"] != call["traceId"]
            or result["sourceSeq"] <= call["sourceSeq"]
            or _timestamp(result["ts"]) < _timestamp(call["ts"])):
        deny("CALL_RESULT_PROVENANCE_OR_ORDER_MISMATCH")
    data = result["data"]
    details = (data.get("result") or {}).get("details") if isinstance(data.get("result"), dict) else None
    if (data.get("success") is not True or not isinstance(details, dict)
            or details.get("status") != "completed"
            or type(details.get("exitCode")) is not int or details["exitCode"] != 65
            or details.get("exitReason") != "exit"
            or details.get("exitSignal") is not None):
        deny("NATIVE_TOOL_EXIT65_NOT_STRUCTURALLY_OBSERVED")

    return {
        "kind": "B00106_NATIVE_TOOL_TRAJECTORY_READBACK",
        "state": "STRUCTURED_NATIVE_TOOL_EXIT65_OBSERVED_NOT_AUTHENTICATED",
        "generationId": generation_id,
        # Bind this non-authorizing readback to the independently pinned
        # generation's session/run without returning the session key itself.
        "sessionIdSha256": _sha(session_id),
        "sessionKeySha256": _sha(session_key),
        "runIdSha256": _sha(run_id),
        "toolCallIdSha256": _sha(call_id),
        "commandSha256": qa_command_sha256,
        "toolCallEventSha256": _sha(call_raw),
        "toolResultEventSha256": _sha(result_raw),
        "numericToolExitCode": 65,
        "nativeToolReceiptAuthenticated": False,
        "nativeToolChildExitVerified": False,
        "workerResultAccepted": False,
        "grantsClaim": False,
        "grantsExecution": False,
        "grantsResult": False,
        "grantsAck": False,
        "releaseDecision": "NO_GO",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--store", required=True)
    parser.add_argument("--session-id", required=True)
    parser.add_argument("--session-key", required=True)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--generation-id", required=True)
    parser.add_argument("--qa-command-sha256", required=True)
    args = parser.parse_args()
    try:
        response = inspect_store(args.store, session_id=args.session_id,
                                 session_key=args.session_key, run_id=args.run_id,
                                 generation_id=args.generation_id,
                                 qa_command_sha256=args.qa_command_sha256)
    except (Denied, OSError) as err:
        reason = str(err) if isinstance(err, Denied) else "B00106_TOOL_TRAJECTORY_STORE_FAILURE"
        response = {"kind": "B00106_NATIVE_TOOL_TRAJECTORY_READBACK", "state": "BLOCKED",
                    "reason": reason, "releaseDecision": "NO_GO", "grantsClaim": False,
                    "grantsExecution": False, "grantsResult": False, "grantsAck": False}
        print(json.dumps(response, sort_keys=True))
        return 2
    print(json.dumps(response, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
