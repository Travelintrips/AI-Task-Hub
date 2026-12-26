#!/usr/bin/env python3
"""Print a DEV-only, read-only inventory; never authorize or perform cleanup."""
import json
import os
import re
import stat
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

AUDIT = Path("/var/lib/cst-dev-artifact-audit/latest.json")
IMAGE_ALLOWLIST = Path("/etc/ai-task/dev-storage/vps-storage-dev-image-allowlist.json")
ROOTS = {Path("/opt/sc-sixflow-dev-releases"), Path("/opt/sc-corporate-ops-dev-releases")}
SHA = re.compile(r"sha256:[0-9a-f]{64}")
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,159}")
MAX_AGE = timedelta(hours=3)


def read_root_json(path, limit):
    # Refuse symlinks, nonregular files, overbroad custody, and oversized input.
    parent = path.parent.lstat()
    if not stat.S_ISDIR(parent.st_mode) or parent.st_uid != 0 or stat.S_IMODE(parent.st_mode) != 0o700:
        raise ValueError("Untrusted inventory directory")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        meta = os.fstat(f.fileno())
        if not stat.S_ISREG(meta.st_mode) or meta.st_uid != 0 or stat.S_IMODE(meta.st_mode) != 0o600 or meta.st_size > limit:
            raise ValueError("Untrusted inventory source")
        raw = f.read(limit + 1)
        if len(raw) > limit:
            raise ValueError("Inventory source exceeds limit")
        return json.loads(raw)


def display_size(path):
    """Use allocated bytes; don't follow symlinks or cross a filesystem."""
    try:
        if path.resolve(strict=True) != path or not path.is_dir() or path.stat().st_dev != path.parent.stat().st_dev:
            return "Not measured"
        result = subprocess.check_output(
            ["du", "-s", "-x", "-B1", "--", str(path)],
            text=True, timeout=12, stderr=subprocess.DEVNULL,
        )
        size = int(result.split("\t", 1)[0])
        if size < 0:
            return "Not measured"
        for unit in ("B", "KiB", "MiB", "GiB", "TiB"):
            if size < 1024 or unit == "TiB":
                return f"{size:.1f} {unit}" if unit != "B" else f"{size} B"
            size /= 1024
    except (OSError, subprocess.SubprocessError, ValueError):
        return "Not measured"


def artifact_items(audit, now, measure=display_size):
    if not isinstance(audit, dict) or audit.get("mode") != "audit-only":
        raise ValueError("Audit-only input required")
    timestamp = datetime.fromisoformat(audit["time"])
    if timestamp.tzinfo is None or not -timedelta(minutes=5) <= now - timestamp <= MAX_AGE:
        raise ValueError("Inventory audit is stale or invalid")
    rows = audit.get("rows")
    if not isinstance(rows, list) or len(rows) > 3000:
        raise ValueError("Invalid audit rows")
    paths = set()
    validated = []
    for row in rows:
        if not isinstance(row, dict) or row.get("delete_authorized") is not False or row.get("decision") != "HOLD_UNVERIFIED":
            raise ValueError("Unexpected audit decision; refuse publication")
        raw = row.get("path")
        if not isinstance(raw, str):
            raise ValueError("Invalid artifact path")
        path = Path(raw)
        if len(raw) > 160 or str(path) != raw or path.parent not in ROOTS or not NAME.fullmatch(path.name) or path in paths:
            raise ValueError("Artifact outside approved roots or duplicate")
        paths.add(path)
        validated.append(path)
    items = [{
        "id": str(path), "name": path.name, "sizeDisplay": measure(path),
        "created": "", "protected": True,
        "reason": "HOLD: deployment and Final ACK unverified",
    } for path in validated]
    return timestamp.isoformat(), items


def approved_images(value):
    if not isinstance(value, dict) or set(value) != {"approvedImages"} or not isinstance(value["approvedImages"], list) or len(value["approvedImages"]) > 3000:
        raise ValueError("Invalid DEV image allowlist")
    allowed = {}
    for item in value["approvedImages"]:
        if not isinstance(item, dict) or set(item) != {"id", "reference"}:
            raise ValueError("Invalid DEV image entry")
        ident, ref = item["id"], item["reference"]
        if not isinstance(ident, str) or not SHA.fullmatch(ident) or not isinstance(ref, str) or not ref or len(ref) > 240 or any(ord(c) < 32 for c in ref) or ident in allowed:
            raise ValueError("Invalid or duplicate exact image approval")
        allowed[ident] = ref
    return allowed


def list_docker_images():
    # No container inspection payload, environment variables, or Docker writes.
    raw = subprocess.check_output(
        ["docker", "image", "ls", "-a", "--no-trunc", "--format", "{{json .}}"],
        text=True, timeout=45, stderr=subprocess.DEVNULL,
    )
    return [json.loads(line) for line in raw.splitlines() if line.strip()]


def image_items(allowed, list_images=list_docker_images):
    if not allowed:
        return []
    found = {}
    for row in list_images():
        ident = row.get("ID")
        if ident not in allowed:
            continue
        ref = str(row.get("Repository", "<none>")) + ":" + str(row.get("Tag", "<none>"))
        if ref != allowed[ident]:
            continue
        if ident in found:
            raise ValueError("Duplicate approved image metadata")
        found[ident] = {
            "id": ident, "name": ref, "sizeDisplay": str(row.get("Size", ""))[:60],
            "created": str(row.get("CreatedAt", ""))[:100], "protected": True,
            "reason": "HOLD: independent reference, rollback and release checks required",
        }
    if set(found) != set(allowed):
        raise ValueError("Approved exact DEV image missing or tag changed")
    return [found[ident] for ident in sorted(found)]


def build_inventory(audit, image_approval, now=None, measure=display_size, list_images=list_docker_images):
    timestamp, artifacts = artifact_items(audit, now or datetime.now(timezone.utc), measure)
    images = image_items(approved_images(image_approval), list_images)
    return {"generatedAt": timestamp, "readOnly": True, "categories": [
        {"id": "docker-images", "title": "Docker Images (approved DEV only)", "items": images},
        {"id": "dev-artifacts", "title": "DEV Artifacts", "items": artifacts},
    ]}


def main():
    try:
        audit = read_root_json(AUDIT, 2_000_000)
        # Absent approval means no Docker metadata is collected or displayed.
        approval = read_root_json(IMAGE_ALLOWLIST, 500_000) if IMAGE_ALLOWLIST.exists() else {"approvedImages": []}
        print(json.dumps(build_inventory(audit, approval), ensure_ascii=False))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError):
        # Do not log paths, data contents, image names or credentials on errors.
        raise SystemExit("DEV inventory unavailable; no output published")


if __name__ == "__main__":
    main()
