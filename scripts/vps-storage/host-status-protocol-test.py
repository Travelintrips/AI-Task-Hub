import json
import unittest
from pathlib import Path
import importlib.util

path = Path(__file__).with_name("host-status-protocol.py")
spec = importlib.util.spec_from_file_location("host_status_protocol", path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class HostStatusProtocolTests(unittest.TestCase):
    def test_status_only_success_has_zero_destructive_operations(self):
        result = module.response_for_bytes(b'{"op":"status","protocol":1}', 1000, {1000}, "valid")
        self.assertTrue(result["ok"])
        self.assertEqual(result["code"], "STATUS_ONLY")
        self.assertEqual(result["environment"], "CST-DEV")
        self.assertEqual(result["destructiveOperations"], 0)
        self.assertEqual(result["executor"], "not-installed")

    def test_rejects_untrusted_peer(self):
        result = module.response_for_bytes(b'{"op":"status","protocol":1}', 1001, {1000}, "valid")
        self.assertEqual(result["code"], "PEER_NOT_ALLOWED")
        self.assertEqual(result["destructiveOperations"], 0)

    def test_rejects_non_status_request(self):
        for request in [
            b'{"op":"delete","protocol":1}',
            b'{"op":"status","protocol":2}',
            b'{"op":"status","protocol":1,"path":"/etc/passwd"}',
        ]:
            result = module.response_for_bytes(request, 1000, {1000}, "valid")
            self.assertEqual(result["code"], "INVALID_REQUEST")

    def test_rejects_unready_trust_config(self):
        result = module.response_for_bytes(b'{"op":"status","protocol":1}', 1000, {1000}, "missing")
        self.assertEqual(result["code"], "AUTHORITY_NOT_READY")

    def test_rejects_malformed_and_oversized_payloads(self):
        self.assertEqual(module.response_for_bytes(b"{", 1000, {1000}, "valid")["code"], "INVALID_REQUEST")
        self.assertEqual(module.response_for_bytes(b"x" * 1025, 1000, {1000}, "valid")["code"], "REQUEST_TOO_LARGE")


if __name__ == "__main__":
    unittest.main(verbosity=2)
