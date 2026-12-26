#!/usr/bin/env python3
"""DEV-only publisher proposal. No installation, deployment or cleanup."""
import hmac
import importlib.util
import json
import os
import re
import secrets
import stat
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent

def load(name, file):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

inventory = load("vps_inventory", "inventory.py")
github = load("vps_github_metadata", "github-metadata.py")
PUBLISH_DIR = Path("/var/lib/cst-dev-vps-storage-published")
PUBLISH_NAME = "inventory.json"
MAX_BYTES = 2_000_000
CONSUMER_GID = 1000
CREDENTIAL_SOURCE = Path("/etc/ai-task/dev-storage/github-metadata-token")


def atomic_json(directory, name, payload, *, owner, group, dir_mode, file_mode):
    """Atomically replace one file in a pre-provisioned, non-writable-by-reader directory."""
    if not re.fullmatch(r"[a-zA-Z0-9_-]+\.json", name):
        raise ValueError("Invalid output filename")
    data = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf8")
    if not data or len(data) > MAX_BYTES:
        raise ValueError("Output exceeds limit")
    dirfd = os.open(directory, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    tmp = "." + name + "." + secrets.token_hex(12)
    created = False
    try:
        st = os.fstat(dirfd)
        if (st.st_uid, st.st_gid, stat.S_IMODE(st.st_mode)) != (owner, group, dir_mode):
            raise ValueError("Untrusted output directory")
        try:
            old = os.stat(name, dir_fd=dirfd, follow_symlinks=False)
        except FileNotFoundError:
            old = None
        if old is not None and (not stat.S_ISREG(old.st_mode) or old.st_nlink != 1 or
                (old.st_uid, old.st_gid, stat.S_IMODE(old.st_mode)) != (owner, group, file_mode)):
            raise ValueError("Untrusted existing output")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=dirfd)
        created = True
        with os.fdopen(fd, "wb") as h:
            os.fchown(h.fileno(), owner, group)
            os.fchmod(h.fileno(), file_mode)
            h.write(data)
            h.flush()
            os.fsync(h.fileno())
        os.replace(tmp, name, src_dir_fd=dirfd, dst_dir_fd=dirfd)
        created = False
        os.fsync(dirfd)
    finally:
        if created:
            os.unlink(tmp, dir_fd=dirfd)
        os.close(dirfd)


def snapshot(now, read=inventory.read_root_json, measure=inventory.display_size,
             list_images=inventory.list_docker_images):
    audit = read(inventory.AUDIT, MAX_BYTES)
    try:
        approval = read(inventory.IMAGE_ALLOWLIST, 500_000)
    except FileNotFoundError:
        approval = {"approvedImages": []}
    try:
        meta = read(inventory.METADATA, MAX_BYTES)
    except (OSError, ValueError, TypeError):
        meta = None
    result = inventory.build_inventory(audit, approval, now, measure, list_images, metadata=meta)
    fresh = datetime.fromisoformat(result["generatedAt"])
    if (result["readOnly"] is not True or not -timedelta(minutes=5) <= now-fresh <= inventory.MAX_AGE or
            any(item["protected"] is not True for c in result["categories"] for item in c["items"])):
        raise ValueError("Inventory protection failed")
    return result


