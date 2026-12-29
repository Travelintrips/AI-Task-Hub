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
        def verify(request):
            self.calls.append(request)
            return {"status": "verified-noop-only", "resourceOperations": 0, "deletionEnabled": False}
        self.verify = verify

    def test_valid_request_returns_readonly_verified_result(self):
        request = {"environment": "CST-DEV", "permitId": "permit"}
        result = MODULE.response_for_request(json.dumps(request).encode(), 1000, self.verify)
        self.assertTrue(result["ok"])
        self.assertEqual(result["code"], "OWNER_VERIFIED_NOOP")
        self.assertEqual(result["result"]["resourceOperations"], 0)
        self.assertFalse(result["result"]["deletionEnabled"])
        self.assertEqual(self.calls, [request])

    def test_wrong_peer_uid_is_rejected_before_verifier(self):
        result = MODULE.response_for_request(b'{}', 0, self.verify)
        self.assertEqual(result["code"], "PEER_NOT_ALLOWED")
        self.assertEqual(self.calls, [])

    def test_oversized_and_malformed_requests_are_rejected(self):
        self.assertEqual(MODULE.response_for_request(b"x" * 4097, 1000, self.verify)["code"], "INVALID_REQUEST")
        self.assertEqual(MODULE.response_for_request(b"not-json", 1000, self.verify)["code"], "OWNER_VERIFICATION_FAILED")
        self.assertEqual(self.calls, [])

    def test_verifier_cannot_claim_resource_mutation(self):
        def unsafe(_):
            return {"resourceOperations": 1, "deletionEnabled": True}
        result = MODULE.response_for_request(b'{}', 1000, unsafe)
        self.assertFalse(result["ok"])
        self.assertEqual(result["resourceOperations"], 0)

    def test_socket_parent_requires_root_owned_exact_mode(self):
        with tempfile.TemporaryDirectory() as root:
            parent = Path(root) / "socket-dir"
            parent.mkdir(mode=0o750)
            os.chmod(parent, 0o750)
            os.chown(parent, 0, os.getgid())
            path = parent / "verifier.sock"
            original = MODULE.Path
            class FakePath(original):
                def __new__(cls, value):
                    if value == MODULE.SOCKET_PATH:
                        return original(path)
                    return original(value)
            MODULE.Path = FakePath
            try:
                with self.assertRaises(RuntimeError):
                    MODULE.serve(verify=self.verify)
            finally:
                MODULE.Path = original


if __name__ == "__main__":
    unittest.main(verbosity=2)
