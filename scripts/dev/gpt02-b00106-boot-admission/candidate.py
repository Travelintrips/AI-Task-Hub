#!/usr/bin/env python3
"""GPT02-1782 fail-closed startup precheck; install only with Owner approval.

Preserves the originally pinned COMPLETE closed Nginx vhost byte-for-byte,
except the four verified upstream transitions, reviewed PR252/PR254 closed
snapshots, or exact reviewed B001-04 / proposed B001-05 vhost/include pins.
B001-05 is source-only until explicit Owner activation. Unknown edits remain denied.
This is strictly narrower than accepting arbitrary unrelated config edits.
Never loads credentials, connects to PostgreSQL, starts services or opens gate.
"""
import hashlib
import os
from pathlib import Path
import stat
import sys
import tempfile

GATE = b"""return 503 '{"error":"GPT02_LEDGER_READER_NOT_PROVISIONED"}';"""
COMMENT = b"# GPT02-1782 bounded Owner GET test: automatic rollback armed"
LOCATION = b"location ^~ /api/gpt02-owner-ledger/ {"
PROXY = b"proxy_pass http://127.0.0.1:18082;"
ORIGINAL_CLOSED_SHA256 = "e34dde83f676dec15d27b56241b830cbffe7cb3ba0b07e6699f011d48fb651ed"
# Exact whole-file closed states reviewed on 27 Nov 2026 from the verified
# 48,092-byte prior backup through AI Task DEV PR252 preview and cutover.
# The protected Owner Ledger location is byte-identical in all three states.
# Do not accept arbitrary dashboard edits or normalize arbitrary directives.
PR252_CLOSED_SNAPSHOTS = frozenset((
    "df256e23dae4cf20dbd23c33f3c259e341d86719363ccd1e0b0b80a3dff6777c",
    "1d8b8fd3492845c6fd0586d0fc43ff9fb366f5f62772eb4d968c84e0c3b31846",
))

# Exact reviewed DEV PR254 whole-file snapshot. Removing the two route
# additions from this snapshot reproduces the pinned PR252 cutover digest.
# Never normalize movable route blocks: their placement is security-relevant.
PR254_CLOSED_SNAPSHOTS = frozenset((
    "c374469b7acfc95ed63179a184d10bd0503bd48e8da4e43dae0d08d3f2d51d06",
))
PR254_PASSIVE_SYNC_BLOCK = b"""    # Issue 249: prospective authenticated passive DEV ping sync (PR 254).
    location = /api/bridge/jobs {
        limit_except POST {
            deny all;
        }
        proxy_pass http://127.0.0.1:18181/api/bridge/dev-passive-sync/jobs;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Authorization $http_authorization;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 12s;
        proxy_send_timeout 12s;
        proxy_buffering off;
    }"""

PR254_SOURCE_EVENT_BLOCK = b"""        # Only the canonical UUID-shaped result observation path. The
        # existing producer auth and server-side DEV cutoff/evidence apply.
        location ~ "^/api/bridge/jobs/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/source-event$" {
            limit_except POST { deny all; }
            rewrite "^/api/bridge/jobs/([0-9a-f-]+)/source-event$" /api/bridge/dev-passive-sync/jobs/$1/source-event break;
            proxy_pass http://127.0.0.1:18181;
        }"""
ACTIVE = Path("/etc/nginx/sites-enabled/dev-ai-task.cstlogistic.co.id")
# Keep the historical PR254 backup immutable. A bounded window snapshots the
# CURRENT reviewed closed vhost here, including the independently approved PR280 include.
BACKUP = Path("/etc/nginx/dev-ai-task.gpt02-1782-window-backup.conf")

# Recorded independent AI Task DEV releases: 17:05:43 UTC default cutover;
# 17:51:29 UTC three read-only bridge-admin routes. The approved values are
# only the exact original upstream and exact already-tested new upstream.
NEW_PROXY = b"proxy_pass http://127.0.0.1:18181;"
ALLOWED_UPSTREAM_TRANSITIONS = (
    (b"    location = /api/bridge/admin/jobs {",
     b"proxy_pass http://127.0.0.1:18296;"),
    (b"    location = /api/bridge/admin/sessions {",
     b"proxy_pass http://127.0.0.1:18296;"),
    (b"    location ^~ /api/bridge/admin/jobs/ {",
     b"proxy_pass http://127.0.0.1:18296;"),
    (b"    location / {",
     b"proxy_pass http://127.0.0.1:18501;"),
)


