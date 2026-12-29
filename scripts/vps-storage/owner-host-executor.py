#!/usr/bin/env python3
"""DEV-only Owner-confirmed VPS artifact executor. Not installed or enabled by this PR."""
import fcntl
import hashlib
import importlib.util
import json
import os
import pwd
import shutil
import socket
import stat
import subprocess
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

SOCKET_PATH = "/run/cst-dev-vps-storage-executor/executor.sock"
RECEIPT_DIR = Path("/var/lib/cst-dev-vps-storage-executor/receipts")
STATE_DIR = Path("/var/lib/cst-dev-vps-storage-executor/consumed")
QUARANTINE_NAME = ".cst-vps-storage-quarantine"
INVENTORY_MODULE = "/usr/local/lib/cst-dev-vps-storage/inventory.py"
DSN_FILE = "/etc/ai-task/dev-storage/runtime/reader.dsn"
CA_FILE = "/etc/ai-task/dev-storage/runtime/reader-ca.pem"
ALLOWED_UIDS = {1000}
MAX_REQUEST = 4096
PILOT_TARGET = "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985"
PILOT_CATEGORY = "dev-artifacts"
PILOT_COMMIT = "4147c09e42c02527524deb272fe9d937b1f32dc3"
PILOT_PR = 929


def _load_fingerprint():
    spec = importlib.util.spec_from_file_location("vps_storage_inventory", INVENTORY_MODULE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.resource_fingerprint


def _read_json(path, limit=16384):
    p = Path(path)
    before = p.lstat()
    if not stat.S_ISREG(before.st_mode) or stat.S_ISLNK(before.st_mode) or before.st_uid != 0 or before.st_nlink != 1:
        raise ValueError("credential custody invalid")
    fd = os.open(str(p), os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
    try:
        current = os.fstat(fd)
        if (current.st_ino, current.st_dev, current.st_uid, current.st_nlink) != (before.st_ino, before.st_dev, 0, 1):
            raise ValueError("credential changed during open")
        data = os.read(fd, limit + 1)
        if len(data) > limit:
            raise ValueError("credential too large")
        return data
    finally:
        os.close(fd)


def _verify_consumed_owner_permit(request, connect_db, now=None):
    now = now or datetime.now(timezone.utc)
    dsn = _read_json(DSN_FILE, 2048).decode("utf-8").strip()
    ca = Path(CA_FILE)
    ca_stat = ca.lstat()
    if not stat.S_ISREG(ca_stat.st_mode) or stat.S_ISLNK(ca_stat.st_mode) or ca_stat.st_uid != 0:
        raise ValueError("database CA custody invalid")
    conn = connect_db(dsn, str(ca))
    try:
        with conn.cursor() as cur:
            cur.execute("BEGIN READ ONLY")
            cur.execute(
                "SELECT n.permit_id::text, n.nonce::text, n.environment, n.preview_digest, "
                "n.resource_fingerprint, n.requester_subject, n.approver_subject, "
                "n.issued_at, n.expires_at, n.consumed_at, u.id::text, lower(btrim(u.email)), "
                "u.role, u.is_active, u.status "
                "FROM vps_storage_private.deletion_permit_nonces n "
                "JOIN public.users u ON u.id::text = split_part(n.requester_subject, ':', 2) "
                "WHERE n.permit_id = %s::uuid AND n.nonce = %s::uuid "
                "AND n.environment = 'CST-DEV' AND n.preview_digest = %s "
                "AND n.resource_fingerprint = %s "
                "AND n.requester_subject = 'vps-storage-panel:' || u.id::text "
                "AND n.approver_subject = lower(btrim(u.email)) "
                "AND u.role = 'super_admin' AND u.is_active IS TRUE AND u.status = 'active' "
                "AND n.consumed_at IS NOT NULL AND n.issued_at <= clock_timestamp() "
                "AND n.expires_at > clock_timestamp() AND n.expires_at <= n.issued_at + interval '5 minutes'",
                (request["permitId"], request["nonce"], request["previewDigest"], request["resourceFingerprint"]),
            )
            row = cur.fetchone()
            cur.execute("ROLLBACK")
        if not row:
            raise ValueError("no matching consumed active Owner confirmation")
        (permit_id, nonce, environment, preview_digest, fingerprint, requester, approver,
         issued, expires, consumed, user_id, email, role, active, status) = row
        if (permit_id != request["permitId"] or nonce != request["nonce"] or environment != "CST-DEV"
                or preview_digest != request["previewDigest"] or fingerprint != request["resourceFingerprint"]
                or requester != "vps-storage-panel:" + user_id or approver != email
                or role != "super_admin" or active is not True or status != "active"
                or issued > now or expires <= now or consumed is None):
            raise ValueError("Owner confirmation scope mismatch")
        return {"permitId": permit_id, "nonce": nonce, "owner": email, "userId": user_id,
                "issuedAt": issued.isoformat(), "expiresAt": expires.isoformat()}
    finally:
        conn.close()


def _path_referenced(path):
    needle = str(path)
    for root in (Path("/etc/systemd/system"), Path("/etc/cron.d"), Path("/etc/ai-task")):
        if not root.exists():
            continue
        for base, dirs, files in os.walk(root):
            dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", "cache")]
            for name in files:
                candidate = Path(base) / name
                try:
                    st = candidate.lstat()
                    if not stat.S_ISREG(st.st_mode) or st.st_size > 2_000_000:
                        continue
                    if needle in candidate.read_text(errors="ignore"):
                        return True
                except (OSError, UnicodeError):
                    continue
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            if os.readlink(entry / "cwd") == needle:
                return True
            if os.readlink(entry / "exe") == needle:
                return True
            for fd in (entry / "fd").iterdir():
                try:
                    target = os.readlink(fd)
                    if target == needle or target.startswith(needle + "/"):
                        return True
                except OSError:
                    pass
        except OSError:
            pass
    return False


def _validate_tree(path):
    root = path.lstat()
    if not stat.S_ISDIR(root.st_mode) or stat.S_ISLNK(root.st_mode) or root.st_uid != 0 or root.st_nlink < 2:
        raise ValueError("target root is not an owned real directory")
    if root.st_dev != path.parent.stat().st_dev:
        raise ValueError("target root crosses filesystem")
    pending = [path]
    count = 0
    while pending:
        directory = pending.pop()
        with os.scandir(directory) as entries:
            for item in entries:
                st = item.stat(follow_symlinks=False)
                if st.st_dev != root.st_dev:
                    raise ValueError("target tree crosses filesystem")
                if stat.S_ISLNK(st.st_mode) or not (stat.S_ISDIR(st.st_mode) or stat.S_ISREG(st.st_mode)):
                    raise ValueError("symlink or special file in target")
                if stat.S_ISREG(st.st_mode) and st.st_nlink != 1:
                    raise ValueError("hard-linked file in target")
                if st.st_uid != 0:
                    raise ValueError("unexpected target ownership")
                if stat.S_ISDIR(st.st_mode):
                    pending.append(Path(item.path))
                count += 1
                if count > 50000:
                    raise ValueError("target tree exceeds entry limit")
    return {"device": root.st_dev, "inode": root.st_ino, "entries": count,
            "mode": stat.S_IMODE(root.st_mode), "owner": root.st_uid}


def _durable_receipt(directory, payload):
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    st = directory.lstat()
    if not stat.S_ISDIR(st.st_mode) or stat.S_ISLNK(st.st_mode) or st.st_uid != 0 or stat.S_IMODE(st.st_mode) != 0o700:
        raise ValueError("receipt directory custody invalid")
    name = str(uuid.uuid4()) + ".json"
    target = directory / name
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        data = (json.dumps(payload, sort_keys=True, separators=(",", ":")) + "\n").encode()
        os.write(fd, data)
        os.fsync(fd)
    finally:
        os.close(fd)
    dfd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(dfd)
    finally:
        os.close(dfd)
    return name


def execute(request, connect_db, target=PILOT_TARGET, fingerprint_fn=None, now=None):
    now = now or datetime.now(timezone.utc)
    if set(request) != {"operation", "environment", "category", "resourceId", "resourceFingerprint",
                       "inventoryGeneratedAt", "previewDigest", "permitId", "nonce"}:
        raise ValueError("request schema invalid")
    if (request["operation"] != "delete" or request["environment"] != "CST-DEV"
            or request["category"] != PILOT_CATEGORY or request["resourceId"] != PILOT_TARGET
            or target != PILOT_TARGET):
        raise ValueError("only the exact pre-cleared CST-DEV pilot target is allowed")
    for key in ("resourceFingerprint", "previewDigest"):
        if not isinstance(request[key], str) or len(request[key]) != 64 or any(c not in "0123456789abcdef" for c in request[key]):
            raise ValueError("invalid digest")
    owner = _verify_consumed_owner_permit(request, connect_db, now)
    path = Path(PILOT_TARGET)
    if path.parent != Path("/opt/sc-sixflow-dev-releases") or path.is_symlink() or not path.exists():
        raise ValueError("pilot target unavailable")
    if _path_referenced(path):
        raise ValueError("pilot target is referenced by a service, config, or process")
    current_fp = (fingerprint_fn or _load_fingerprint())(PILOT_CATEGORY, str(path))
    if current_fp != request["resourceFingerprint"]:
        raise ValueError("resource fingerprint changed")
    tree = _validate_tree(path)
    STATE_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    state_stat = STATE_DIR.lstat()
    if not stat.S_ISDIR(state_stat.st_mode) or stat.S_ISLNK(state_stat.st_mode) or state_stat.st_uid != 0 or stat.S_IMODE(state_stat.st_mode) != 0o700:
        raise ValueError("execution state custody invalid")
    lock_path = STATE_DIR / ".lock"
    lock_fd = os.open(lock_path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(lock_fd, fcntl.LOCK_EX)
        marker = STATE_DIR / (request["permitId"] + ".used")
        marker_fd = os.open(marker, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        os.write(marker_fd, (request["nonce"] + "\n").encode())
        os.fsync(marker_fd)
        os.close(marker_fd)
        intent = {"version": 1, "phase": "intent", "environment": "CST-DEV", "operation": "delete",
                  "resourceId": str(path), "resourceFingerprint": current_fp, "previewDigest": request["previewDigest"],
                  "permitId": request["permitId"], "nonce": request["nonce"], "owner": owner["owner"],
                  "sourcePR": PILOT_PR, "sourceCommit": PILOT_COMMIT, "tree": tree,
                  "timestamp": datetime.now(timezone.utc).isoformat(), "resourceOperations": 0}
        intent_id = _durable_receipt(RECEIPT_DIR, intent)
        quarantine = path.parent / QUARANTINE_NAME
        quarantine.mkdir(mode=0o700, exist_ok=True)
        qst = quarantine.lstat()
        if not stat.S_ISDIR(qst.st_mode) or stat.S_ISLNK(qst.st_mode) or qst.st_uid != 0 or stat.S_IMODE(qst.st_mode) != 0o700:
            raise ValueError("quarantine custody invalid")
        destination = quarantine / request["permitId"]
        if destination.exists() or destination.is_symlink():
            raise ValueError("quarantine destination already exists")
        before = path.lstat()
        os.rename(path, destination)
        moved = destination.lstat()
        if (before.st_dev, before.st_ino) != (moved.st_dev, moved.st_ino):
            os.rename(destination, path)
            raise ValueError("target identity changed during quarantine")
        try:
            if (fingerprint_fn or _load_fingerprint())(PILOT_CATEGORY, str(destination)) != current_fp:
                raise ValueError("quarantined target fingerprint changed")
            shutil.rmtree(destination)
        except Exception:
            if destination.exists() and not path.exists():
                os.rename(destination, path)
            raise
        complete = dict(intent, phase="complete", resourceOperations=1,
                        result="DELETED", completedAt=datetime.now(timezone.utc).isoformat(),
                        intentReceipt=intent_id)
        completion_id = _durable_receipt(RECEIPT_DIR, complete)
        return {"status": "deleted", "resourceOperations": 1, "intentReceipt": intent_id,
                "completionReceipt": completion_id, "resourceId": str(path)}
    finally:
        os.close(lock_fd)


def _connect_db(dsn, ca_file):
    import psycopg
    return psycopg.connect(dsn, sslmode="verify-full", sslrootcert=ca_file,
                           connect_timeout=5, options="-c default_transaction_read_only=on -c statement_timeout=5000",
                           application_name="cst-dev-vps-storage-host-executor")


def _peer_uid(conn):
    if not hasattr(socket, "SO_PEERCRED"):
        raise RuntimeError("SO_PEERCRED unavailable")
    creds = conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12)
    return int.from_bytes(creds[4:8], "little", signed=False)


def serve(socket_path=SOCKET_PATH):
    parent = Path(socket_path).parent
    pst = parent.lstat()
    if not stat.S_ISDIR(pst.st_mode) or stat.S_ISLNK(pst.st_mode) or pst.st_uid != 0 or stat.S_IMODE(pst.st_mode) != 0o750:
        raise RuntimeError("socket parent custody invalid")
    if Path(socket_path).exists() or Path(socket_path).is_symlink():
        raise RuntimeError("refusing to replace existing socket")
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(socket_path)
    os.chown(socket_path, 0, 1000, follow_symlinks=False)
    os.chmod(socket_path, 0o660, follow_symlinks=False)
    server.listen(4)
    try:
        while True:
            conn, _ = server.accept()
            with conn:
                try:
                    if _peer_uid(conn) not in ALLOWED_UIDS:
                        raise PermissionError("peer UID denied")
                    raw = conn.recv(MAX_REQUEST + 1)
                    if not raw or len(raw) > MAX_REQUEST:
                        raise ValueError("request size invalid")
                    request = json.loads(raw.decode("utf-8"))
                    result = execute(request, _connect_db)
                    response = {"ok": True, "result": result}
                except Exception:
                    response = {"ok": False, "error": "Owner-confirmed DEV operation refused"}
                conn.sendall((json.dumps(response, separators=(",", ":")) + "\n").encode())
    finally:
        server.close()


if __name__ == "__main__":
    serve()
