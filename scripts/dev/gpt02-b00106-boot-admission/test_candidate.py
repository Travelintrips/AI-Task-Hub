import hashlib
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('candidate', Path(__file__).with_name('candidate.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
digest = lambda b: hashlib.sha256(b).hexdigest()

class CandidateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.active = Path(self.tmp.name) / 'active'
        self.backup = Path(self.tmp.name) / 'backup'
        self.backup_data = b'old trusted closed baseline'
        self.active_data = (m.GATE + b'\n' + m.LOCATION + b'\n' + m.PROXY + b'\n' +
                            m.B00104_INCLUDE + b'\n' + m.B00105_INCLUDE + b'\n' +
                            m.B00106_INCLUDE + b'\n' + m.PR254_PASSIVE_SYNC_BLOCK + b'\n' +
                            m.PR254_SOURCE_EVENT_BLOCK + b'\n')
        self.active.write_bytes(self.active_data)
        self.backup.write_bytes(self.backup_data)
        self.backup.chmod(0o600)
        self.enterContext(patch.object(m, 'B00106_CLOSED_SHA256', digest(self.active_data)))
        self.enterContext(patch.object(m, 'B00105_CLOSED_SHA256', digest(self.backup_data)))
        self.enterContext(patch.object(m, 'pinned_b00104_snippet', return_value=True))
        self.enterContext(patch.object(m, 'pinned_b00105_snippet', return_value=True))
        self.enterContext(patch.object(m, '_pinned_snippet', return_value=True))

    def guarded(self):
        real_stat = Path.stat
        backup = self.backup
        def root_owned(path, *args, **kwargs):
            result = real_stat(path, *args, **kwargs)
            if path == backup:
                values = list(result)
                values[4] = values[5] = 0
                return os.stat_result(values)
            return result
        # Pretend the old baseline is canonical after its separate pinned checks.
        real_canonical = m.canonical_closed
        with patch.object(Path, 'stat', root_owned), patch.object(m, 'canonical_closed', side_effect=lambda b, *args: True if b == self.backup_data else real_canonical(b, *args)):
            return m.guarded(self.active, self.backup)

    def test_exact_closed_pair_passes_without_rewriting(self):
        self.assertEqual(self.guarded(), ('PASS_GATE_CLOSED', 0))
        self.assertEqual(self.active.read_bytes(), self.active_data)
        self.assertEqual(self.backup.read_bytes(), self.backup_data)

    def test_active_drift_is_denied(self):
        self.active.write_bytes(self.active_data + b'# unexpected\n')
        self.assertEqual(self.guarded(), ('BLOCK_UNEXPECTED_ACTIVE_CHANGE', 2))

    def test_open_gate_is_denied(self):
        self.active.write_bytes(self.active_data.replace(m.GATE, m.COMMENT))
        self.assertEqual(self.guarded(), ('BLOCK_UNEXPECTED_ACTIVE_CHANGE', 2))

    def test_bad_snippet_is_denied(self):
        with patch.object(m, '_pinned_snippet', return_value=False):
            self.assertEqual(self.guarded(), ('BLOCK_UNEXPECTED_ACTIVE_CHANGE', 2))

    def test_backup_drift_is_denied(self):
        self.backup.write_bytes(b'unrecognized closed baseline')
        self.assertEqual(self.guarded(), ('BLOCK_INVALID_BASELINE', 2))

    def test_untrusted_backup_mode_is_denied(self):
        self.backup.chmod(0o644)
        self.assertEqual(self.guarded(), ('BLOCK_UNTRUSTED_BACKUP', 2))

if __name__ == '__main__':
    unittest.main(verbosity=2)
