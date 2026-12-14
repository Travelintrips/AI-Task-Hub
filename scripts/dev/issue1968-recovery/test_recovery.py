import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import recovery as r


class Closure(unittest.TestCase):
    def run_case(self, broken=None, bad_marker=None):
        stops, states, markers = [], [], []

        def remove(folder, name):
            markers.append((folder, name))
            if len(markers) == bad_marker:
                raise PermissionError("not-for-journal")

        def cmd(*args):
            if args[0] == "/usr/bin/ss":
                return b"open" if broken == "port" else b""
            if args[1] == "stop":
                stops.append(args[2])
                if broken == len(stops):
                    raise TimeoutError("not-for-journal")
                return b""
            states.append(args[2])
            return b"active\n" if broken == "active" else b"inactive\n"

        result = r.close(remove, cmd)
        self.assertEqual(stops, list(r.UNITS))
        self.assertEqual(states, list(r.UNITS))
        self.assertEqual(markers, list(r.MARKERS))
        self.assertEqual(len(stops), 6)
        self.assertEqual(result["localShutdownObserved"], broken is None and bad_marker is None)
        self.assertNotIn("not-for-journal", str(result))
        for key in ("databaseReconciled", "activationAuthorized", "releaseAuthorized", "workerDispatchAuthorized"):
            self.assertFalse(result[key])

    def test_no_implicit_authority(self):
        self.run_case()

    def test_all_stop_timeouts(self):
        for i in range(1, 7):
            self.run_case(i)

    def test_all_marker_failures(self):
        for i in range(1, 5):
            self.run_case(bad_marker=i)

    def test_listener_or_unit_survives(self):
        self.run_case("port")
        self.run_case("active")

    @unittest.skipUnless(os.getuid() == 0, "root-owned disposable directory required")
    def test_actual_marker_custody_and_restart(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(r, "ROOT", tmp):
            d = Path(tmp)
            history = d / "activation-input.json"
            history.write_bytes(b"{malformed")
            paths = [d / a / b for a, b in r.MARKERS]
            for p in paths:
                p.parent.mkdir(exist_ok=True)
                p.write_bytes(r.VALUE)
                p.chmod(0o600)
            paths[0].unlink()
            paths[0].symlink_to(history)
            paths[1].write_bytes(b"bad")
            os.link(paths[2], d / "other")
            def fake(*cmd):
                return b"inactive\n" if cmd[1] == "show" else b""
            self.assertEqual(r.close(r.revoke, fake)["failures"], ["MARKER_0", "MARKER_1", "MARKER_2"])
            self.assertFalse(paths[3].exists())
            self.assertTrue(paths[0].is_symlink())
            self.assertEqual(paths[1].read_bytes(), b"bad")
            self.assertEqual(paths[2].read_bytes(), r.VALUE)
            paths[0].unlink()
            paths[1].unlink()
            (d / "other").unlink()
            for _ in range(2):
                self.assertTrue(r.close(r.revoke, fake)["localShutdownObserved"])
            self.assertEqual(history.read_bytes(), b"{malformed")


if __name__ == "__main__":
    unittest.main()
