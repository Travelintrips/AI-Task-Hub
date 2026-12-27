"""Status-only protocol contract for the future VPS Storage host socket.

This module is source-only and does not create or bind a socket.
"""
import json

MAX_REQUEST_BYTES = 1024
EXPECTED_REQUEST = {"op": "status", "protocol": 1}
ALLOWED_ENVIRONMENT = "CST-DEV"


def response_for_bytes(data, peer_uid, allowed_uids, trust_config_state):
    if not isinstance(data, bytes) or len(data) > MAX_REQUEST_BYTES:
        return {"ok": False, "code": "REQUEST_TOO_LARGE", "destructiveOperations": 0}
    try:
        request = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        request = None
    if peer_uid not in set(allowed_uids):
        return {"ok": False, "code": "PEER_NOT_ALLOWED", "destructiveOperations": 0}
    if not isinstance(request, dict) or request != EXPECTED_REQUEST:
        return {"ok": False, "code": "INVALID_REQUEST", "destructiveOperations": 0}
    if trust_config_state != "valid":
        return {
            "ok": False,
            "code": "AUTHORITY_NOT_READY",
            "environment": ALLOWED_ENVIRONMENT,
            "destructiveOperations": 0,
        }
    return {
        "ok": True,
        "code": "STATUS_ONLY",
        "environment": ALLOWED_ENVIRONMENT,
        "trustConfig": "valid",
        "verifier": "source-only-not-installed",
        "executor": "not-installed",
        "destructiveOperations": 0,
    }


def encode_response(response):
    return json.dumps(response, separators=(",", ":"), sort_keys=True).encode("utf-8")
