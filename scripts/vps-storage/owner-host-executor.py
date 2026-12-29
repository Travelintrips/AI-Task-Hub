#!/usr/bin/env python3
"""One-target CST-DEV Git worktree removal after an authenticated Owner confirmation.

This executor is intentionally narrower than a general storage cleaner:
- one fixed DEV worktree and one fixed Git common directory;
- one fixed merged PR/commit/branch;
- no shell, Docker, arbitrary path, batch, force-remove, or branch deletion;
- one-use root-owned permit marker and durable intent/completion receipts.
"""
import json
import os
import re
import stat
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path

TARGET = Path("/opt/sc-sixflow-dev-releases/audit-pr912-635fc985")
COMMON_REPO = Path("/opt/sc-pr905-dev-sparse-20261208")
COMMON_GIT = COMMON_REPO / ".git"
BRANCH = "fix/audit-pr912-definition-parity-20261213"
HEAD = "4147c09e42c02527524deb272fe9d937b1f32dc3"
MERGE = "b7b2a4ecbbf27f7dd6c7e32105c2874bb056b9aa"
PR = 929
STATE_DIR = Path("/var/lib/cst-dev-vps-storage-execution")
REQUEST_KEYS = {
    "environment", "category", "resourceId", "resourceFingerprint",
    "inventoryGeneratedAt", "previewDigest", "permitId", "nonce", "identityCompany",
}
ALLOWED_SYMLINKS = {
    "node_modules": "/opt/sc-sixflow-dev-releases/74387377b400990dee4f05d900317d8bd01df6e2/node_modules",
    "scripts/node_modules": "/opt/sc-sixflow-dev-releases/74387377b400990dee4f05d900317d8bd01df6e2/scripts/node_modules",
}
GIT_ENV = {
    "PATH": "/usr/bin:/bin",
    "HOME": "/root",
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_CONFIG_GLOBAL": "/dev/null",
    "GIT_TERMINAL_PROMPT": "0",
}


class ExecutionRejected(Exception):
    pass


def _run_git(args, *, cwd=COMMON_REPO, runner=subprocess.run):
    result = runner(
        ["/usr/bin/git", "-C", str(cwd), *args],
        cwd="/",
        env=GIT_ENV,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=20,
        check=False,
    )
    if result.returncode != 0:
        raise ExecutionRejected("git preflight or worktree operation failed")
    return result.stdout.strip()


def _assert_root_dir(path, expected_mode, expected_uid=0, expected_gid=0):
    st = path.lstat()
    if (not stat.S_ISDIR(st.st_mode) or stat.S_ISLNK(st.st_mode)
            or st.st_uid != expected_uid or st.st_gid != expected_gid
            or stat.S_IMODE(st.st_mode) != expected_mode):
        raise ExecutionRejected("root-owned directory custody mismatch")
    return st


def _assert_no_external_symlink_references(target, roots=(
        Path("/opt/sc-sixflow-dev-releases"),
        Path("/opt/sc-corporate-ops-dev-releases"),
    )):
    needle = str(target)
    for root in roots:
        if not root.exists():
            continue
        root_stat = root.lstat()
        if not stat.S_ISDIR(root_stat.st_mode) or stat.S_ISLNK(root_stat.st_mode):
            raise ExecutionRejected("artifact root custody changed")
        for current, dirs, files in os.walk(root, topdown=True, followlinks=False, onerror=_walk_error):
            if Path(current) == target:
                dirs[:] = []
                continue
            for name in list(dirs) + list(files):
                path = Path(current) / name
                try:
                    st = path.lstat()
                except OSError:
                    raise ExecutionRejected("artifact tree changed during reference scan") from None
                if not stat.S_ISLNK(st.st_mode):
                    continue
                link = os.readlink(path)
                resolved = os.path.normpath(link if os.path.isabs(link)
                                            else os.path.join(str(path.parent), link))
                if resolved == needle or resolved.startswith(needle + "/"):
                    raise ExecutionRejected("another worktree references target through a symlink")


def _assert_no_process_references(target):
    needle = str(target)
    for entry in os.scandir("/proc"):
        if not entry.name.isdigit():
            continue
        base = Path("/proc") / entry.name
        for name in ("cwd", "exe"):
            try:
                value = os.readlink(base / name)
            except OSError:
                continue
            if value == needle or value.startswith(needle + "/"):
                raise ExecutionRejected("active process references target")
        fd_dir = base / "fd"
        try:
            fds = os.scandir(fd_dir)
        except OSError:
            continue
        with fds:
            for fd in fds:
                try:
                    value = os.readlink(fd.path)
                except OSError:
                    continue
                if value == needle or value.startswith(needle + "/"):
                    raise ExecutionRejected("open file descriptor references target")


