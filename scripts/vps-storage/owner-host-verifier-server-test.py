import importlib.util
import json
import os
import socket
import tempfile
import threading
import unittest
from pathlib import Path

HERE = Path(__file__).parent
SPEC = importlib.util.spec_from_file_location("owner_host_verifier_server", HERE / "owner-host-verifier-server.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class OwnerHostVerifierServerTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        def execute(request):
            self.calls.append(request)
            return {"status": "owner-confirmed-worktree-removed", "resourceId": "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985", "resourceOperations": 1, "deletionEnabled": True}
        self.execute = execute

    def test_valid_request_returns_exact_one_target_execution_result(self):
        request = {"environment": "CST-DEV", "permitId": "permit"}
        result = MODULE.response_for_request(json.dumps(request).encode(), 1000, self.execute)
        self.assertTrue(result["ok"])
        self.assertEqual(result["code"], "OWNER_WORKTREE_REMOVED")
        self.assertEqual(result["result"]["resourceOperations"], 1)
        self.assertTrue(result["result"]["deletionEnabled"])
        self.assertEqual(self.calls, [request])

    def test_wrong_peer_uid_is_rejected_before_verifier(self):
        result = MODULE.response_for_request(b'{}', 0, self.execute)
        self.assertEqual(result["code"], "PEER_NOT_ALLOWED")
        self.assertEqual(self.calls, [])

    def test_oversized_and_malformed_requests_are_rejected(self):
        self.assertEqual(MODULE.response_for_request(b"x" * 4097, 1000, self.execute)["code"], "INVALID_REQUEST")
        self.assertEqual(MODULE.response_for_request(b"not-json", 1000, self.execute)["code"], "OWNER_VERIFICATION_FAILED")
        self.assertEqual(self.calls, [])

    def test_verifier_cannot_claim_resource_mutation(self):
        def unsafe(_):
            return {"status": "verified-noop-only", "resourceOperations": 0, "deletionEnabled": False}
        result = MODULE.response_for_request(b'{}', 1000, unsafe)
        self.assertFalse(result["ok"])
        self.assertEqual(result["resourceOperations"], 0)

    def test_socket_parent_requires_root_owned_exact_mode(self):
        with tempfile.TemporaryDirectory() as root:
            parent = Path(root) / "socket-dir"
            parent.mkdir(mode=0o750)
            os.chmod(parent, 0o750)
            path = parent / "verifier.sock"
            with self.assertRaisesRegex(RuntimeError, "socket parent custody"):
                MODULE.serve(socket_path=str(path), execute=self.execute)


if __name__ == "__main__":
    unittest.main(verbosity=2)
