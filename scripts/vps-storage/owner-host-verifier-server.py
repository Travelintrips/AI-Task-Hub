#!/usr/bin/env python3
"""Bounded Unix socket bridge to the fixed Owner-confirmed DEV worktree executor."""
import importlib.util
import json
import os
import socket
import stat
from pathlib import Path

VERIFIER_PATH = "/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py"
SOCKET_PATH = "/run/cst-dev-vps-storage-owner-verifier/verifier.sock"
ALLOWED_UIDS = {1000}
MAX_REQUEST_BYTES = 4096
MAX_RESPONSE_BYTES = 2048


def load_executor(path=VERIFIER_PATH, executor_path="/usr/local/lib/cst-dev-vps-storage/owner-host-executor.py"):
    verifier_spec = importlib.util.spec_from_file_location("owner_host_verifier", path)
    executor_spec = importlib.util.spec_from_file_location("owner_host_executor", executor_path)
    if (verifier_spec is None or verifier_spec.loader is None
            or executor_spec is None or executor_spec.loader is None):
        raise RuntimeError("Owner verifier or executor module unavailable")
    verifier = importlib.util.module_from_spec(verifier_spec)
    executor = importlib.util.module_from_spec(executor_spec)
    verifier_spec.loader.exec_module(verifier)
    executor_spec.loader.exec_module(executor)
    return lambda request: executor.execute_owner_worktree_removal(
        request, verifier.verify_owner_confirmation, verifier.connect_db
    )


def peer_uid(conn):
    if not hasattr(socket, "SO_PEERCRED"):
        raise RuntimeError("SO_PEERCRED required")
    creds = conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12)
    return int.from_bytes(creds[4:8], "little", signed=False)


def response_for_request(raw, uid, execute):
    if not isinstance(raw, bytes) or not raw or len(raw) > MAX_REQUEST_BYTES:
        return {"ok": False, "code": "INVALID_REQUEST", "resourceOperations": 0}
    if uid not in ALLOWED_UIDS:
        return {"ok": False, "code": "PEER_NOT_ALLOWED", "resourceOperations": 0}
    try:
        request = json.loads(raw.decode("utf-8"))
        if not isinstance(request, dict):
            raise ValueError("object required")
        result = execute(request)
        if (result.get("status") != "owner-confirmed-worktree-removed"
                or result.get("deletionEnabled") is not True
                or result.get("resourceOperations") != 1
                or result.get("resourceId") != "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985"):
            raise ValueError("executor returned an unexpected result")
        return {"ok": True, "code": "OWNER_WORKTREE_REMOVED", "result": result}
    except Exception:
        return {"ok": False, "code": "OWNER_VERIFICATION_FAILED", "resourceOperations": 0}


def serve(socket_path=SOCKET_PATH, execute=None):
    path = Path(socket_path)
    parent = path.parent
    pst = parent.lstat()
    if not stat.S_ISDIR(pst.st_mode) or stat.S_ISLNK(pst.st_mode) or pst.st_uid != 0 or stat.S_IMODE(pst.st_mode) != 0o750:
        raise RuntimeError("socket parent custody invalid")
    if path.exists() or path.is_symlink():
        raise RuntimeError("refusing to replace existing socket")
    execute = execute or load_executor()
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        server.bind(str(path))
        os.chown(path, 0, 1000, follow_symlinks=False)
        os.chmod(path, 0o660, follow_symlinks=False)
        server.listen(8)
        while True:
            conn, _ = server.accept()
            with conn:
                try:
                    conn.settimeout(5)
                    uid = peer_uid(conn)
                    raw = conn.recv(MAX_REQUEST_BYTES + 1)
                    response = response_for_request(raw, uid, execute)
                    encoded = (json.dumps(response, separators=(",", ":"), sort_keys=True) + "\n").encode()
                    if len(encoded) > MAX_RESPONSE_BYTES:
                        encoded = b'{"ok":false,"code":"RESPONSE_TOO_LARGE","resourceOperations":0}\n'
                    conn.sendall(encoded)
                except OSError:
                    # A timed-out or disconnected API client must not stop the verifier.
                    continue
    finally:
        server.close()


if __name__ == "__main__":
    serve()
