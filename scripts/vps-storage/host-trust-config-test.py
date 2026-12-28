import base64
import hashlib
import json
import os
import tempfile
import unittest
from pathlib import Path
import importlib.util

HERE = Path(__file__).parent
SPEC = importlib.util.spec_from_file_location("host_trust_config", HERE / "host-trust-config.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

PREFIX = bytes.fromhex("302a300506032b6570032100")
DER = PREFIX + bytes(range(32))
PEM = "-----BEGIN PUBLIC KEY-----\n" + base64.b64encode(DER).decode() + "\n-----END PUBLIC KEY-----\n"


class HostTrustConfigTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        os.chmod(self.root, 0o750)
        self.path = self.root / "trusted-keys.json"
        self.payload = {
            "version": 1,
            "environment": "CST-DEV",
            "keys": [{
                "keyId": "owner-vps-storage-v3",
                "algorithm": "Ed25519",
                "publicKeyPem": PEM,
                "fingerprintSha256": hashlib.sha256(DER).hexdigest(),
            }],
        }
        self.write()

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, payload=None, mode=0o400):
        # Test setup must temporarily make an existing 0400 fixture writable.
        if self.path.exists() or self.path.is_symlink():
            os.chmod(self.path, 0o600)
        self.path.write_text(json.dumps(payload if payload is not None else self.payload))
        os.chmod(self.path, mode)

    def test_valid_root_owned_cst_dev_ed25519_key(self):
        result = MODULE.load_trust_config(str(self.path), expected_uid=os.getuid())
        self.assertEqual(result, {"environment": "CST-DEV", "keyCount": 1})

    def test_fingerprint_mismatch_rejected(self):
        bad = json.loads(json.dumps(self.payload))
        bad["keys"][0]["fingerprintSha256"] = "0" * 64
        self.write(bad)
        with self.assertRaisesRegex(ValueError, "fingerprint"):
            MODULE.load_trust_config(str(self.path), expected_uid=os.getuid())

    def test_wrong_environment_rejected(self):
        bad = json.loads(json.dumps(self.payload))
        bad["environment"] = "PROD"
        self.write(bad)
        with self.assertRaisesRegex(ValueError, "schema or scope"):
            MODULE.load_trust_config(str(self.path), expected_uid=os.getuid())

    def test_unknown_schema_field_rejected(self):
        bad = dict(self.payload, extra=True)
        self.write(bad)
        with self.assertRaisesRegex(ValueError, "schema or scope"):
            MODULE.load_trust_config(str(self.path), expected_uid=os.getuid())

    def test_insecure_file_mode_rejected(self):
        self.write(mode=0o444)
        with self.assertRaisesRegex(ValueError, "custody"):
            MODULE.load_trust_config(str(self.path), expected_uid=os.getuid())

    def test_symlink_rejected(self):
        target = self.root / "target"
        target.write_text(self.path.read_text())
        os.chmod(target, 0o400)
        self.path.unlink()
        self.path.symlink_to(target)
        with self.assertRaisesRegex(ValueError, "custody"):
            MODULE.load_trust_config(str(self.path), expected_uid=os.getuid())

    def test_duplicate_key_id_rejected(self):
        bad = json.loads(json.dumps(self.payload))
        bad["keys"].append(dict(bad["keys"][0]))
        self.write(bad)
        with self.assertRaisesRegex(ValueError, "key entry"):
            MODULE.load_trust_config(str(self.path), expected_uid=os.getuid())


    def test_noninteger_version_rejected(self):
        for version in (True, 1.0):
            with self.subTest(version=version):
                self.write(dict(self.payload, version=version))
                with self.assertRaisesRegex(ValueError, "schema or scope"):
                    MODULE.load_trust_config(str(self.path), expected_uid=os.getuid())

    def test_duplicate_json_member_rejected(self):
        raw = json.dumps(self.payload).replace('"version": 1', '"version": 1, "version": 1')
        os.chmod(self.path, 0o600)
        self.path.write_text(raw)
        os.chmod(self.path, 0o400)
        with self.assertRaisesRegex(ValueError, "duplicate JSON member"):
            MODULE.load_trust_config(str(self.path), expected_uid=os.getuid())


if __name__ == "__main__":
    unittest.main(verbosity=2)