def _assert_no_nested_mounts(target):
    needle = str(target)
    with open("/proc/self/mountinfo", "r", encoding="utf-8") as stream:
        for line in stream:
            fields = line.split()
            if len(fields) < 5:
                raise ExecutionRejected("malformed mount table")
            mountpoint = (fields[4].replace("\\040", " ").replace("\\011", "\\t")
                          .replace("\\012", "\\n").replace("\\134", "\\\\"))
            if mountpoint == needle or mountpoint.startswith(needle + "/"):
                raise ExecutionRejected("target or nested path is a mount point")


def _walk_error(error):
    raise ExecutionRejected("cannot completely inspect filesystem tree") from None


def _assert_tree_mounts_and_links(target):
    symlinks = {}
    root_device = target.lstat().st_dev
    for current, dirs, files in os.walk(target, topdown=True, followlinks=False, onerror=_walk_error):
        for name in list(dirs) + list(files):
            path = Path(current) / name
            st = path.lstat()
            if st.st_dev != root_device:
                raise ExecutionRejected("nested mount or device crossing in target")
            if stat.S_ISLNK(st.st_mode):
                symlinks[str(path.relative_to(target))] = os.readlink(path)
            elif stat.S_ISREG(st.st_mode) and st.st_nlink != 1:
                raise ExecutionRejected("hard-linked file in target")
    if symlinks != ALLOWED_SYMLINKS:
        raise ExecutionRejected("target symlink set changed")


def _preflight(*, target=TARGET, common_repo=COMMON_REPO, runner=subprocess.run):
    target = Path(target)
    common_repo = Path(common_repo)
    if target != TARGET or common_repo != COMMON_REPO:
        raise ExecutionRejected("target override is not allowed")
    if target.is_symlink() or not target.is_dir():
        raise ExecutionRejected("exact target directory missing or is a symlink")
    target_stat = target.lstat()
    parent_stat = target.parent.lstat()
    _assert_root_dir(target.parent, 0o755)
    if (not stat.S_ISDIR(target_stat.st_mode) or target_stat.st_uid != 0
            or target_stat.st_gid != 0 or target_stat.st_dev != parent_stat.st_dev
            or stat.S_IMODE(target_stat.st_mode) != 0o755):
        raise ExecutionRejected("target directory custody changed")
    _assert_root_dir(common_repo, 0o755)
    _assert_root_dir(COMMON_GIT, 0o755)
    worktrees = COMMON_GIT / "worktrees"
    _assert_root_dir(worktrees, 0o755)

    git_pointer_path = target / ".git"
    pointer_stat = git_pointer_path.lstat()
    if (not stat.S_ISREG(pointer_stat.st_mode) or pointer_stat.st_uid != 0
            or pointer_stat.st_nlink != 1 or stat.S_IMODE(pointer_stat.st_mode) not in (0o644, 0o444)):
        raise ExecutionRejected("worktree gitdir pointer custody mismatch")
    git_pointer = git_pointer_path.read_text(encoding="utf-8").strip()
    expected_pointer = "gitdir: " + str(worktrees / target.name)
    if git_pointer != expected_pointer:
        raise ExecutionRejected("worktree gitdir pointer mismatch")

    top = _run_git(["rev-parse", "--show-toplevel"], cwd=target, runner=runner)
    head = _run_git(["rev-parse", "HEAD"], cwd=target, runner=runner)
    branch = _run_git(["branch", "--show-current"], cwd=target, runner=runner)
    status = _run_git(["status", "--porcelain=v2", "--untracked-files=all"], cwd=target, runner=runner)
    if top != str(target) or head != HEAD or branch != BRANCH or status:
        raise ExecutionRejected("worktree identity or clean state mismatch")

    _run_git(["cat-file", "-e", MERGE + "^{commit}"], cwd=common_repo, runner=runner)
    _run_git(["merge-base", "--is-ancestor", HEAD, MERGE], cwd=common_repo, runner=runner)
    refs = _run_git(["worktree", "list", "--porcelain"], cwd=common_repo, runner=runner)
    if "worktree " + str(target) not in refs.splitlines():
        raise ExecutionRejected("worktree is not registered in expected repository")
    branch_sha = _run_git(["rev-parse", "refs/heads/" + BRANCH], cwd=common_repo, runner=runner)
    if branch_sha != HEAD:
        raise ExecutionRejected("merged source branch ref changed")

    _assert_no_nested_mounts(target)
    _assert_tree_mounts_and_links(target)
    _assert_no_external_symlink_references(target)
    _assert_no_process_references(target)
    if os.path.ismount(target):
        raise ExecutionRejected("target is a mount point")
    return {
        "target": str(target),
        "device": target_stat.st_dev,
        "inode": target_stat.st_ino,
        "head": head,
        "branch": branch,
        "merge": MERGE,
        "pr": PR,
    }


def _ensure_state_dir(state_dir, expected_uid=0, expected_gid=0):
    state_dir = Path(state_dir)
    _assert_root_dir(state_dir, 0o700, expected_uid, expected_gid)
    return state_dir