# Exact reviewed PR280 B001-04 closed vhost: only a blank line and the
# fixed include below differ from the trusted PR254 baseline. The include's
# bytes and root-owned regular-file metadata are part of this admission.
B00104_CLOSED_SHA256 = "bdefed9bf4f35c6dc12a5c1bcb0d51dc7960c22fa02f843603fef6396a97ba60"
B00104_SNIPPET_SHA256 = "dbdd62263288ad8e7738924a7f8097cf43910ed1e9e7657de70a9fc88c9fd6e7"
B00104_SNIPPET_SIZE = 3268
B00104_SNIPPET = Path("/etc/nginx/snippets/ai-task-dev-batch001-recovery.conf")
B00104_INCLUDE = b"    include /etc/nginx/snippets/ai-task-dev-batch001-recovery.conf;"



# Proposed B001-05 addition: the exact B001-04 vhost plus one adjacent include.
# Admission pins both independent snippets; it never authorizes arbitrary includes.
B00105_CLOSED_SHA256 = "65279449b8db413e3ff2f23c33290a87d4d47077235cdf1375cf119ed98e3e1c"
B00105_SNIPPET_SHA256 = "f79c2640e992f44dc94d3860232ed8d8943a968f5e3eb2d3d6185a9bf92b4f95"
B00105_SNIPPET_SIZE = 3348
B00105_SNIPPET = Path("/etc/nginx/snippets/ai-task-dev-b00105-failed-recovery.conf")
B00105_INCLUDE = b"    include /etc/nginx/snippets/ai-task-dev-b00105-failed-recovery.conf;"

# SOURCE-ONLY candidate: exactly reviewed PR488 vhost and exact B00106 include.
B00106_CLOSED_SHA256 = "114637e53e5110ce962439677c94b6b5383518884d076493bc0ccc8f136720be"
B00106_SNIPPET_SHA256 = "63f233c5fadbf40eb9b5f6f59e12667c542a3c2833a3744d3da2f1ff42940ab9"
B00106_SNIPPET_SIZE = 1755
B00106_SNIPPET = Path("/etc/nginx/snippets/ai-task-dev-b00106-successor-otp.conf")
B00106_INCLUDE = b"    include /etc/nginx/snippets/ai-task-dev-b00106-successor-otp.conf;"



