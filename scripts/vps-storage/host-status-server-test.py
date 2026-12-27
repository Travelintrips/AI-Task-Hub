import socket
import unittest
from pathlib import Path
import importlib.util
base = Path(__file__).parent
spec = importlib.util.spec_from_file_location('host_status_server', base / 'host-status-server.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class HostStatusServerTests(unittest.TestCase):
    def test_socketpair_status_request_is_status_only(self):
        left, right = socket.socketpair()
        try:
            left.sendall(b'{"op":"status","protocol":1}')
            module.handle_client(right, {__import__('os').getuid()}, 'valid')
            import json
            result = json.loads(left.recv(2048))
            self.assertTrue(result['ok'])
            self.assertEqual(result['code'], 'STATUS_ONLY')
            self.assertEqual(result['destructiveOperations'], 0)
        finally:
            left.close()
            right.close()

    def test_socketpair_delete_request_is_rejected(self):
        left, right = socket.socketpair()
        try:
            left.sendall(b'{"op":"delete","protocol":1}')
            module.handle_client(right, {__import__('os').getuid()}, 'valid')
            import json
            result = json.loads(left.recv(2048))
            self.assertFalse(result['ok'])
            self.assertEqual(result['code'], 'INVALID_REQUEST')
            self.assertEqual(result['destructiveOperations'], 0)
        finally:
            left.close()
            right.close()
    def test_default_server_status_does_not_claim_trust_ready(self):
        left, right = socket.socketpair()
        try:
            left.sendall(b'{"op":"status","protocol":1}')
            module.handle_client(right, {__import__('os').getuid()})
            import json
            result = json.loads(left.recv(2048))
            self.assertFalse(result['ok'])
            self.assertEqual(result['code'], 'AUTHORITY_NOT_READY')
            self.assertEqual(result['destructiveOperations'], 0)
        finally:
            left.close()
            right.close()

if __name__ == '__main__':
    unittest.main(verbosity=2)
