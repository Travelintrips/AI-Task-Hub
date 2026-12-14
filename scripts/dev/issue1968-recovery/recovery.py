"""Issue 1968 DEV shutdown only. Never issue a permit or declare DB closure."""
import json
import os
import stat
import subprocess
import sys

ROOT = "/etc/cst-issue1968-dev"
UNITS = tuple("cst1968-" + x for x in (
    "decision-coordinator-dev.socket", "evidence-dev.socket",
    "owner-otp-api-dev.service", "decision-coordinator-dev.service",
    "owner-decision-signer-dev.service", "evidence-dev.service"))
MARKERS = (
    ("authorized-api", "enable-api"),
    ("authorized-coordinator", "enable-coordinator"),
    ("authorized-reader", "enable-otp-authority"),
    ("authorized-reader", "enable-evidence-reader"))
FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC
VALUE = b"ISSUE1968_WINDOW_ONLY\n"


def directory(parent, name):
    fd = os.open(name, FLAGS | os.O_DIRECTORY, dir_fd=parent)
    try:
        s = os.fstat(fd)
        if s.st_uid or s.st_gid or s.st_mode & 0o022:
            raise PermissionError("directory")
        return fd
    except BaseException:
        os.close(fd)
        raise


def revoke(folder, name):
    # No traversals via untrusted symlinks, no writes to history/ledger files.
    root = directory(None, ROOT)
    try:
        sub = directory(root, folder)
        try:
            try:
                s = os.stat(name, dir_fd=sub, follow_symlinks=False)
            except FileNotFoundError:
                return
            if not stat.S_ISREG(s.st_mode):
                raise PermissionError("type")
            fd = os.open(name, FLAGS | os.O_NONBLOCK, dir_fd=sub)
            try:
                a = os.fstat(fd)
                if (not os.path.samestat(s, a) or a.st_uid or a.st_gid or
                        a.st_nlink != 1 or stat.S_IMODE(a.st_mode) != 0o600 or
                        os.read(fd, len(VALUE) + 1) != VALUE):
                    raise PermissionError("custody")
                if not os.path.samestat(a, os.stat(name, dir_fd=sub, follow_symlinks=False)):
                    raise PermissionError("changed")
                os.unlink(name, dir_fd=sub)
                os.fsync(sub)
            finally:
                os.close(fd)
        finally:
            os.close(sub)
    finally:
        os.close(root)


def command(*args):
    return subprocess.run(args, timeout=8, check=True, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"}).stdout


def close(remove, run):
    failures = []

    def attempt(code, fn, expected):
        try:
            if fn() == expected:
                return
        except Exception:
            pass
        failures.append(code)

    # No parsing of activation-input.json, including on interrupted activation.
    for i, pair in enumerate(MARKERS):
        attempt(f"MARKER_{i}", lambda: remove(*pair), None)
    for i, unit in enumerate(UNITS):
        attempt(f"STOP_{i}", lambda: run("/usr/bin/systemctl", "stop", unit), b"")
    for i, unit in enumerate(UNITS):
        attempt(f"STATE_{i}", lambda: run("/usr/bin/systemctl", "show", unit,
                                          "-p", "ActiveState", "--value"), b"inactive\n")
    attempt("LISTENER", lambda: run("/usr/bin/ss", "-H", "-ltn", "sport = :18196"), b"")
    return {"localShutdownObserved": not failures, "failures": failures,
            "databaseReconciled": False, "activationAuthorized": False,
            "workerDispatchAuthorized": False, "releaseAuthorized": False}


if __name__ == "__main__":
    # Installed path and service credentials are deliberately absent in the repo.
    if (sys.argv[1:] != ["--close-dev"] or os.geteuid() != 0 or
            os.path.realpath(__file__) != "/opt/cst1968-recovery-dev/recovery.py"):
        sys.exit(78)
    result = close(revoke, command)
    print(json.dumps(result, sort_keys=True))
    sys.exit(0 if result["localShutdownObserved"] else 78)
