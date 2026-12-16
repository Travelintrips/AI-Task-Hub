#!/usr/bin/env python3
"""Offline contract for the dormant Issue 1968 panel. No service or network calls."""
import base64
import hashlib
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "b00105-boot-admission"
SOURCE = BASE / "gpt02-1782-failclosed-boot-precheck.candidate.py"
PATCH = HERE / "issue1968-hold.patch"
SNIPPET = HERE / "cst1968-owner-panel-hold-v3.conf"
PANEL = HERE / "index.html"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def candidate():
    with tempfile.TemporaryDirectory(prefix="issue1968-check-") as scratch:
        src = SOURCE.read_bytes()
        delta = PATCH.read_bytes()
        if sha(src) != "c1b854f64e35f6024316c280ddaa115a7bdfd48e7a392da0cf34f786b8dd852a":
            raise ValueError("Hub #283 source changed")
        if sha(delta) != "7e8a7894f47e9b9d3cfac8b77c4c39064c2c8658eb9f8feb47e8e4cd10a5caee":
            raise ValueError("Candidate patch changed")
        path = Path(scratch) / "boot-hub283.py"
        path.write_bytes(src)
        subprocess.run(
            ["patch", "--batch", "--forward", "--fuzz=0", "--silent", str(path)],
            cwd=scratch, input=delta, check=True, timeout=10,
        )
        if sha(path.read_bytes()) != "2e70ae0b61cc6f60c7cf58b1a9f314911cfb944beddaf22b3c248edd6ebaab98":
            raise ValueError("Unexpected candidate bytes")
        return load("panel_hold_fixture", path)


prior = load("hub283_fixtures", BASE / "test_boot_admission.py")
guard = candidate()


class PanelContract(unittest.TestCase):
    def test_only_the_status_page_and_five_closed_locations(self):
        raw = SNIPPET.read_bytes()
        self.assertEqual(len(raw), guard.PANEL_SNIPPET_SIZE)
        self.assertEqual(sha(raw), guard.PANEL_SNIPPET_SHA256)
        text = raw.decode()
        prefix = "/gpt02-owner-approval/issue1968"
        api = "/api/auth/issue1968/owner-otp/"
        self.assertEqual(re.findall(r"^location = (\S+) \{", text, re.M), [
            prefix, prefix + "/assets/panel.js", prefix + "/assets/panel.css",
            api + "status", api + "issue", api + "confirm",
        ])
        blocks = text.split("\nlocation = ")[1:]
        self.assertIn("limit_except GET { deny all; }", blocks[0])
        self.assertIn("alias /var/www/cst1968-owner-panel-hold-v3/index.html;", blocks[0])
        for block in blocks:
            self.assertIn('Cache-Control "no-store" always;', block)
        for block in blocks[1:]:
            self.assertIn("""return 503 '{"status":"HOLD","otpEnabled":false,"approvalEnabled":false}';""", block)
        self.assertNotRegex(text, r"(?m)^\s*(?:proxy_pass|fastcgi_pass|include|rewrite|listen)\s")

    def test_no_login_form_script_or_connections(self):
        html = PANEL.read_bytes()
        self.assertEqual(sha(html), "9a35d71e443e802d8633ebc9bd940bbbfcb4d1e8f2695b9965d45084fbe7ce07")
        self.assertIn("OTP nonaktif", html.decode())
        self.assertNotRegex(html.decode(), r"(?i)<(script|iframe|form|input|button|a|link|object)\b")
        style = html.split(b"<style>")[1].split(b"</style>")[0]
        digest = base64.b64encode(hashlib.sha256(style).digest()).decode()
        text = SNIPPET.read_text()
        for directive in ("style-src 'sha256-" + digest + "'", "script-src 'none'",
                          "connect-src 'none'", "form-action 'none'", "frame-ancestors 'none'"):
            self.assertIn(directive, text)

    def test_original_policy_and_panel_pins(self):
        self.assertEqual(guard.B00105_CLOSED_SHA256, prior.CANDIDATE.B00105_CLOSED_SHA256)
        self.assertEqual(guard.PANEL_CLOSED_SHA256, "4d89023acf79a51f4946d2b06409aec9bfbff3f48e16c5fa9337ce416fb15b28")
        self.assertEqual(guard.PANEL_OFFSET, 198)
        self.assertEqual(guard.PANEL_SNIPPET.name, SNIPPET.name)
        self.assertEqual(guard.PANEL_INCLUDE, b"    include " + bytes(guard.PANEL_SNIPPET) + b";\n")
        for key in ("GATE", "LOCATION", "PROXY", "COMMENT", "BACKUP", "ACTIVE",
                    "B00104_SNIPPET_SHA256", "B00105_SNIPPET_SHA256"):
            self.assertEqual(getattr(guard, key), getattr(prior.CANDIDATE, key))