def root_token_file(path, modes):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(f.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_uid != 0 or st.st_nlink != 1 or stat.S_IMODE(st.st_mode) not in modes or st.st_size > 4096:
            raise ValueError("Untrusted credential")
        value = f.read(4097).decode("ascii").strip()
    # Refuse classic PATs and ambient/auth CLI tokens.
    if not (30 <= len(value) <= 4096 and re.fullmatch(r"github_pat_[A-Za-z0-9_]+", value)):
        raise ValueError("Dedicated fine-grained token required")
    return value


def dedicated_token(credentials_dir):
    if not credentials_dir or not Path(credentials_dir).is_absolute():
        raise ValueError("Dedicated credential unavailable")
    parent = CREDENTIAL_SOURCE.parent.lstat()
    if (CREDENTIAL_SOURCE.resolve() != CREDENTIAL_SOURCE or not stat.S_ISDIR(parent.st_mode)
            or parent.st_uid != 0 or parent.st_gid != 0 or stat.S_IMODE(parent.st_mode) != 0o700):
        raise ValueError("Untrusted credential source")
    source = root_token_file(CREDENTIAL_SOURCE, (0o600,))
    loaded = root_token_file(Path(credentials_dir) / "github-token", (0o400, 0o600))
    if not hmac.compare_digest(source, loaded):
        raise ValueError("Credential changed since service activation")
    return loaded


def isolated_lookup(token, config_dir):
    # No inherited root gh config, GH_TOKEN, GITHUB_TOKEN, proxy or host selection.
    env = {"PATH": "/usr/bin:/bin", "HOME": config_dir, "GH_CONFIG_DIR": config_dir,
           "GH_TOKEN": token, "GH_PROMPT_DISABLED": "1", "LANG": "C.UTF-8"}
    def lookup(endpoint, paginate=False):
        prefix = "repos/" + inventory.METADATA_REPO + "/commits/"
        if not endpoint.startswith(prefix) or not re.fullmatch(r"[0-9a-f]{40}(?:/pulls\?per_page=100)?", endpoint[len(prefix):]):
            raise ValueError("Unexpected GitHub endpoint")
        cmd = ["/usr/bin/gh", "api", "--hostname", "github.com", "--method", "GET"]
        if paginate:
            cmd.append("--paginate")
        raw = subprocess.check_output(cmd + [endpoint], env=env, text=True, timeout=45, stderr=subprocess.DEVNULL)
        if not paginate:
            return json.loads(raw)
        pages, decoder = [], json.JSONDecoder()
        raw = raw.lstrip()
        while raw:
            page, end = decoder.raw_decode(raw)
            pages.append(page)
            raw = raw[end:].lstrip()
        return pages
    return lookup


def publish():
    if os.geteuid() != 0 or PUBLISH_DIR.resolve() != PUBLISH_DIR:
        raise ValueError("Publisher requires trusted DEV host directory")
    result = snapshot(datetime.now(timezone.utc))
    if datetime.now(timezone.utc) - datetime.fromisoformat(result["generatedAt"]) > inventory.MAX_AGE:
        raise ValueError("Inventory expired during measurement")
    atomic_json(PUBLISH_DIR, PUBLISH_NAME, result, owner=0, group=CONSUMER_GID, dir_mode=0o750, file_mode=0o640)
    return sum(len(c["items"]) for c in result["categories"])


def refresh():
    # Separate operator-provisioned, repo-scoped read-only credential; no ambient login fallback.
    if os.geteuid() != 0:
        raise ValueError("Metadata refresh requires DEV host custody")
    token = dedicated_token(os.environ.get("CREDENTIALS_DIRECTORY"))
    now = datetime.now(timezone.utc)
    audit = inventory.read_root_json(inventory.AUDIT, MAX_BYTES)
    with tempfile.TemporaryDirectory(prefix="cst-vps-gh-") as isolated:
        value = github.build_metadata(audit, now, isolated_lookup(token, isolated))
    inventory.parse_metadata(value, now)
    # If every known commit query failed, preserve the prior bounded cache instead
    # of replacing it with a deceptively fresh empty proposal.
    known = any(isinstance(x.get("commit"), str) and inventory.COMMIT.fullmatch(x["commit"]) for x in audit["rows"])
    if known and not value["rows"]:
        raise ValueError("No verified GitHub matches")
    atomic_json(inventory.METADATA.parent, inventory.METADATA.name, value, owner=0, group=0, dir_mode=0o700, file_mode=0o600)
    return len(value["rows"])


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["publish"]:
            print("DEV inventory protected items:", publish())
        elif sys.argv[1:] == ["refresh-metadata"]:
            print("DEV GitHub metadata matched rows:", refresh())
        else:
            raise ValueError("Explicit publisher operation required")
    except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError):
        sys.exit("DEV storage update unavailable; no sensitive output published")
