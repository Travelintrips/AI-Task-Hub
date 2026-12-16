"""Offline recovery candidate for the closed DEV pair. No CLI or live defaults.

An exclusive writer uses a private, persistent directory on the same filesystem.
Only transaction-owned files can be restored. No startup hook is installed.
"""
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import stat
import tempfile

HTML_SHA = "9a35d71e443e802d8633ebc9bd940bbbfcb4d1e8f2695b9965d45084fbe7ce07"
MODES = (0o644, 0o600)


class Blocked(Exception):
    """Stop for manual inspection without accepting the mixed configuration."""


def require(ok):
    if not ok:
        raise Blocked("Unverified panel transition")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def directory(path):
    info = path.lstat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == info.st_gid == 0
            and stat.S_IMODE(info.st_mode) == 0o700)
    return info.st_dev


@contextmanager
def open_dir(path):
    fd = os.open(path, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY)
    try:
        yield fd
    finally:
        os.close(fd)


def sync_dir(path):
    with open_dir(path) as fd:
        os.fsync(fd)


def read(path, mode):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        s = os.fstat(fd)
        require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1 and s.st_size <= 200000
                and s.st_uid == s.st_gid == 0 and stat.S_IMODE(s.st_mode) == mode)
        data = os.read(fd, s.st_size + 1)
        for t in (os.fstat(fd), path.lstat()):
            require((s.st_dev, s.st_ino, s.st_ctime_ns) == (t.st_dev, t.st_ino, t.st_ctime_ns))
        require(len(data) == s.st_size)
        return data, [s.st_dev, s.st_ino, s.st_mtime_ns, digest(data)]
    finally:
        os.close(fd)


def stage(path, mode, data):
    with path.open("xb") as out:
        os.fchmod(out.fileno(), mode)
        require(out.write(data) == len(data))
        out.flush()
        os.fsync(out.fileno())
    saved, identity = read(path, mode)
    require(saved == data)
    return identity


class Transition:
    """All arguments are supplied by a test harness. No system paths are inferred."""

    def __init__(self, guard, site, backup, four, five, html, workspace):
        self.guard = guard
        self.paths = (site, backup)
        self.includes = (four, five)
        self.html = html
        self.root = workspace
        self.pending = workspace / "pending"
        self.allowed = (guard.B00105_CLOSED_SHA256, guard.PANEL_CLOSED_SHA256)

    @contextmanager
    def locked(self):
        device = directory(self.root)
        with open_dir(self.root) as fd:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            for p in self.paths:
                parent = p.parent.lstat()
                require(stat.S_ISDIR(parent.st_mode) and parent.st_dev == device
                        and parent.st_uid == 0 and not parent.st_mode & 0o022)
            yield

    def valid(self, data):
        require(digest(data) in self.allowed)
        require(self.guard.canonical_closed(data, *self.includes))
        if digest(data) == self.allowed[1]:
            require(digest(read(self.html, 0o644)[0]) == HTML_SHA)

    def pair(self):
        values, ids = zip(*(read(p, mode) for p, mode in zip(self.paths, MODES)))
        for data in values:
            self.valid(data)
        return values, ids

    def verify(self, expected):
        values, ids = self.pair()
        require(values[0] == values[1] and digest(values[0]) == expected)
        require(self.guard.guarded(*self.paths, *self.includes) == ("PASS_GATE_CLOSED", 0))
        return values[0], ids

    def replace(self, source, idx):
        dest = self.paths[idx]
        os.replace(source, dest)
        sync_dir(dest.parent)
        sync_dir(self.pending)

    def finish(self, result):
        # Moving the whole journal is the commit point. Keep the closed
        # archive in this private workspace for inspection by the test owner.
        archive = Path(tempfile.mkdtemp(prefix=result + "-", dir=self.root))
        os.replace(self.pending, archive)
        sync_dir(self.root)
        return result

    def change(self, add, first=0):
        with self.locked():
            require(type(add) is bool and type(first) is int and first in (0, 1))
            require(not os.path.lexists(self.pending))
            src, dst = self.allowed if add else self.allowed[::-1]
            before, current = self.verify(src)
            offset, include = self.guard.PANEL_OFFSET, self.guard.PANEL_INCLUDE
            after = (before[:offset] + include + before[offset:] if add else
                     before[:offset] + before[offset + len(include):])
            require(digest(after) == dst)
            self.valid(after)
            # Publish intent and four complete files before either live copy changes.
            prepared = Path(tempfile.mkdtemp(prefix="prepare-", dir=self.root))
            records = []
            for i, mode in enumerate(MODES):
                undo = stage(prepared / f"undo{i}", mode, before)
                new = stage(prepared / f"new{i}", mode, after)
                records.append([current[i], new, undo])
            payload = json.dumps([src, dst, records]).encode()
            stage(prepared / "intent", 0o600, digest(payload).encode() + b"\n" + payload)
            sync_dir(prepared)
            os.rename(prepared, self.pending)
            sync_dir(self.root)
            expected = list(current)
            for i in (first, 1 - first):
                new = self.pending / f"new{i}"
                require(read(new, MODES[i])[1] == records[i][1])
                require(list(self.pair()[1]) == expected)
                self.replace(new, i)
                expected[i] = records[i][1]
            require(list(self.verify(dst)[1]) == expected)
            return self.finish("committed")

    def recover(self):
        """Re-enter after interruption. Errors stop the caller, never grant startup."""
        with self.locked():
            if not os.path.lexists(self.pending):
                self.verify(read(self.paths[0], MODES[0])[1][-1])
                return "unchanged"
            directory(self.pending)
            raw = read(self.pending / "intent", 0o600)[0]
            checksum, _, payload = raw.partition(b"\n")
            require(checksum == digest(payload).encode())
            src, dst, rows = json.loads(payload)
            require((src, dst) in (self.allowed, self.allowed[::-1]) and len(rows) == 2)
            _, current = self.pair()
            restore = []
            # Check both destinations and all required backups before any write.
            for i, (original, new, undo) in enumerate(rows):
                require(original[-1] == undo[-1] == src and new[-1] == dst)
                require(current[i] in (original, new, undo))
                if current[i] == new:
                    path = self.pending / f"undo{i}"
                    data, identity = read(path, MODES[i])
                    require(identity == undo)
                    self.valid(data)
                    restore.append((i, path))
            expected = list(current)
            for i, path in restore:
                require(list(self.pair()[1]) == expected)
                require(read(path, MODES[i])[1] == rows[i][2])
                self.replace(path, i)
                expected[i] = rows[i][2]
            require(list(self.verify(src)[1]) == expected)
            return self.finish("recovered")
