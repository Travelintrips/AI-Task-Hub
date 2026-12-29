"""Linux-only local tests. Kill only the disposable writer by abrupt self-exit."""
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("hold", HERE / "test_hold.py")
hold = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hold)
recovery = hold.load("recovery", HERE / "recovery.py")
guard = hold.guard


def run_child(fn, stop=None):
    # No exception handler or context manager can repair these writes on exit.
    pid = os.fork()
    if not pid:
        try:
            original = os.replace
            def interrupt(src, dst):
                original(src, dst)
                if Path(src).name == stop:
                    os._exit(79)
            with mock.patch.object(os, "replace", side_effect=interrupt):
                fn()
            os._exit(0)
        except BaseException:
            os._exit(24)
    return os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])


class Recovery(unittest.TestCase):
    def setUp(self):
        hold.TransitionFixtures.setUp(self)
        # Path.lstat can call os.lstat directly, independently of os.stat.
        # Preserve the real mode, file type and inode for these temporary copies.
        real_lstat = os.lstat

        def fixture_lstat(path, *args, **kwargs):
            info = real_lstat(path, *args, **kwargs)
            if isinstance(path, (Path, str)) and Path(path).is_relative_to(self.root):
                return hold.prior.stat_view(info, st_uid=0, st_gid=0)
            return info

        self.enterContext(mock.patch.object(os, "lstat", side_effect=fixture_lstat))
        self.work = self.root / "private"
        self.work.mkdir(mode=0o700)
        self.work.chmod(0o700)
        self.html = self.root / "page"
        self.html.write_bytes(hold.PANEL.read_bytes())
        self.html.chmod(0o644)
        self.site = self.root / "sites" / "site"
        self.site.parent.mkdir(mode=0o700)
        self.initialize(self.old)

    def initialize(self, data):
        for p, mode in zip((self.site, self.backup), recovery.MODES):
            p.write_bytes(data)
            p.chmod(mode)

    def tx(self):
        return recovery.Transition(guard, self.site, self.backup, self.s4, self.s5,
                                   self.html, self.work)

    def pair(self):
        return self.site.read_bytes(), self.backup.read_bytes()

    def check(self):
        return guard.guarded(self.site, self.backup, self.s4, self.s5)

    def interrupted(self, add=True, first=0, point=None):
        self.initialize(self.old if add else self.new)
        self.assertEqual(run_child(lambda: self.tx().change(add, first),
                                   point or f"new{first}"), 79)

    def restored(self, original):
        self.assertEqual(run_child(lambda: self.tx().recover()), 0)
        self.assertEqual(self.pair(), (original, original))
        self.assertEqual(self.check(), ("PASS_GATE_CLOSED", 0))
        self.assertEqual(self.tx().recover(), "unchanged")
        self.assertFalse(os.path.lexists(self.tx().pending))

    def scenario(self, add, first):
        self.interrupted(add, first)
        self.assertEqual(self.check(), ("BLOCK_WINDOW_BASELINE_MISMATCH", 2))
        self.restored(self.old if add else self.new)

    def test_add_site_first(self):
        self.scenario(True, 0)

    def test_add_backup_first(self):
        self.scenario(True, 1)

    def test_remove_site_first(self):
        self.scenario(False, 0)

    def test_remove_backup_first(self):
        self.scenario(False, 1)

    def test_after_both_replacements_before_commit(self):
        self.interrupted(point="new1")
        self.assertEqual(self.pair(), (self.new, self.new))
        self.restored(self.old)

    def test_interrupted_rollback_can_restart(self):
        self.interrupted(False, 1, "new0")
        self.assertEqual(run_child(lambda: self.tx().recover(), "undo0"), 79)
        self.assertNotEqual(*self.pair())
        self.restored(self.new)

    def test_commit_and_reverse(self):
        for add, result in ((True, self.new), (False, self.old)):
            self.assertEqual(self.tx().change(add), "committed")
            self.assertEqual(self.tx().recover(), "unchanged")
            self.assertEqual(self.pair(), (result, result))
            self.assertEqual(self.check(), ("PASS_GATE_CLOSED", 0))

    def test_intent_published_before_first_change(self):
        real = os.rename
        def stop(src, dst):
            real(src, dst)
            raise InterruptedError
        with mock.patch.object(os, "rename", side_effect=stop):
            with self.assertRaises(InterruptedError):
                self.tx().change(True)
        self.restored(self.old)

    def blocked(self):
        before = self.pair()
        with self.assertRaises((recovery.Blocked, OSError, ValueError)):
            self.tx().recover()
        self.assertEqual(self.pair(), before)

    def test_mismatch_without_journal(self):
        self.site.write_bytes(self.new)
        self.blocked()

    def test_changed_file(self):
        self.interrupted()
        self.site.write_bytes(self.new + b" ")
        self.blocked()

    def test_same_content_new_file(self):
        self.interrupted()
        replacement = self.root / "other"
        replacement.write_bytes(self.new)
        replacement.chmod(0o644)
        replacement.replace(self.site)
        self.blocked()

    def test_unreadable_intent(self):
        self.interrupted()
        (self.tx().pending / "intent").write_bytes(b"{")
        self.blocked()

    def test_changed_intent(self):
        self.interrupted()
        intent = self.tx().pending / "intent"
        intent.write_bytes(intent.read_bytes() + b" ")
        self.blocked()

    def test_rollback_refuses_a_link_in_place_of_a_file(self):
        self.interrupted()
        undo = self.tx().pending / "undo0"
        saved = self.work / "saved"
        undo.rename(saved)
        undo.symlink_to(saved)
        self.blocked()

    def test_mismatched_backup_mode(self):
        self.interrupted()
        self.backup.chmod(0o644)
        self.blocked()

    def test_direct_lstat_fixture_preserves_file_type_and_mode(self):
        with mock.patch.object(Path, "lstat", lambda p: os.lstat(p)):
            self.assertEqual(self.tx().recover(), "unchanged")
            self.work.chmod(0o755)
            self.blocked()

    def test_untrusted_directory_owner_stays_blocked(self):
        stat_entry = Path.lstat
        def wrong_owner(path):
            info = stat_entry(path)
            if path == self.work:
                return hold.prior.stat_view(info, st_uid=1001)
            return info
        with mock.patch.object(Path, "lstat", wrong_owner):
            self.blocked()

    def test_non_private_workspace(self):
        self.work.chmod(0o755)
        self.blocked()

    def test_lock_is_released_after_writer_dies_before_sync(self):
        self.interrupted()
        self.assertEqual(run_child(lambda: self.tx().recover(), "undo0"), 79)
        self.restored(self.old)

    def test_wrong_mode(self):
        self.interrupted()
        (self.tx().pending / "intent").chmod(0o644)
        self.blocked()

    def test_incomplete_undo_set_does_not_restore_only_one(self):
        self.interrupted(point="new1")
        (self.tx().pending / "undo1").unlink()
        self.blocked()

    def test_corrupted_undo(self):
        self.interrupted()
        (self.tx().pending / "undo0").write_bytes(self.new)
        self.blocked()

    def test_missing_panel(self):
        self.interrupted()
        self.panel.unlink()
        self.blocked()

    def test_html_drift(self):
        self.interrupted()
        self.html.write_bytes(b"changed")
        self.blocked()

    def test_prior_include_drift(self):
        self.interrupted()
        self.s4.write_bytes(b"changed")
        self.blocked()

    def test_other_writer_holds_lock(self):
        with self.tx().locked():
            self.blocked()

    def test_second_writer_cannot_replace_intent(self):
        self.interrupted()
        before = self.pair()
        with self.assertRaises(recovery.Blocked):
            self.tx().change(False)
        self.assertEqual(self.pair(), before)
        self.restored(self.old)

    def test_failure_to_stage_changes_nothing(self):
        with mock.patch.object(recovery, "stage", side_effect=OSError):
            with self.assertRaises(OSError):
                self.tx().change(True)
        self.assertEqual(self.pair(), (self.old, self.old))
        self.assertEqual(self.tx().recover(), "unchanged")

    def test_recovery_refuses_replayed_finished_journal(self):
        self.interrupted()
        self.restored(self.old)
        self.tx().change(True)
        next(self.work.glob("recovered-*")).rename(self.tx().pending)
        self.blocked()


if __name__ == "__main__":
    unittest.main(verbosity=2)
