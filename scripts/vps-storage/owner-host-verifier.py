#!/usr/bin/env python3
"""Read-only verifier for a Google-authenticated CST-DEV Owner confirmation.

This module verifies a consumed nonce and the live resource fingerprint. It
performs NO filesystem, Docker, service, database, or other resource mutation.
It is a prerequisite for a separately reviewed host executor.
"""
import hashlib
import importlib.util
import json
import os
import stat
from datetime import datetime, timezone
from pathlib import Path

DSN_FILE = "/etc/ai-task/dev-storage/runtime/reader.dsn"
CA_FILE = "/etc/ai-task/dev-storage/runtime/reader-ca.pem"
INVENTORY_FILE = "/var/lib/cst-dev-vps-storage-published/inventory.json"
PILOT_TARGET = "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985"
PILOT_COMMIT = "4147c09e42c02527524deb272fe9d937b1f32dc3"
PILOT_PR = 929
REQUEST_KEYS = {
    "environment", "category", "resourceId", "resourceFingerprint",
    "inventoryGeneratedAt", "previewDigest", "permitId", "nonce", "identityCompany",
}


def _canonical(value):
    if value is None or isinstance(value, (str, int, float, bool)):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, list):
        return "[" + ",".join(_canonical(item) for item in value) + "]"
    if isinstance(value, dict):
        return "{" + ",".join(
            json.dumps(key, ensure_ascii=False) + ":" + _canonical(value[key])
            for key in sorted(value)
        ) + "}"
    raise ValueError("unsupported canonical JSON value")


def preview_digest(inventory, category, resource_id, fingerprint):
    snapshot = {
        "version": 1,
        "environment": "CST-DEV",
        "generatedAt": inventory["generatedAt"],
        "category": category,
        "resourceId": resource_id,
        "resourceFingerprint": fingerprint,
    }
    return hashlib.sha256(_canonical(snapshot).encode("utf-8")).hexdigest()


