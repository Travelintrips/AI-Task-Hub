#!/usr/bin/env python3
"""Isolated file-policy tests. Never run guarded() against a live path.

Default fixtures are synthetic closed vhosts and the committed recovery snippet.
Optional --baseline/--reviewed-vhost inputs are read-only, hash-checked DEV copies.
All mutation, mode/link/race and restoration tests occur in TemporaryDirectory.
"""
import argparse
import hashlib
import importlib.util
import os
from pathlib import Path
import stat
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
EXPECTED_BASE_SCRIPT = 'b6ed317c77234a12ab2d598ce795e162ea73750d321353dac12ab8f5125718d3'
EXPECTED_BASE_VHOST = 'c374469b7acfc95ed63179a184d10bd0503bd48e8da4e43dae0d08d3f2d51d06'
EXPECTED_REVIEWED_VHOST = 'bdefed9bf4f35c6dc12a5c1bcb0d51dc7960c22fa02f843603fef6396a97ba60'
EXPECTED_SNIPPET = 'dbdd62263288ad8e7738924a7f8097cf43910ed1e9e7657de70a9fc88c9fd6e7'
INPUTS = None

def digest(data):
    return hashlib.sha256(data).hexdigest()

def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

BASE = load('captured_precheck', 'installed-precheck.baseline.py')
CANDIDATE = load('candidate_precheck', 'gpt02-1782-failclosed-boot-precheck.candidate.py')
SNIPPET = (REPO / 'deploy/hostinger/nginx.development-batch001-recovery.conf').read_bytes()

# Independent synthetic vhost: no host config or credential is committed as a fixture.
LEDGER = b'''    location ^~ /api/gpt02-owner-ledger/ {
        proxy_pass http://127.0.0.1:18082;
        return 503 '{"error":"GPT02_LEDGER_READER_NOT_PROVISIONED"}';
    }
'''
HEADER = b'server {\n    server_name dev-ai-task.cstlogistic.co.id;\n'
SYNTHETIC_BASE = HEADER + LEDGER + BASE.PR254_PASSIVE_SYNC_BLOCK + b'\n' + BASE.PR254_SOURCE_EVENT_BLOCK + b'\n}\n'
SYNTHETIC_REVIEWED = SYNTHETIC_BASE.replace(HEADER, HEADER + b'\n' + CANDIDATE.B00104_INCLUDE + b'\n', 1)
STAT_FIELDS = ('st_dev', 'st_ino', 'st_mode', 'st_uid', 'st_gid', 'st_nlink', 'st_size', 'st_atime', 'st_mtime', 'st_ctime', 'st_atime_ns', 'st_mtime_ns', 'st_ctime_ns')

def stat_view(value, **changes):
    result = {field: getattr(value, field) for field in STAT_FIELDS}
    result.update(changes)
    return SimpleNamespace(**result)

