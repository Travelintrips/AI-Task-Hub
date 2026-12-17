#!/usr/bin/env python3
"""B005 boot policy fixtures only; no live writes, service calls or credentials."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import stat
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
INPUTS = None

def digest(data):
    return hashlib.sha256(data).hexdigest()

def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

BASE_PATH = HERE / 'installed-precheck.window-baseline.py'
BASE = load('b004_admitted_precheck', BASE_PATH)
CANDIDATE = load('b005_proposed_precheck', HERE / 'gpt02-1782-failclosed-boot-precheck.candidate.py')
MANIFEST = json.loads((HERE / 'admission-manifest.PROPOSED.json').read_text())
SNIPPET4 = (REPO / 'deploy/hostinger/nginx.development-batch001-recovery.conf').read_bytes()
SNIPPET5 = (REPO / 'deploy/hostinger/nginx.development-b00105-failed-recovery.PROPOSED.conf').read_bytes()
HEADER = b'server {\n    server_name dev-ai-task.cstlogistic.co.id;\n'
LEDGER = b'''    location ^~ /api/gpt02-owner-ledger/ {
        proxy_pass http://127.0.0.1:18082;
        return 503 '{"error":"GPT02_LEDGER_READER_NOT_PROVISIONED"}';
    }
'''
LEGACY = HEADER + LEDGER + BASE.PR254_PASSIVE_SYNC_BLOCK + b'\n' + BASE.PR254_SOURCE_EVENT_BLOCK + b'\n}\n'
SYNTHETIC4 = LEGACY.replace(HEADER, HEADER + b'\n' + BASE.B00104_INCLUDE + b'\n', 1)
SYNTHETIC5 = SYNTHETIC4.replace(BASE.B00104_INCLUDE, BASE.B00104_INCLUDE + b'\n' + CANDIDATE.B00105_INCLUDE, 1)
STAT_FIELDS = ('st_dev', 'st_ino', 'st_mode', 'st_uid', 'st_gid', 'st_nlink', 'st_size', 'st_atime', 'st_mtime', 'st_ctime', 'st_atime_ns', 'st_mtime_ns', 'st_ctime_ns')

def stat_view(value, **changes):
    result = {field: getattr(value, field) for field in STAT_FIELDS}
    result.update(changes)
    return SimpleNamespace(**result)

class B005BootAdmission(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='b00105-boot-fixture-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.active, self.backup, self.snippet4, self.snippet5 = (self.root / name for name in ('active.conf', 'backup.conf', 'b004.conf', 'b005.conf'))
        self.closed4, self.closed5 = INPUTS or (SYNTHETIC4, SYNTHETIC5)
        for path, data, mode in ((self.active, self.closed5, 0o600), (self.snippet4, SNIPPET4, 0o644), (self.snippet5, SNIPPET5, 0o644)):
            path.write_bytes(data)
            path.chmod(mode)
        for module in (BASE, CANDIDATE):
            self.enterContext(mock.patch.object(module, 'B00104_CLOSED_SHA256', digest(self.closed4)))
            self.enterContext(mock.patch.object(module, 'PR254_CLOSED_SNAPSHOTS', frozenset((digest(LEGACY),))))
        self.enterContext(mock.patch.object(CANDIDATE, 'B00105_CLOSED_SHA256', digest(self.closed5)))
        self.real_stat, self.real_fstat = os.stat, os.fstat
        self.enterContext(mock.patch.object(os, 'stat', side_effect=lambda *a, **kw: stat_view(self.real_stat(*a, **kw), st_uid=0, st_gid=0)))
        self.enterContext(mock.patch.object(os, 'fstat', side_effect=lambda *a: stat_view(self.real_fstat(*a), st_uid=0, st_gid=0)))

    def guarded(self):
        self.assertTrue(all(path.parent == self.root for path in (self.active, self.backup, self.snippet4, self.snippet5)))
        return CANDIDATE.guarded(self.active, self.backup, self.snippet4, self.snippet5)

    def denied_without_writes(self):
        def snapshot(path):
            return (os.path.lexists(path), path.read_bytes() if path.is_file() else None)
        active, backup = snapshot(self.active), snapshot(self.backup)
        self.assertNotEqual(self.guarded()[1], 0)
        self.assertEqual(snapshot(self.active), active)
        self.assertEqual(snapshot(self.backup), backup)

    def test_exact_b005_vhost_requires_both_pins_and_preserves_closed_gate(self):
        self.assertFalse(BASE.canonical_closed(self.closed5, self.snippet4))
        self.assertEqual(self.guarded(), ('PASS_GATE_CLOSED', 0))
        self.assertEqual(self.active.read_bytes(), self.closed5)
        self.assertFalse(os.path.lexists(self.backup))

    def test_existing_b004_closed_state_does_not_depend_on_b005_snippet(self):
        self.active.write_bytes(self.closed4)
        self.snippet5.unlink()
        self.assertEqual(BASE.guarded(self.active, self.backup, self.snippet4), ('PASS_GATE_CLOSED', 0))
        self.assertEqual(self.guarded(), ('PASS_GATE_CLOSED', 0))
        self.snippet4.write_bytes(SNIPPET4 + b'\n')
        self.denied_without_writes()

    def test_legacy_closed_and_exact_restore_remain_independent_of_both_includes(self):
        self.snippet4.unlink()
        self.snippet5.unlink()
        self.active.write_bytes(LEGACY)
        self.assertEqual(self.guarded(), ('PASS_GATE_CLOSED', 0))
        self.backup.write_bytes(LEGACY)
        self.backup.chmod(0o600)
        self.active.write_bytes(LEGACY.replace(BASE.GATE, BASE.COMMENT, 1))
        self.assertEqual(self.guarded(), ('PASS_RESTORED_GATE', 0))
        self.assertEqual(self.active.read_bytes(), LEGACY)
        self.assertEqual(stat.S_IMODE(self.active.stat().st_mode), 0o600)
        self.assertEqual(self.backup.read_bytes(), LEGACY)

    def test_untrusted_legacy_backup_remains_denied(self):
        self.backup.write_bytes(LEGACY)
        self.backup.chmod(0o600)
        self.active.write_bytes(LEGACY.replace(BASE.GATE, BASE.COMMENT, 1))
        for mode in (0o644, 0o666):
            self.backup.chmod(mode)
            self.assertEqual(self.guarded(), ('BLOCK_UNTRUSTED_BACKUP', 2))
        self.backup.chmod(0o600)
        self.backup.write_bytes(LEGACY + b'\n')
        self.assertEqual(self.guarded(), ('BLOCK_INVALID_BASELINE', 2))

    def test_unknown_vhost_changes_gate_opening_include_duplication_and_relocation_fail_closed(self):
        variants = [
            self.closed5 + b'\n',
            self.closed5.replace(BASE.GATE, BASE.COMMENT, 1),
            self.closed5.replace(BASE.GATE, b'return 200;', 1),
            self.closed5.replace(CANDIDATE.B00105_INCLUDE, CANDIDATE.B00105_INCLUDE * 2, 1),
            self.closed5.replace(CANDIDATE.B00105_INCLUDE, b'', 1) + CANDIDATE.B00105_INCLUDE,
            self.closed5.replace(BASE.B00104_INCLUDE, b'', 1),
            self.closed5 + b'\nlocation = /unreviewed { return 200; }\n',
        ]
        for data in variants:
            with self.subTest(bytes=len(data)):
                self.active.write_bytes(data)
                self.denied_without_writes()

    def test_each_missing_or_mutated_snippet_denies_b005_without_legacy_fallback(self):
        for path, original in ((self.snippet4, SNIPPET4), (self.snippet5, SNIPPET5)):
            for data in (original + b'\n', b'X' + original[1:], original[:-1]):
                path.write_bytes(data)
                self.denied_without_writes()
            path.unlink()
            self.denied_without_writes()
            path.write_bytes(original)
            path.chmod(0o644)

    def test_both_snippet_metadata_policies_reject_untrusted_modes_and_owners(self):
        for path, checker in ((self.snippet4, CANDIDATE.pinned_b00104_snippet), (self.snippet5, CANDIDATE.pinned_b00105_snippet)):
            for mode in (0o600, 0o644):
                path.chmod(mode)
                self.assertTrue(checker(path))
            for mode in (0o666, 0o664, 0o646, 0o777, 0o4644):
                path.chmod(mode)
                self.assertFalse(checker(path))
            path.chmod(0o644)
            for uid, gid in ((1001, 0), (0, 1001)):
                with mock.patch.object(os, 'fstat', side_effect=lambda fd, u=uid, g=gid: stat_view(self.real_fstat(fd), st_uid=u, st_gid=g)):
                    self.assertFalse(checker(path))

    def test_b005_symlink_hardlink_directory_and_fifo_are_denied_without_blocking(self):
        target = self.root / 'actual-b005.conf'
        self.snippet5.rename(target)
        self.snippet5.symlink_to(target)
        self.denied_without_writes()
        self.snippet5.unlink()
        os.link(target, self.snippet5)
        self.denied_without_writes()
        self.snippet5.unlink()
        self.snippet5.mkdir()
        self.denied_without_writes()
        self.snippet5.rmdir()
        os.mkfifo(self.snippet5)
        self.denied_without_writes()

    def test_b005_replacement_during_read_is_denied(self):
        real_read = os.read
        def replace_after_read(fd, size):
            data = real_read(fd, size)
            replacement = self.root / 'replacement.conf'
            replacement.write_bytes(SNIPPET5)
            replacement.chmod(0o644)
            os.replace(replacement, self.snippet5)
            return data
        with mock.patch.object(os, 'read', side_effect=replace_after_read):
            self.assertFalse(CANDIDATE.pinned_b00105_snippet(self.snippet5))

    def test_b005_same_inode_mutation_during_read_is_denied(self):
        real_read = os.read
        def mutate_after_read(fd, size):
            data = real_read(fd, size)
            before = self.real_stat(self.snippet5)
            self.snippet5.write_bytes(b'X' + SNIPPET5[1:])
            # Deterministic metadata change even on a filesystem whose clock
            # does not advance between two writes in the same scheduler tick.
            os.utime(self.snippet5, ns=(before.st_atime_ns, before.st_mtime_ns + 1000000))
            return data
        with mock.patch.object(os, 'read', side_effect=mutate_after_read):
            self.assertFalse(CANDIDATE.pinned_b00105_snippet(self.snippet5))

    def test_b005_read_errors_fail_closed(self):
        with mock.patch.object(os, 'read', side_effect=OSError('synthetic read failure')):
            self.assertFalse(CANDIDATE.pinned_b00105_snippet(self.snippet5))

    def test_prior_pr252_and_all_sixteen_upstream_transitions_are_preserved(self):
        old252 = HEADER + LEDGER + b'}\n'
        original = HEADER + LEDGER + b''.join(marker + b'\n        ' + prior + b'\n    }\n' for marker, prior in BASE.ALLOWED_UPSTREAM_TRANSITIONS) + b'}\n'
        for module in (BASE, CANDIDATE):
            with mock.patch.object(module, 'PR252_CLOSED_SNAPSHOTS', frozenset((digest(old252),))):
                self.assertTrue(module.canonical_closed(old252))
                self.assertFalse(module.canonical_closed(old252 + b'\n'))
            with mock.patch.object(module, 'ORIGINAL_CLOSED_SHA256', digest(original)):
                for bits in range(16):
                    data = original
                    for index, (marker, prior) in enumerate(BASE.ALLOWED_UPSTREAM_TRANSITIONS):
                        if bits & (1 << index):
                            start = data.index(marker)
                            end = data.index(b'\n    }', start)
                            data = data[:start] + data[start:end].replace(prior, BASE.NEW_PROXY, 1) + data[end:]
                    self.assertTrue(module.canonical_closed(data))
                self.assertFalse(module.canonical_closed(original + b'\n# unknown'))

    def test_closed_snapshots_reject_mismatched_current_window_in_both_directions(self):
        for active, window in ((LEGACY, self.closed4), (self.closed4, LEGACY),
                               (LEGACY, self.closed5), (self.closed5, LEGACY),
                               (self.closed4, self.closed5), (self.closed5, self.closed4)):
            with self.subTest(active=digest(active), window=digest(window)):
                self.active.write_bytes(active)
                self.backup.write_bytes(window)
                self.backup.chmod(0o600)
                self.assertEqual(self.guarded(), ('BLOCK_WINDOW_BASELINE_MISMATCH', 2))
                self.denied_without_writes()
        # The two installed-baseline directions are unchanged by B005 admission.
        for active, window in ((LEGACY, self.closed4), (self.closed4, LEGACY)):
            self.active.write_bytes(active)
            self.backup.write_bytes(window)
            self.assertEqual(BASE.guarded(self.active, self.backup, self.snippet4),
                             ('BLOCK_WINDOW_BASELINE_MISMATCH', 2))

    def test_matching_windows_accept_closed_and_restore_only_their_exact_open_snapshot(self):
        for module in (BASE, CANDIDATE):
            snapshots = (LEGACY, self.closed4) if module is BASE else (LEGACY, self.closed4, self.closed5)
            for closed in snapshots:
                with self.subTest(module=module.__name__, snapshot=digest(closed)):
                    self.active.write_bytes(closed)
                    self.backup.write_bytes(closed)
                    self.backup.chmod(0o600)
                    args = (self.active, self.backup, self.snippet4) if module is BASE else (self.active, self.backup, self.snippet4, self.snippet5)
                    self.assertEqual(module.guarded(*args), ('PASS_GATE_CLOSED', 0))
                    self.active.write_bytes(closed.replace(BASE.GATE, BASE.COMMENT, 1))
                    self.assertEqual(module.guarded(*args), ('PASS_RESTORED_GATE', 0))
                    self.assertEqual(self.active.read_bytes(), closed)
                    self.assertEqual(self.backup.read_bytes(), closed)
                    self.assertEqual(stat.S_IMODE(self.active.stat().st_mode), 0o600)

    def test_present_window_is_never_ignored_even_when_active_is_closed(self):
        self.backup.write_bytes(self.closed5)
        self.backup.chmod(0o644)
        self.assertEqual(self.guarded(), ('BLOCK_UNTRUSTED_BACKUP', 2))
        self.denied_without_writes()
        self.backup.chmod(0o600)
        self.backup.write_bytes(self.closed5 + b'\n# unreviewed window')
        self.assertEqual(self.guarded(), ('BLOCK_INVALID_BASELINE', 2))
        self.denied_without_writes()
        self.backup.unlink()
        self.backup.symlink_to(self.root / 'missing-window.conf')
        self.assertTrue(os.path.lexists(self.backup))
        self.assertEqual(self.guarded(), ('BLOCK_MISSING_BACKUP', 2))
        self.denied_without_writes()
        self.assertTrue(self.backup.is_symlink())

class ImmutableProvenance(unittest.TestCase):
    def test_manifest_pins_exact_source_and_both_snippets(self):
        self.assertEqual(digest(BASE_PATH.read_bytes()), MANIFEST['baselineGateSha256'])
        self.assertEqual(digest((HERE / 'gpt02-1782-failclosed-boot-precheck.candidate.py').read_bytes()), MANIFEST['candidateGateSha256'])
        self.assertEqual(CANDIDATE.B00104_CLOSED_SHA256, MANIFEST['activeB004VhostSha256'])
        self.assertEqual(CANDIDATE.B00105_CLOSED_SHA256, MANIFEST['proposedB005VhostSha256'])
        self.assertEqual(digest(SNIPPET4), CANDIDATE.B00104_SNIPPET_SHA256)
        self.assertEqual(digest(SNIPPET5), CANDIDATE.B00105_SNIPPET_SHA256)
        self.assertEqual(len(SNIPPET4), CANDIDATE.B00104_SNIPPET_SIZE)
        self.assertEqual(len(SNIPPET5), CANDIDATE.B00105_SNIPPET_SIZE)
        self.assertEqual(str(CANDIDATE.B00105_SNIPPET), MANIFEST['proposedInstalledSnippetPath'])
        self.assertEqual(str(CANDIDATE.BACKUP), MANIFEST['windowBackupPath'])
        self.assertEqual(str(CANDIDATE.BACKUP), '/etc/nginx/dev-ai-task.gpt02-1782-window-backup.conf')
        self.assertNotEqual(str(CANDIDATE.BACKUP), MANIFEST['historicalBackupPath'])
        self.assertEqual(MANIFEST['deltaBytes'], len(b'\n' + CANDIDATE.B00105_INCLUDE))
        self.assertNotIn(b'include ', SNIPPET5)

    def test_legacy_constants_and_protected_ledger_policy_are_identical(self):
        for name in ('GATE', 'COMMENT', 'LOCATION', 'PROXY', 'ORIGINAL_CLOSED_SHA256', 'PR252_CLOSED_SNAPSHOTS', 'PR254_CLOSED_SNAPSHOTS', 'PR254_PASSIVE_SYNC_BLOCK', 'PR254_SOURCE_EVENT_BLOCK', 'ACTIVE', 'BACKUP', 'NEW_PROXY', 'ALLOWED_UPSTREAM_TRANSITIONS', 'B00104_CLOSED_SHA256', 'B00104_SNIPPET_SHA256', 'B00104_SNIPPET_SIZE', 'B00104_SNIPPET', 'B00104_INCLUDE'):
            self.assertEqual(getattr(CANDIDATE, name), getattr(BASE, name), name)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', type=Path)
    parser.add_argument('--reviewed-vhost', type=Path)
    args, remaining = parser.parse_known_args()
    if bool(args.baseline) != bool(args.reviewed_vhost):
        parser.error('both read-only inputs must be provided together')
    if args.baseline:
        before, after = args.baseline.read_bytes(), args.reviewed_vhost.read_bytes()
        if digest(before) != MANIFEST['activeB004VhostSha256'] or digest(after) != MANIFEST['proposedB005VhostSha256']:
            parser.error('read-only inputs do not match the exact proposed pair')
        if before.replace(BASE.B00104_INCLUDE, BASE.B00104_INCLUDE + b'\n' + CANDIDATE.B00105_INCLUDE, 1) != after:
            parser.error('proposed vhost must be the exact adjacent 73-byte include addition')
        INPUTS = (before, after)
        print('Verified exact proposed DEV inputs; all test writes stay in temporary fixtures.', flush=True)
    unittest.main(argv=[__file__, *remaining], verbosity=2)
