#!/usr/bin/env python3
from __future__ import annotations

import contextlib
import importlib.util
import io
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

SPEC = importlib.util.spec_from_file_location(
    "issue1968_openclaw_identity_snapshot_generator",
    Path(__file__).with_name("issue1968-openclaw-snapshot-generator.py"),
)
GENERATOR = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(GENERATOR)


class IdentitySnapshotGeneratorCandidateTests(unittest.TestCase):
    def test_generator_is_default_off_and_does_not_open_source(self):
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr):
            with mock.patch.dict(os.environ, {}, clear=True):
                with mock.patch.object(sys, "argv", ["identity-snapshot-generator"]):
                    self.assertEqual(GENERATOR.main(), 78)
        self.assertIn("SNAPSHOT_GENERATOR_DEFAULT_OFF", stderr.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=2)