def _read_root_file(path, expected_uid=0, allowed_modes=(0o400, 0o440, 0o600, 0o640), limit=2_000_000):
    path = Path(path)
    before = path.lstat()
    if (not stat.S_ISREG(before.st_mode) or stat.S_ISLNK(before.st_mode)
            or before.st_uid != expected_uid or before.st_nlink != 1
            or stat.S_IMODE(before.st_mode) not in allowed_modes or before.st_size > limit):
        raise ValueError("host file custody invalid")
    fd = os.open(str(path), os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
    try:
        current = os.fstat(fd)
        if (current.st_ino, current.st_dev, current.st_uid, current.st_nlink) != (
                before.st_ino, before.st_dev, expected_uid, 1):
            raise ValueError("host file changed during open")
        data = os.read(fd, limit + 1)
        if len(data) > limit:
            raise ValueError("host file too large")
        return data
    finally:
        os.close(fd)


def _resource_fingerprint(category, resource_id, inventory_module):
    spec = importlib.util.spec_from_file_location("vps_storage_inventory", inventory_module)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.resource_fingerprint(category, resource_id)


def verify_owner_confirmation(request, connect_db, *, now=None,
                              dsn_file=DSN_FILE, ca_file=CA_FILE,
                              inventory_file=INVENTORY_FILE,
                              inventory_module="/usr/local/lib/cst-dev-vps-storage/inventory.py",
                              fingerprint_fn=None, expected_uid=0):
    if not isinstance(request, dict) or set(request) != REQUEST_KEYS:
        raise ValueError("confirmation request schema invalid")
    if (request["environment"] != "CST-DEV" or request["category"] != "dev-artifacts"
            or request["resourceId"] != PILOT_TARGET):
        raise ValueError("confirmation scope is not the exact DEV pilot")
    for key in ("resourceFingerprint", "previewDigest"):
        value = request[key]
        if not isinstance(value, str) or len(value) != 64 or any(c not in "0123456789abcdef" for c in value):
            raise ValueError("confirmation digest invalid")
    for key in ("permitId", "nonce"):
        value = request[key]
        if not isinstance(value, str) or len(value) != 36:
            raise ValueError("confirmation identifier invalid")
    company = request["identityCompany"]
    if not isinstance(company, str) or (company != "@NULL@" and not company.isdigit()):
        raise ValueError("Owner company scope invalid")
    now = now or datetime.now(timezone.utc)

    inventory = json.loads(_read_root_file(inventory_file, expected_uid=expected_uid).decode("utf-8"))
    generated = datetime.fromisoformat(inventory["generatedAt"].replace("Z", "+00:00"))
    if (inventory.get("readOnly") is not True or request["inventoryGeneratedAt"] != inventory["generatedAt"]
            or generated.tzinfo is None or (now - generated).total_seconds() > 3 * 60 * 60
            or (generated - now).total_seconds() > 300):
        raise ValueError("inventory snapshot changed or expired")
    items = [
        item for category in inventory.get("categories", []) if category.get("id") == "dev-artifacts"
        for item in category.get("items", []) if item.get("id") == PILOT_TARGET
    ]
    if len(items) != 1 or items[0].get("protected") is not True:
        raise ValueError("pilot target is not uniquely protected in current inventory")
    live_fp = (fingerprint_fn or (lambda c, p: _resource_fingerprint(c, p, inventory_module)))(
        "dev-artifacts", PILOT_TARGET
    )
    if live_fp != request["resourceFingerprint"] or items[0].get("resourceFingerprint") != live_fp:
        raise ValueError("live resource fingerprint changed")
    digest = preview_digest(inventory, "dev-artifacts", PILOT_TARGET, live_fp)
    if digest != request["previewDigest"]:
        raise ValueError("Owner preview digest mismatch")

    dsn = _read_root_file(dsn_file, expected_uid=expected_uid, allowed_modes=(0o400, 0o440, 0o600, 0o640), limit=2048).decode().strip()
    ca = _read_root_file(ca_file, expected_uid=expected_uid, allowed_modes=(0o400, 0o440, 0o600, 0o640), limit=65536)
    conn = connect_db(dsn, ca.decode("utf-8"))
    try:
        with conn.cursor() as cur:
            cur.execute("BEGIN READ ONLY")
            cur.execute(
                "SELECT permit_id::text, nonce::text, environment, preview_digest, "
                "resource_fingerprint, requester_subject, approver_subject, issued_at, "
                "expires_at, consumed_at "
                "FROM vps_storage_private.deletion_permit_nonces "
                "WHERE permit_id = %s::uuid AND nonce = %s::uuid "
                "AND environment = 'CST-DEV' AND preview_digest = %s "
                "AND resource_fingerprint = %s AND consumed_at IS NOT NULL "
                "AND issued_at <= clock_timestamp() AND expires_at > clock_timestamp() "
                "AND expires_at <= issued_at + interval '5 minutes'",
                (request["permitId"], request["nonce"], request["previewDigest"], request["resourceFingerprint"]),
            )
            nonce_row = cur.fetchone()
            if not nonce_row:
                raise ValueError("no matching consumed CST-DEV Owner confirmation")
            (permit_id, nonce, environment, db_digest, db_fingerprint, requester, approver,
             issued, expires, consumed) = nonce_row
            if not requester.startswith("vps-storage-panel:"):
                raise ValueError("Owner requester subject invalid")
            user_id = requester.split(":", 1)[1]
            if not user_id or not approver:
                raise ValueError("Owner identity claim missing")
            cur.execute(
                "SELECT set_config('ai_task_vps.identity_id', %s, true), "
                "set_config('ai_task_vps.identity_email', %s, true), "
                "set_config('ai_task_vps.identity_company', %s, true)",
                (user_id, approver, company),
            )
            cur.execute(
                "SELECT id::text, lower(btrim(email)), role, is_active, status, "
                "COALESCE(company_id::text, '@NULL@') "
                "FROM public.users WHERE id = %s::text AND lower(btrim(email)) = %s "
                "AND role = 'super_admin' AND is_active IS TRUE AND status = 'active' "
                "AND COALESCE(company_id::text, '@NULL@') = %s LIMIT 1",
                (user_id, approver, company),
            )
            user_row = cur.fetchone()
            cur.execute("ROLLBACK")
        if not user_row:
            raise ValueError("no matching active Google Super Admin identity")
        user_id_db, email, role, active, status, company_db = user_row
        if (permit_id != request["permitId"] or nonce != request["nonce"]
                or environment != "CST-DEV" or db_digest != digest or db_fingerprint != live_fp
                or requester != "vps-storage-panel:" + user_id_db or user_id != user_id_db
                or approver != email or company_db != company
                or role != "super_admin" or active is not True or status != "active"
                or issued > now or expires <= now or consumed is None):
            raise ValueError("Owner identity or consumed permit mismatch")
        return {
            "status": "verified-noop-only",
            "environment": "CST-DEV",
            "owner": email,
            "permitId": permit_id,
            "resourceId": PILOT_TARGET,
            "resourceFingerprint": live_fp,
            "sourcePR": PILOT_PR,
            "sourceCommit": PILOT_COMMIT,
            "resourceOperations": 0,
            "deletionEnabled": False,
        }
    finally:
        conn.close()


def connect_db(dsn, ca):
    import psycopg
    return psycopg.connect(
        dsn, sslmode="verify-full", sslrootcert=CA_FILE,
        connect_timeout=5, options="-c default_transaction_read_only=on -c statement_timeout=5000",
        application_name="cst-dev-vps-storage-owner-verifier",
    )