def _write_new_json(path, value):
    data = (json.dumps(value, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")
    fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_CLOEXEC | os.O_NOFOLLOW, 0o600)
    try:
        with os.fdopen(fd, "wb", closefd=False) as stream:
            stream.write(data)
            stream.flush()
            os.fsync(fd)
    finally:
        os.close(fd)
    dfd = os.open(str(path.parent), os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        os.fsync(dfd)
    finally:
        os.close(dfd)


def execute_owner_worktree_removal(request, verify_owner_confirmation, connect_db, *,
                                   now=None, state_dir=STATE_DIR, runner=subprocess.run,
                                   expected_uid=0, expected_gid=0):
    if not isinstance(request, dict) or set(request) != REQUEST_KEYS:
        raise ExecutionRejected("confirmation request schema invalid")
    if request.get("environment") != "CST-DEV" or request.get("category") != "dev-artifacts" or request.get("resourceId") != str(TARGET):
        raise ExecutionRejected("confirmation scope is not the exact DEV worktree")
    try:
        uuid.UUID(request["permitId"])
        uuid.UUID(request["nonce"])
    except (ValueError, TypeError, KeyError):
        raise ExecutionRejected("confirmation identifiers invalid") from None

    # The host independently verifies the consumed nonce, exact fingerprint,
    # and active Google Super Admin before it creates any execution state.
    verified = verify_owner_confirmation(request, connect_db)
    if (verified.get("status") != "verified-noop-only"
            or verified.get("resourceId") != str(TARGET)
            or verified.get("sourcePR") != PR
            or verified.get("sourceCommit") != HEAD
            or verified.get("deletionEnabled") is not False
            or verified.get("resourceOperations") != 0):
        raise ExecutionRejected("independent Owner verification did not match pilot")

    state_dir = _ensure_state_dir(state_dir, expected_uid, expected_gid)
    permit_id = request["permitId"]
    marker = state_dir / (permit_id + ".used")
    intent = state_dir / (permit_id + ".intent.json")
    complete = state_dir / (permit_id + ".complete.json")
    failed = state_dir / (permit_id + ".failed.json")
    if any(p.exists() or p.is_symlink() for p in (marker, intent, complete, failed)):
        raise ExecutionRejected("Owner permit has already been used")

    before = _preflight(runner=runner)
    now = now or datetime.now(timezone.utc)
    base_receipt = {
        "version": 1,
        "environment": "CST-DEV",
        "permitId": permit_id,
        "nonceSha256": __import__("hashlib").sha256(request["nonce"].encode()).hexdigest(),
        "owner": verified.get("owner"),
        "resourceId": str(TARGET),
        "resourceFingerprint": request["resourceFingerprint"],
        "previewDigest": request["previewDigest"],
        "sourcePR": PR,
        "sourceCommit": HEAD,
        "mergeCommit": MERGE,
        "branchPreserved": BRANCH,
        "before": before,
        "createdAt": now.isoformat(),
    }

    # O_EXCL is the atomic local replay barrier. It is intentionally not
    # removed if execution fails; the same Owner confirmation can never replay.
    _write_new_json(marker, {"permitId": permit_id, "createdAt": now.isoformat(), "state": "consumed"})
    _write_new_json(intent, {**base_receipt, "phase": "intent", "resourceOperations": 0})

    try:
        _run_git(["worktree", "remove", "--", str(TARGET)], cwd=COMMON_REPO, runner=runner)
        if TARGET.exists() or TARGET.is_symlink():
            raise ExecutionRejected("Git reported success but target still exists")
        refs = _run_git(["worktree", "list", "--porcelain"], cwd=COMMON_REPO, runner=runner)
        if "worktree " + str(TARGET) in refs.splitlines():
            raise ExecutionRejected("Git worktree registration remains")
        branch_sha = _run_git(["rev-parse", "refs/heads/" + BRANCH], cwd=COMMON_REPO, runner=runner)
        if branch_sha != HEAD:
            raise ExecutionRejected("source branch changed during removal")
        result = {
            **base_receipt,
            "phase": "complete",
            "completedAt": datetime.now(timezone.utc).isoformat(),
            "resourceOperations": 1,
            "result": "GIT_WORKTREE_REMOVED_BRANCH_PRESERVED",
            "targetAbsent": True,
            "worktreeRegistrationAbsent": True,
        }
        _write_new_json(complete, result)
        return {
            "status": "owner-confirmed-worktree-removed",
            "environment": "CST-DEV",
            "owner": verified.get("owner"),
            "permitId": permit_id,
            "resourceId": str(TARGET),
            "resourceOperations": 1,
            "deletionEnabled": True,
            "branchPreserved": BRANCH,
            "receipt": str(complete),
        }
    except Exception as exc:
        failure = {
            **base_receipt,
            "phase": "failed",
            "failedAt": datetime.now(timezone.utc).isoformat(),
            "resourceOperations": 0 if TARGET.exists() else 1,
            "result": "EXECUTION_FAILED_REQUIRES_MANUAL_RECONCILIATION",
            "errorClass": type(exc).__name__,
            "targetPresent": TARGET.exists(),
        }
        try:
            _write_new_json(failed, failure)
        except Exception:
            pass
        raise