class BootAdmission(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='b00104-boot-fixture-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.active, self.backup, self.snippet = (self.root / name for name in ('active.conf', 'backup.conf', 'snippet.conf'))
        self.closed, self.reviewed = INPUTS or (SYNTHETIC_BASE, SYNTHETIC_REVIEWED)
        for path, data, mode in [(self.active, self.reviewed, 0o600), (self.backup, self.closed, 0o600), (self.snippet, SNIPPET, 0o644)]:
            path.write_bytes(data)
            path.chmod(mode)
        # Synthetic snapshots are pinned only in these in-memory test modules.
        # Host-pair mode uses the exact real pinned bytes, checked before tests start.
        for module in (BASE, CANDIDATE):
            self.enterContext(mock.patch.object(module, 'PR254_CLOSED_SNAPSHOTS', frozenset((digest(self.closed),))))
        self.enterContext(mock.patch.object(CANDIDATE, 'B00104_CLOSED_SHA256', digest(self.reviewed)))
        # Portable CI metadata fixture: all real reads stay in this temporary dir.
        # Explicit negative tests below inject non-root UID/GID instead.
        self.real_stat, self.real_fstat = os.stat, os.fstat
        self.enterContext(mock.patch.object(os, 'stat', side_effect=lambda *a, **kw: stat_view(self.real_stat(*a, **kw), st_uid=0, st_gid=0)))
        self.enterContext(mock.patch.object(os, 'fstat', side_effect=lambda *a: stat_view(self.real_fstat(*a), st_uid=0, st_gid=0)))

    def guarded(self):
        assert self.active.parent == self.root and self.backup.parent == self.root and self.snippet.parent == self.root
        return CANDIDATE.guarded(self.active, self.backup, self.snippet)

    def unchanged_denial(self):
        active, backup = self.active.read_bytes(), self.backup.read_bytes()
        self.assertNotEqual(self.guarded()[1], 0)
        self.assertEqual(self.active.read_bytes(), active)
        self.assertEqual(self.backup.read_bytes(), backup)

    def test_exact_pair_admits_only_closed_candidate_and_does_not_restore(self):
        self.assertFalse(BASE.canonical_closed(self.reviewed))
        self.assertEqual(self.guarded(), ('PASS_GATE_CLOSED', 0))
        self.assertEqual(self.active.read_bytes(), self.reviewed)
        self.assertEqual(self.backup.read_bytes(), self.closed)

    def test_legacy_closed_baseline_never_depends_on_new_include(self):
        self.snippet.unlink()
        self.active.write_bytes(self.closed)
        self.assertEqual(BASE.guarded(self.active, self.backup), ('PASS_GATE_CLOSED', 0))
        self.assertEqual(self.guarded(), ('PASS_GATE_CLOSED', 0))

    def test_legacy_exact_temporary_open_is_restored_by_both_versions(self):
        opened = self.closed.replace(BASE.GATE, BASE.COMMENT, 1)
        for module in (BASE, CANDIDATE):
            self.active.write_bytes(opened)
            args = (self.active, self.backup) if module is BASE else (self.active, self.backup, self.snippet)
            self.assertEqual(module.guarded(*args), ('PASS_RESTORED_GATE', 0))
            self.assertEqual(self.active.read_bytes(), self.closed)
            self.assertEqual(stat.S_IMODE(self.active.stat().st_mode), 0o600)
            self.assertEqual(self.backup.read_bytes(), self.closed)

    def test_untrusted_backup_rejections_remain_identical(self):
        self.active.write_bytes(self.closed.replace(BASE.GATE, BASE.COMMENT, 1))
        for mode in (0o644, 0o666):
            self.backup.chmod(mode)
            self.assertEqual(BASE.guarded(self.active, self.backup), ('BLOCK_UNTRUSTED_BACKUP', 2))
            self.assertEqual(self.guarded(), ('BLOCK_UNTRUSTED_BACKUP', 2))
        self.backup.chmod(0o600)
        self.backup.write_bytes(self.closed + b'\n# unreviewed\n')
        self.assertEqual(BASE.guarded(self.active, self.backup), ('BLOCK_INVALID_BASELINE', 2))
        self.assertEqual(self.guarded(), ('BLOCK_INVALID_BASELINE', 2))

    def test_unknown_vhost_edits_gate_opening_and_include_relocation_fail_closed(self):
        changed = [self.reviewed + b'\n', self.reviewed.replace(BASE.GATE, BASE.COMMENT, 1),
                   self.reviewed.replace(BASE.GATE, b'return 200;', 1),
                   self.reviewed.replace(CANDIDATE.B00104_INCLUDE, b'', 1),
                   self.reviewed.replace(CANDIDATE.B00104_INCLUDE, CANDIDATE.B00104_INCLUDE * 2, 1),
                   self.reviewed.replace(CANDIDATE.B00104_INCLUDE, b'', 1) + CANDIDATE.B00104_INCLUDE,
                   self.reviewed + b'\nlocation = /unreviewed { return 200; }\n']
        for data in changed:
            with self.subTest(bytes=len(data)):
                self.active.write_bytes(data)
                self.unchanged_denial()

    def test_mutated_or_missing_snippet_cannot_fall_through_to_old_allowlist(self):
        for data in (SNIPPET + b'\n', b'X' + SNIPPET[1:], SNIPPET[:-1]):
            self.snippet.write_bytes(data)
            self.unchanged_denial()
        self.snippet.unlink()
        self.unchanged_denial()

    def test_snippet_modes_are_limited_to_root_readable_nonwritable_group_and_world(self):
        for mode in (0o600, 0o644):
            self.snippet.chmod(mode)
            self.assertTrue(CANDIDATE.pinned_b00104_snippet(self.snippet))
        for mode in (0o666, 0o664, 0o646, 0o777, 0o4644):
            self.snippet.chmod(mode)
            self.assertFalse(CANDIDATE.pinned_b00104_snippet(self.snippet))

    def test_wrong_snippet_owner_and_group_are_rejected(self):
        for changed in ({'st_uid': 1001}, {'st_gid': 1001}):
            with mock.patch.object(os, 'fstat', side_effect=lambda fd, values=changed: stat_view(self.real_fstat(fd), st_uid=values.get('st_uid', 0), st_gid=values.get('st_gid', 0))):
                self.assertFalse(CANDIDATE.pinned_b00104_snippet(self.snippet))

    def test_snippet_symlink_hardlink_directory_and_fifo_are_rejected_without_blocking(self):
        target = self.root / 'real-snippet.conf'
        self.snippet.rename(target)
        self.snippet.symlink_to(target)
        self.assertFalse(CANDIDATE.pinned_b00104_snippet(self.snippet))
        self.snippet.unlink()
        os.link(target, self.snippet)
        self.assertFalse(CANDIDATE.pinned_b00104_snippet(self.snippet))
        self.snippet.unlink()
        self.snippet.mkdir()
        self.assertFalse(CANDIDATE.pinned_b00104_snippet(self.snippet))
        self.snippet.rmdir()
        os.mkfifo(self.snippet)
        self.assertFalse(CANDIDATE.pinned_b00104_snippet(self.snippet))

    def test_file_replacement_during_read_is_rejected(self):
        real_read = os.read
        def replace_after_read(fd, size):
            data = real_read(fd, size)
            replacement = self.root / 'replacement.conf'
            replacement.write_bytes(SNIPPET)
            replacement.chmod(0o644)
            os.replace(replacement, self.snippet)
            return data
        with mock.patch.object(os, 'read', side_effect=replace_after_read):
            self.assertFalse(CANDIDATE.pinned_b00104_snippet(self.snippet))

    def test_same_inode_mutation_during_read_is_rejected(self):
        real_read = os.read
        def mutate_after_read(fd, size):
            data = real_read(fd, size)
            self.snippet.write_bytes(b'X' + SNIPPET[1:])
            return data
        with mock.patch.object(os, 'read', side_effect=mutate_after_read):
            self.assertFalse(CANDIDATE.pinned_b00104_snippet(self.snippet))

    def test_snippet_read_errors_fail_closed(self):
        with mock.patch.object(os, 'read', side_effect=OSError('synthetic read failure')):
            self.assertFalse(CANDIDATE.pinned_b00104_snippet(self.snippet))

    def test_old_pr252_and_original_upstream_transition_branches_preserved(self):
        old252 = HEADER + LEDGER + b'}\n'
        for module in (BASE, CANDIDATE):
            with mock.patch.object(module, 'PR252_CLOSED_SNAPSHOTS', frozenset((digest(old252),))):
                self.assertTrue(module.canonical_closed(old252))
                self.assertFalse(module.canonical_closed(old252 + b'\n'))
        original = HEADER + LEDGER + b''.join(marker + b'\n        ' + prior + b'\n    }\n' for marker, prior in BASE.ALLOWED_UPSTREAM_TRANSITIONS) + b'}\n'
        for module in (BASE, CANDIDATE):
            with mock.patch.object(module, 'ORIGINAL_CLOSED_SHA256', digest(original)):
                for bits in range(16):
                    data = original
                    for index, (_, prior) in enumerate(BASE.ALLOWED_UPSTREAM_TRANSITIONS):
                        if bits & (1 << index):
                            # Select the matching location rather than replace all equal upstream bytes.
                            marker = BASE.ALLOWED_UPSTREAM_TRANSITIONS[index][0]
                            start = data.index(marker)
                            end = data.index(b'\n    }', start)
                            data = data[:start] + data[start:end].replace(prior, BASE.NEW_PROXY, 1) + data[end:]
                    self.assertTrue(module.canonical_closed(data))
                self.assertFalse(module.canonical_closed(original + b'\n# unrelated edit'))
                duplicate = original.replace(BASE.ALLOWED_UPSTREAM_TRANSITIONS[0][1], BASE.ALLOWED_UPSTREAM_TRANSITIONS[0][1] * 2, 1)
                self.assertFalse(module.canonical_closed(duplicate))

class ImmutableProvenance(unittest.TestCase):
    def test_exact_base_capture_and_reviewed_production_pins(self):
        self.assertEqual(digest((HERE / 'installed-precheck.baseline.py').read_bytes()), EXPECTED_BASE_SCRIPT)
        self.assertEqual(CANDIDATE.B00104_CLOSED_SHA256, EXPECTED_REVIEWED_VHOST)
        self.assertEqual(CANDIDATE.B00104_SNIPPET_SHA256, EXPECTED_SNIPPET)
        self.assertEqual(digest(SNIPPET), EXPECTED_SNIPPET)
        self.assertEqual(len(SNIPPET), CANDIDATE.B00104_SNIPPET_SIZE)
        self.assertEqual(str(CANDIDATE.B00104_SNIPPET), '/etc/nginx/snippets/ai-task-dev-batch001-recovery.conf')
        self.assertNotIn(b'include ', SNIPPET)
        for name in ('GATE', 'COMMENT', 'LOCATION', 'PROXY', 'ORIGINAL_CLOSED_SHA256', 'PR252_CLOSED_SNAPSHOTS', 'PR254_CLOSED_SNAPSHOTS', 'PR254_PASSIVE_SYNC_BLOCK', 'PR254_SOURCE_EVENT_BLOCK', 'ACTIVE', 'BACKUP', 'NEW_PROXY', 'ALLOWED_UPSTREAM_TRANSITIONS'):
            self.assertEqual(getattr(CANDIDATE, name), getattr(BASE, name), name)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', type=Path)
    parser.add_argument('--reviewed-vhost', type=Path)
    args, remaining = parser.parse_known_args()
    if bool(args.baseline) != bool(args.reviewed_vhost):
        parser.error('both read-only input paths are required together')
    if args.baseline:
        closed, reviewed = args.baseline.read_bytes(), args.reviewed_vhost.read_bytes()
        if digest(closed) != EXPECTED_BASE_VHOST or digest(reviewed) != EXPECTED_REVIEWED_VHOST:
            parser.error('read-only input hashes do not match reviewed DEV pair')
        if reviewed.replace(b'\n' + CANDIDATE.B00104_INCLUDE + b'\n', b'', 1) != closed:
            parser.error('DEV candidate is not the exact 69-byte reviewed include delta')
        INPUTS = (closed, reviewed)
        print('Verified exact reviewed DEV inputs; all test writes remain in temporary fixtures.', flush=True)
    unittest.main(argv=[__file__, *remaining], verbosity=2)