def _pinned_snippet(path, expected_size, expected_sha256):
    """Read one exact root-owned include without following a symlink or blocking on a FIFO."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    except OSError:
        return False
    try:
        before = os.fstat(fd)
        if (not stat.S_ISREG(before.st_mode) or before.st_uid != 0 or
            before.st_gid != 0 or stat.S_IMODE(before.st_mode) not in (0o600, 0o644) or
            before.st_nlink != 1 or before.st_size != expected_size):
            return False
        data = os.read(fd, expected_size + 1)
        after = os.fstat(fd)
        current = os.stat(path, follow_symlinks=False)
        fields = ("st_dev", "st_ino", "st_mode", "st_uid", "st_gid", "st_nlink",
                  "st_size", "st_mtime_ns", "st_ctime_ns")
        identity = tuple(getattr(before, field) for field in fields)
        if (tuple(getattr(after, field) for field in fields) != identity or
            tuple(getattr(current, field) for field in fields) != identity):
            return False
        return (len(data) == expected_size and
                hashlib.sha256(data).hexdigest() == expected_sha256)
    except (OSError, ValueError):
        return False
    finally:
        os.close(fd)


def pinned_b00104_snippet(path):
    return _pinned_snippet(path, B00104_SNIPPET_SIZE, B00104_SNIPPET_SHA256)


def pinned_b00105_snippet(path):
    return _pinned_snippet(path, B00105_SNIPPET_SIZE, B00105_SNIPPET_SHA256)


def canonical_closed(data: bytes, snippet=B00104_SNIPPET, failed_snippet=B00105_SNIPPET) -> bool:
    """True only for closed snapshots; B001-05 requires both exact include files."""
    if (len(data) > 200000 or data.count(GATE) != 1 or
        data.count(LOCATION) != 1 or data.count(PROXY) < 1 or
        data.count(COMMENT) != 0):
        return False

    digest = hashlib.sha256(data).hexdigest()
    if digest == B00106_CLOSED_SHA256:
        return (data.count(B00104_INCLUDE) == 1 and
                data.count(B00105_INCLUDE) == 1 and
                data.count(B00106_INCLUDE) == 1 and
                data.count(PR254_PASSIVE_SYNC_BLOCK) == 1 and
                data.count(PR254_SOURCE_EVENT_BLOCK) == 1 and
                pinned_b00104_snippet(snippet) and
                pinned_b00105_snippet(failed_snippet) and
                _pinned_snippet(B00106_SNIPPET, B00106_SNIPPET_SIZE, B00106_SNIPPET_SHA256))
    if digest == B00105_CLOSED_SHA256:
        return (data.count(B00104_INCLUDE) == 1 and
                data.count(B00105_INCLUDE) == 1 and
                data.count(PR254_PASSIVE_SYNC_BLOCK) == 1 and
                data.count(PR254_SOURCE_EVENT_BLOCK) == 1 and
                pinned_b00104_snippet(snippet) and
                pinned_b00105_snippet(failed_snippet))
    if digest == B00104_CLOSED_SHA256:
        return (data.count(B00104_INCLUDE) == 1 and
                data.count(PR254_PASSIVE_SYNC_BLOCK) == 1 and
                data.count(PR254_SOURCE_EVENT_BLOCK) == 1 and
                pinned_b00104_snippet(snippet))
    if digest in PR254_CLOSED_SNAPSHOTS:
        return (data.count(PR254_PASSIVE_SYNC_BLOCK) == 1 and
                data.count(PR254_SOURCE_EVENT_BLOCK) == 1)
    if PR254_PASSIVE_SYNC_BLOCK in data or PR254_SOURCE_EVENT_BLOCK in data:
        return False
    if digest in PR252_CLOSED_SNAPSHOTS:
        return True
    original = data
    for marker, prior_proxy in ALLOWED_UPSTREAM_TRANSITIONS:
        if original.count(marker) != 1:
            return False
        start = original.index(marker)
        end = original.find(b"\n    }", start)
        if end == -1:
            return False
        block = original[start:end]
        # Each selected location must contain exactly ONE of the two allowed
        # proxy values; do not normalize an extra duplicated directive.
        if block.count(prior_proxy) + block.count(NEW_PROXY) != 1:
            return False
        if block.count(NEW_PROXY) == 1:
            replaced = block.replace(NEW_PROXY, prior_proxy, 1)
            original = original[:start] + replaced + original[end:]
    return hashlib.sha256(original).hexdigest() == ORIGINAL_CLOSED_SHA256


def guarded(active=ACTIVE, backup=BACKUP, snippet=B00104_SNIPPET, failed_snippet=B00105_SNIPPET):
    if active.is_symlink() or not active.is_file():
        return "BLOCK_ACTIVE_NOT_REGULAR", 2
    data = active.read_bytes()
    if len(data) > 200000:
        return "BLOCK_ACTIVE_SIZE", 2
    active_closed = canonical_closed(data, snippet, failed_snippet)
    if active_closed and not os.path.lexists(backup):
        return "PASS_GATE_CLOSED", 0
    if backup.is_symlink() or not backup.is_file():
        return "BLOCK_MISSING_BACKUP", 2
    meta = backup.stat()
    if (not stat.S_ISREG(meta.st_mode) or meta.st_uid != 0 or
        meta.st_gid != 0 or stat.S_IMODE(meta.st_mode) != 0o600 or
        meta.st_size > 200000 or meta.st_nlink != 1):
        return "BLOCK_UNTRUSTED_BACKUP", 2
    original = backup.read_bytes()
    if not canonical_closed(original, snippet, failed_snippet):
        return "BLOCK_INVALID_BASELINE", 2
    if active_closed:
        # A window snapshot binds both directions: never silently boot an older
        # closed snapshot that dropped the independently approved current include.
        if ((B00104_INCLUDE in data or B00104_INCLUDE in original) and
                data != original):
            # Exact reviewed closed PR488 snapshot paired with the exact
            # previously admitted B00105 closed window; never rewrite either.
            if not (hashlib.sha256(data).hexdigest() == B00106_CLOSED_SHA256 and
                    hashlib.sha256(original).hexdigest() == B00105_CLOSED_SHA256):
                return "BLOCK_WINDOW_BASELINE_MISMATCH", 2
        return "PASS_GATE_CLOSED", 0
    if data != original.replace(GATE, COMMENT, 1):
        return "BLOCK_UNEXPECTED_ACTIVE_CHANGE", 2
    mode = stat.S_IMODE(active.stat().st_mode)
    fd, tmp = tempfile.mkstemp(prefix=".gpt02-boot-restore-", dir=str(active.parent))
    try:
        os.fchmod(fd, mode)
        os.write(fd, original)
        os.fsync(fd)
        os.close(fd)
        fd = -1
        os.replace(tmp, active)
        directory = os.open(active.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if fd >= 0:
            os.close(fd)
        if os.path.exists(tmp):
            os.unlink(tmp)
    if active.read_bytes() != original:
        return "BLOCK_RESTORE_READBACK", 2
    return "PASS_RESTORED_GATE", 0


if __name__ == "__main__":
    try:
        state, code = guarded()
    except (OSError, ValueError):
        state, code = "BLOCK_IO_ERROR", 2
    print("GPT02_BOOT_GATE=" + state)
    sys.exit(code)

