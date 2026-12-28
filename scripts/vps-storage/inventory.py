#!/usr/bin/env python3
"""Print a DEV-only, read-only inventory; never authorize or perform cleanup."""
import hashlib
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
METADATA_MAX_AGE = timedelta(hours=24)
METADATA_REPO = "Travelintrips/Sport-Center-Admin"
METADATA = AUDIT.parent / "verified-metadata-v1.json"
COMMIT = re.compile(r"[0-9a-f]{40}")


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


def valid_artifact_path(raw):
    if not isinstance(raw, str):
        return False
    path = Path(raw)
    return (len(raw) <= 160 and str(path) == raw and path.parent in ROOTS
            and NAME.fullmatch(path.name) is not None)


def parse_metadata(value, now):
    """Validate a host-generated, informational API match; never grant cleanup."""
    if not isinstance(value, dict) or set(value) != {"version", "source", "repository", "retrievedAt", "rows"}:
        raise ValueError("Invalid metadata envelope")
    if type(value["version"]) is not int or value["version"] != 1 or value["source"] != "github-api" or value["repository"] != METADATA_REPO:
        raise ValueError("Unexpected metadata source")
    retrieved = datetime.fromisoformat(value["retrievedAt"])
    if retrieved.tzinfo is None or not -timedelta(minutes=5) <= now - retrieved <= METADATA_MAX_AGE:
        raise ValueError("Metadata is stale or invalid")
    rows = value["rows"]
    if not isinstance(rows, list) or len(rows) > 3000:
        raise ValueError("Invalid metadata rows")
    result = {}
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"path", "commit", "committedAt", "subject", "pr"}:
            raise ValueError("Invalid metadata row")
        path, commit, date, subject, pr = (row[k] for k in ("path", "commit", "committedAt", "subject", "pr"))
        if not valid_artifact_path(path) or not isinstance(commit, str) or not COMMIT.fullmatch(commit):
            raise ValueError("Invalid metadata identity")
        if not isinstance(date, str) or len(date) > 40 or datetime.fromisoformat(date).tzinfo is None:
            raise ValueError("Invalid commit date")
        if not isinstance(subject, str) or len(subject) > 110 or any(not c.isprintable() for c in subject):
            raise ValueError("Invalid commit subject")
        if pr is not None and (type(pr) is not int or not 0 < pr < 100000000):
            raise ValueError("Invalid PR")
        if path in result:
            raise ValueError("Duplicate metadata entry")
        result[path] = row
    return result


def metadata_index(value, now):
    try:
        return parse_metadata(value, now)
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
        # Optional metadata must not prevent safe size inventory publication.
        return {}


def commit_metadata(path, commit, mapping):
    if not isinstance(commit, str) or not COMMIT.fullmatch(commit):
        return "", "Git: unknown | PR unknown"
    row = mapping.get(str(path))
    if not row or row["commit"] != commit:
        return "", "Git: " + commit[:12] + " | PR unknown"
    detail = "GitHub match: " + commit[:12]
    if row["subject"]:
        detail += " | " + row["subject"]
    detail += " | PR #" + str(row["pr"]) if row["pr"] is not None else " | PR unknown"
    return "Commit: " + row["committedAt"], detail


