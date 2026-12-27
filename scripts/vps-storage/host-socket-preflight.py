#!/usr/bin/env python3
"""Status-only Unix socket preflight for VPS Storage. No mutation capabilities."""
import json
import os
import socket
import stat
import struct
from pathlib import Path

MAX_REQUEST = 1024
EXPECTED_REQUEST = {"op": "status", "protocol": 1}


def peer_credentials(conn):
    raw = conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
    return struct.unpack("3i", raw)


def response_for(request, peer, allowed_uids, authority_config):
    pid, uid, gid = peer
    if uid not in allowed_uids:
        return {"ok": False, "code": "PEER_NOT_ALLOWED"}
    if not isinstance(request, dict) or request != EXPECTED_REQUEST:
        return {"ok": False, "code": "INVALID_REQUEST"}
    # A public key is accepted only from a separately provisioned root-owned
    # configuration. This preflight deliberately does not load or trust keys.
    if not authority_config:
        return {"ok": False, "code": "AUTHORITY_NOT_PROVISIONED",
                "environment": "CST-DEV", "destructiveOperations": 0}
    return {"ok": False, "code": "VERIFIER_NOT_INSTALLED",
            "environment": "CST-DEV", "destructiveOperations": 0}


def response_for_bytes(data, peer, allowed_uids, authority_config=False):
    if not isinstance(data, bytes) or len(data) > MAX_REQUEST:
        return {"ok": False, "code": "REQUEST_TOO_LARGE"}
    try:
        request = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        request = None
    return response_for(request, peer, allowed_uids, authority_config)


def serve_once(sock, allowed_uids, authority_config=False):
    conn, _ = sock.accept()
    with conn:
        peer = peer_credentials(conn)
        data = conn.recv(MAX_REQUEST + 1)
        result = response_for_bytes(data, peer, allowed_uids, authority_config)
        conn.sendall(json.dumps(result, separators=(",", ":")).encode("utf-8"))


def validate_socket_path(path):
    p = Path(path)
    parent = p.parent
    st = parent.lstat()
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != 0 or stat.S_IMODE(st.st_mode) != 0o750:
        raise ValueError("socket parent must be root-owned mode 0750")
    if p.exists() or p.is_symlink():
        raise ValueError("socket path already exists")
    return p


if __name__ == "__main__":
    raise SystemExit("This source-only preflight requires an explicitly provisioned socket unit; it is not self-starting.")
