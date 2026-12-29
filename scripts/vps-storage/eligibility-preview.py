#!/usr/bin/env python3
"""CST-DEV VPS Storage eligibility preview. Strictly read-only; never deletes."""
import argparse
import hashlib
import importlib.util
import json
import os
import re
import stat
import subprocess
from datetime import datetime, timezone
from pathlib import Path

AUDIT = Path("/var/lib/cst-dev-artifact-audit/latest.json")
INVENTORY = Path("/var/lib/cst-dev-vps-storage-published/inventory.json")
ROOTS = (Path("/opt/sc-sixflow-dev-releases"), Path("/opt/sc-corporate-ops-dev-releases"))
SHA256 = re.compile(r"sha256:[0-9a-f]{64}")
_inventory_spec = importlib.util.spec_from_file_location("vps_inventory", Path(__file__).with_name("inventory.py"))
inventory_module = importlib.util.module_from_spec(_inventory_spec)
_inventory_spec.loader.exec_module(inventory_module)


def run_readonly(argv, timeout=30):
    allowed = {
        ("docker", "ps", "-aq", "--no-trunc"),
        ("docker", "inspect"),
    }
    if tuple(argv[:4]) not in allowed and tuple(argv[:2]) != ("docker", "inspect"):
        raise ValueError("Command is not in the read-only Docker allowlist")
    return subprocess.check_output(argv, text=True, timeout=timeout, stderr=subprocess.DEVNULL)


def container_image_references(run=run_readonly):
    ids = [x for x in run(["docker", "ps", "-aq", "--no-trunc"]).splitlines() if re.fullmatch(r"[0-9a-f]{64}", x)]
    if not ids:
        return {}
    rows = json.loads(run(["docker", "inspect", *ids], timeout=45))
    refs = {}
    for row in rows:
        image = row.get("Image")
        if isinstance(image, str) and SHA256.fullmatch(image):
            state = row.get("State") or {}
            name = str(row.get("Name", "")).lstrip("/")[:120]
            refs.setdefault(image, []).append({
                "container": name,
                "state": str(state.get("Status", "unknown"))[:40],
            })
    return refs


def safe_artifact_identity(raw):
    if not isinstance(raw, str) or len(raw) > 240:
        return None
    path = Path(raw)
    if not path.is_absolute() or path.parent not in ROOTS or path.name in ("", ".", ".."):
        return None
    try:
        root = path.parent.lstat()
        item = path.lstat()
    except OSError:
        return None
    if (not stat.S_ISDIR(root.st_mode) or root.st_uid != 0 or
            not stat.S_ISDIR(item.st_mode) or item.st_uid != 0 or
            stat.S_ISLNK(item.st_mode) or item.st_dev != root.st_dev):
        return None
    return {
        "path": str(path),
        "device": item.st_dev,
        "inode": item.st_ino,
        "owner": item.st_uid,
        "mode": stat.S_IMODE(item.st_mode),
    }


def build_preview(inventory, audit, container_refs, now=None, fingerprint=None):
    now = now or datetime.now(timezone.utc)
    if not isinstance(inventory, dict) or inventory.get("readOnly") is not True:
        raise ValueError("Trusted read-only inventory required")
    generated = datetime.fromisoformat(inventory["generatedAt"])
    if generated.tzinfo is None or (now - generated).total_seconds() > 3 * 3600 or (now-generated).total_seconds() < -300:
        raise ValueError("Inventory is stale or future-dated")
    if not isinstance(audit, dict) or audit.get("mode") != "audit-only" or not isinstance(audit.get("rows"), list):
        raise ValueError("Trusted audit snapshot required")
    audit_time = datetime.fromisoformat(audit["time"])
    if audit_time.tzinfo is None or (now-audit_time).total_seconds() > 3 * 3600 or (now-audit_time).total_seconds() < -300:
        raise ValueError("Audit snapshot is stale or future-dated")

    audit_by_path = {r.get("path"): r for r in audit["rows"] if isinstance(r, dict)}
    fingerprint = fingerprint or inventory_module.safe_resource_fingerprint
    items = []
    for category in inventory.get("categories", []):
        for item in category.get("items", []):
            ident = item.get("id")
            blockers = ["independent one-use deletion permit not provisioned"]
            stored_fingerprint = item.get("resourceFingerprint")
            current_fingerprint = fingerprint(category.get("id"), ident)
            if not isinstance(stored_fingerprint, str) or not re.fullmatch(r"[a-f0-9]{64}", stored_fingerprint):
                blockers.append("resource fingerprint unavailable; refresh trusted inventory")
            elif not isinstance(current_fingerprint, str) or not re.fullmatch(r"[a-f0-9]{64}", current_fingerprint):
                blockers.append("current resource identity unavailable; retain HOLD")
            elif current_fingerprint != stored_fingerprint:
                blockers.append("resource changed since inventory snapshot; refresh preview")
            row = {"category": category.get("id"), "id": ident, "name": item.get("name"),
                   "resourceFingerprint": stored_fingerprint if isinstance(stored_fingerprint, str) and re.fullmatch(r"[a-f0-9]{64}", stored_fingerprint) else None,
                   "eligibleForDeletion": False, "protected": True, "blockers": blockers}
            if category.get("id") == "docker-images":
                if not isinstance(ident, str) or not SHA256.fullmatch(ident):
                    blockers.append("invalid immutable image identity")
                elif container_refs.get(ident):
                    blockers.append("referenced by container(s): " + ", ".join(x["container"] for x in container_refs[ident]))
                if "rollback" in str(item.get("reason", "")).lower() or "HOLD" in str(item.get("reason", "")):
                    blockers.append("active or retained release/rollback protection")
                if "STALE" in str(item.get("reason", "")):
                    blockers.append("image absent or tag changed; stale inventory is not a deletion candidate")
            elif category.get("id") == "dev-artifacts":
                audit_row = audit_by_path.get(ident)
                identity = safe_artifact_identity(ident)
                if identity is None:
                    blockers.append("artifact path identity or root custody could not be verified")
                if audit_row is None or audit_row.get("decision") != "HOLD_UNVERIFIED" or audit_row.get("delete_authorized") is not False:
                    blockers.append("audit decision does not provide a valid non-authorizing artifact record")
                else:
                    blockers.append("deployment/Final ACK and retained manifest references not independently cleared")
            else:
                blockers.append("unsupported resource category")
            items.append(row)
    snapshot = {"sourceGeneratedAt": generated.isoformat(), "items": items}
    preview_digest = hashlib.sha256(json.dumps(snapshot, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf8")).hexdigest()
    return {
        "generatedAt": now.isoformat(),
        "sourceGeneratedAt": generated.isoformat(),
        "previewDigest": preview_digest,
        "readOnly": True,
        "destructiveOperations": 0,
        "eligibleCount": 0,
        "items": items,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory", type=Path, default=INVENTORY)
    parser.add_argument("--audit", type=Path, default=AUDIT)
    args = parser.parse_args()
    expected_modes = {args.inventory: 0o640, args.audit: 0o600}
    for path, expected_mode in expected_modes.items():
        st = path.lstat()
        if (not stat.S_ISREG(st.st_mode) or st.st_uid != 0 or
                st.st_nlink != 1 or stat.S_IMODE(st.st_mode) != expected_mode):
            raise SystemExit("Trusted root-owned input required")
    inventory = json.loads(args.inventory.read_text())
    audit = json.loads(args.audit.read_text())
    refs = container_image_references()
    print(json.dumps(build_preview(inventory, audit, refs), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