class TransitionFixtures(unittest.TestCase):
    """Stop between file replacements. Only temporary copies may be restored."""

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory(prefix="panel-pair-")))
        self.site = self.root / "site.conf"
        self.backup = self.root / "window.conf"
        self.s4, self.s5, self.panel = [self.root / s for s in ("four", "five", "panel")]
        for p, data in [(self.s4, prior.SNIPPET4), (self.s5, prior.SNIPPET5),
                        (self.panel, SNIPPET.read_bytes())]:
            p.write_bytes(data)
            p.chmod(0o644)
        # Substitute synthetic vhost digests and fixture paths only in this process.
        self.old = prior.SYNTHETIC5
        at = self.old.index(guard.B00105_INCLUDE)
        self.new = self.old[:at] + guard.PANEL_INCLUDE + self.old[at:]
        for key, value in (("PANEL_OFFSET", at), ("PANEL_SNIPPET", self.panel),
                           ("B00105_CLOSED_SHA256", sha(self.old)),
                           ("PANEL_CLOSED_SHA256", sha(self.new))):
            self.enterContext(mock.patch.object(guard, key, value))
        real_stat, real_fstat = os.stat, os.fstat
        for name, fn in (("stat", real_stat), ("fstat", real_fstat)):
            def simulated_owner(*args, _real=fn, **kwargs):
                return prior.stat_view(_real(*args, **kwargs), st_uid=0, st_gid=0)
            self.enterContext(mock.patch.object(os, name, side_effect=simulated_owner))

    def write_fixture(self, dest, data):
        self.assertIn(dest, (self.site, self.backup))
        tmp = self.root / "next"
        tmp.write_bytes(data)
        tmp.chmod(0o600)
        tmp.replace(dest)

    def check(self):
        return guard.guarded(self.site, self.backup, self.s4, self.s5)

    def seed(self, data):
        for path in (self.site, self.backup):
            self.write_fixture(path, data)
        self.assertEqual(self.check(), ("PASS_GATE_CLOSED", 0))

    def interrupt(self, before, after, first):
        self.seed(before)
        self.write_fixture(first, after)
        mixed = self.site.read_bytes(), self.backup.read_bytes()
        self.assertEqual(self.check(), ("BLOCK_WINDOW_BASELINE_MISMATCH", 2))
        self.assertEqual((self.site.read_bytes(), self.backup.read_bytes()), mixed)
        # Explicit operator rollback in a fixture. The live guard never grants
        # permission for a mixed pair and this test is not automatic recovery.
        self.write_fixture(first, before)
        self.assertEqual(self.check(), ("PASS_GATE_CLOSED", 0))
        self.assertEqual((self.site.read_bytes(), self.backup.read_bytes()), (before, before))

    def test_interrupted_add_site_first(self):
        self.interrupt(self.old, self.new, self.site)

    def test_interrupted_add_backup_first(self):
        self.interrupt(self.old, self.new, self.backup)

    def test_interrupted_remove_site_first(self):
        self.interrupt(self.new, self.old, self.site)

    def test_interrupted_remove_backup_first(self):
        self.interrupt(self.new, self.old, self.backup)

    def test_panel_needs_its_own_matching_backup(self):
        self.seed(self.new)
        self.backup.unlink()
        self.assertEqual(self.check(), ("BLOCK_MISSING_BACKUP", 2))
        self.assertFalse(self.backup.exists())

    def test_prior_site_does_not_require_panel(self):
        self.panel.unlink()
        self.seed(self.old)

    def test_missing_or_changed_include_stays_blocked(self):
        self.seed(self.new)
        for p in [self.s4, self.s5, self.panel]:
            original = p.read_bytes()
            p.unlink()
            self.assertNotEqual(self.check()[1], 0)
            p.write_bytes(original[:-1] + b"!")
            self.assertNotEqual(self.check()[1], 0)
            p.write_bytes(original)
            p.chmod(0o644)
            self.assertEqual(self.check()[1], 0)

    def test_other_change_is_never_auto_restored(self):
        self.seed(self.new)
        self.write_fixture(self.site, self.new + b" ")
        self.assertNotEqual(self.check()[1], 0)
        self.assertEqual(self.site.read_bytes(), self.new + b" ")


if __name__ == "__main__":
    unittest.main(verbosity=2)