def resource_fingerprint(category, ident):
    """Bind a preview to an immutable image digest or a stable DEV artifact tree."""
    if category == "docker-images":
        if not isinstance(ident, str) or not SHA.fullmatch(ident):
            raise ValueError("Invalid immutable image identity")
        material = {"version": 1, "category": category, "resourceId": ident}
    elif category == "dev-artifacts":
        if not valid_artifact_path(ident):
            raise ValueError("Invalid artifact identity")
        root = Path(ident)
        try:
            root_stat = root.lstat()
        except FileNotFoundError:
            return None
        if not stat.S_ISDIR(root_stat.st_mode) or stat.S_ISLNK(root_stat.st_mode):
            raise ValueError("Untrusted artifact root")
        device = root_stat.st_dev
        entries = []
        pending = [root]
        while pending:
            directory = pending.pop()
            with os.scandir(directory) as scan:
                children = sorted(scan, key=lambda item: item.name)
            for child in children:
                current = Path(child.path)
                before = child.stat(follow_symlinks=False)
                if before.st_dev != device:
                    raise ValueError("Artifact tree crosses filesystem boundary")
                kind = ("directory" if stat.S_ISDIR(before.st_mode) else
                        "file" if stat.S_ISREG(before.st_mode) else
                        "symlink" if stat.S_ISLNK(before.st_mode) else "special")
                rel = current.relative_to(root).as_posix()
                entry = {"path": rel, "kind": kind, "device": before.st_dev, "inode": before.st_ino,
                    "mode": stat.S_IMODE(before.st_mode), "owner": before.st_uid, "group": before.st_gid,
                    "links": before.st_nlink, "size": before.st_size, "rdev": before.st_rdev,
                    "mtimeNs": before.st_mtime_ns, "ctimeNs": before.st_ctime_ns}
                if kind == "symlink":
                    entry["linkTarget"] = os.readlink(current)
                entries.append(entry)
                after = current.lstat()
                if (before.st_dev, before.st_ino, before.st_mode, before.st_uid, before.st_gid,
                    before.st_nlink, before.st_size, before.st_mtime_ns, before.st_ctime_ns) != (
                    after.st_dev, after.st_ino, after.st_mode, after.st_uid, after.st_gid,
                    after.st_nlink, after.st_size, after.st_mtime_ns, after.st_ctime_ns):
                    raise ValueError("Artifact changed during fingerprint")
                if stat.S_ISDIR(before.st_mode):
                    pending.append(current)
                if len(entries) > 50000:
                    raise ValueError("Artifact tree exceeds fingerprint limit")
        after_root = root.lstat()
        if (root_stat.st_dev, root_stat.st_ino, root_stat.st_mode, root_stat.st_mtime_ns, root_stat.st_ctime_ns) != (
            after_root.st_dev, after_root.st_ino, after_root.st_mode, after_root.st_mtime_ns, after_root.st_ctime_ns):
            raise ValueError("Artifact root changed during fingerprint")
        material = {"version": 1, "category": category, "resourceId": ident,
            "root": {"device": root_stat.st_dev, "inode": root_stat.st_ino,
                     "owner": root_stat.st_uid, "mode": stat.S_IMODE(root_stat.st_mode),
                     "mtimeNs": root_stat.st_mtime_ns, "ctimeNs": root_stat.st_ctime_ns},
            "entries": sorted(entries, key=lambda item: item["path"])}
    else:
        raise ValueError("Unsupported resource category")
    encoded = json.dumps(material, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf8")
    return hashlib.sha256(encoded).hexdigest()


def safe_resource_fingerprint(category, ident, fingerprint=resource_fingerprint):
    try:
        value = fingerprint(category, ident)
    except (OSError, ValueError, TypeError, UnicodeError):
        return None
    return value if isinstance(value, str) and re.fullmatch(r"[a-f0-9]{64}", value) else None


def artifact_items(audit, now, measure=display_size, metadata=None, fingerprint=resource_fingerprint):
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
        if not valid_artifact_path(raw) or path in paths:
            raise ValueError("Artifact outside approved roots or duplicate")
        paths.add(path)
        validated.append((path, row.get("commit")))
    mapping = metadata_index(metadata, now)
    items = []
    for path, commit in validated:
        created, detail = commit_metadata(path, commit, mapping)
        item = {"id": str(path), "name": path.name, "sizeDisplay": measure(path),
                "created": created, "protected": True,
                "reason": "HOLD: deployment and Final ACK unverified | " + detail}
        resource_fp = safe_resource_fingerprint("dev-artifacts", str(path), fingerprint)
        if isinstance(resource_fp, str) and re.fullmatch(r"[a-f0-9]{64}", resource_fp):
            item["resourceFingerprint"] = resource_fp
        items.append(item)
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
    # An allowlisted image may have been removed outside this inventory.
    # Keep a protected, explicit stale row so the publisher can refresh the
    # snapshot instead of failing forever on a missing historical image.
    # This is informational only: it does not authorize any cleanup.
    for ident, ref in allowed.items():
        if ident not in found:
            found[ident] = {
                "id": ident, "name": ref, "sizeDisplay": "Not present",
                "created": "", "protected": True,
                "reason": "STALE: allowlisted image is absent from Docker; verify host state; no deletion authorization",
            }
    return [found[ident] for ident in sorted(found)]


def build_inventory(audit, image_approval, now=None, measure=display_size, list_images=list_docker_images, metadata=None, fingerprint=resource_fingerprint):
    timestamp, artifacts = artifact_items(audit, now or datetime.now(timezone.utc), measure, metadata, fingerprint)
    images = image_items(approved_images(image_approval), list_images)
    for image in images:
        resource_fp = safe_resource_fingerprint("docker-images", image["id"], fingerprint)
        if resource_fp is not None:
            image["resourceFingerprint"] = resource_fp
    return {"generatedAt": timestamp, "readOnly": True, "categories": [
        {"id": "docker-images", "title": "Docker Images (approved DEV only)", "items": images},
        {"id": "dev-artifacts", "title": "DEV Artifacts", "items": artifacts},
    ]}


def main():
    try:
        audit = read_root_json(AUDIT, 2_000_000)
        # Absent approval means no Docker metadata is collected or displayed.
        approval = read_root_json(IMAGE_ALLOWLIST, 500_000) if IMAGE_ALLOWLIST.exists() else {"approvedImages": []}
        try:
            metadata = read_root_json(METADATA, 2_000_000)
        except (OSError, ValueError, TypeError):
            metadata = None
        print(json.dumps(build_inventory(audit, approval, metadata=metadata), ensure_ascii=False))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError):
        # Do not log paths, data contents, image names or credentials on errors.
        raise SystemExit("DEV inventory unavailable; no output published")


if __name__ == "__main__":
    main()
