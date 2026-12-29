import importlib.util
import json
import os
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).parent
SPEC = importlib.util.spec_from_file_location("owner_host_verifier", HERE / "owner-host-verifier.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class FakeCursor:
    def __init__(self, row):
        self.row = row
        self.fetch_index = 0
        self.statements = []
    def __enter__(self):
        return self
    def __exit__(self, *_):
        return False
    def execute(self, sql, params=None):
        self.statements.append((sql, params))
    def fetchone(self):
        self.fetch_index += 1
        if self.row is None:
            return None
        if len(self.row) >= 15:
            return self.row[:10] if self.fetch_index == 1 else self.row[10:]
        return self.row


class FakeConnection:
    def __init__(self, row):
        self.cur = FakeCursor(row)
        self.closed = False
    def cursor(self):
        return self.cur
    def close(self):
        self.closed = True


class OwnerHostVerifierTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.now = datetime.now(timezone.utc)
        self.fingerprint = "a" * 64
        self.permit_id = str(uuid.uuid4())
        self.nonce = str(uuid.uuid4())
        self.user_id = "12345"
        self.email = "owner@example.com"
        self.generated = self.now.isoformat()
        self.inventory = {
            "readOnly": True,
            "generatedAt": self.generated,
            "categories": [{
                "id": "dev-artifacts",
                "items": [{
                    "id": MODULE.PILOT_TARGET,
                    "protected": True,
                    "resourceFingerprint": self.fingerprint,
                }],
            }],
        }
        self.inventory_file = self.root / "inventory.json"
        self.inventory_file.write_text(json.dumps(self.inventory))
        self.dsn_file = self.root / "reader.dsn"
        self.dsn_file.write_text("postgresql://reader:password@localhost/postgres")
        self.ca_file = self.root / "reader-ca.pem"
        self.ca_file.write_text("-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----\n")
        for path in (self.inventory_file, self.dsn_file, self.ca_file):
            os.chmod(path, 0o600)
        self.request = {
            "environment": "CST-DEV",
            "category": "dev-artifacts",
            "resourceId": MODULE.PILOT_TARGET,
            "resourceFingerprint": self.fingerprint,
            "inventoryGeneratedAt": self.generated,
            "previewDigest": MODULE.preview_digest(
                self.inventory, "dev-artifacts", MODULE.PILOT_TARGET, self.fingerprint
            ),
            "permitId": self.permit_id,
            "nonce": self.nonce,
            "identityCompany": "@NULL@",
        }
        self.row = (
            self.permit_id, self.nonce, "CST-DEV", self.request["previewDigest"],
            self.fingerprint, "vps-storage-panel:" + self.user_id, self.email,
            self.now - timedelta(seconds=30), self.now + timedelta(seconds=90),
            self.now - timedelta(seconds=29), self.user_id, self.email,
            "super_admin", True, "active", "@NULL@",
        )
        self.connection = FakeConnection(self.row)
        self.connect_calls = []
        def connect(dsn, ca):
            self.connect_calls.append((dsn, ca))
            return self.connection
        self.connect = connect

    def tearDown(self):
        self.tmp.cleanup()

    def verify(self, request=None, row=None):
        if row is not None:
            self.connection = FakeConnection(row)
        return MODULE.verify_owner_confirmation(
            request or self.request,
            self.connect,
            now=self.now,
            dsn_file=self.dsn_file,
            ca_file=self.ca_file,
            inventory_file=self.inventory_file,
            fingerprint_fn=lambda category, resource_id: self.fingerprint,
            expected_uid=os.getuid(),
        )

    def test_valid_consumed_google_owner_confirmation_is_verified_but_noop(self):
        result = self.verify()
        self.assertEqual(result["status"], "verified-noop-only")
        self.assertEqual(result["owner"], self.email)
        self.assertEqual(result["resourceOperations"], 0)
        self.assertFalse(result["deletionEnabled"])
        self.assertEqual(len(self.connect_calls), 1)
        sql = " ".join(statement for statement, _ in self.connection.cur.statements)
        self.assertIn("BEGIN READ ONLY", sql)
        self.assertIn("vps_storage_private.deletion_permit_nonces", sql)
        self.assertIn("ai_task_vps.identity_company", sql)
        self.assertIn("public.users", sql)
        self.assertTrue(self.connection.closed)

    def test_wrong_resource_or_environment_is_rejected_before_database(self):
        for key, value in (("environment", "PROD"), ("category", "docker-images"),
                           ("resourceId", "/etc/passwd")):
            request = dict(self.request, **{key: value})
            with self.subTest(key=key):
                with self.assertRaises(ValueError):
                    self.verify(request)
        self.assertEqual(self.connect_calls, [])

    def test_changed_live_fingerprint_is_rejected_before_database(self):
        with self.assertRaisesRegex(ValueError, "fingerprint"):
            MODULE.verify_owner_confirmation(
                self.request, self.connect, now=self.now,
                dsn_file=self.dsn_file, ca_file=self.ca_file,
                inventory_file=self.inventory_file,
                fingerprint_fn=lambda *_: "b" * 64, expected_uid=os.getuid(),
            )
        self.assertEqual(self.connect_calls, [])

    def test_stale_inventory_is_rejected_before_database(self):
        stale = dict(self.inventory, generatedAt=(self.now - timedelta(hours=4)).isoformat())
        self.inventory_file.write_text(json.dumps(stale))
        with self.assertRaisesRegex(ValueError, "changed or expired"):
            self.verify()
        self.assertEqual(self.connect_calls, [])

    def test_missing_or_inactive_owner_row_is_rejected(self):
        cases = ((None, "no matching consumed active Google Owner confirmation"),
                 (self.row[:13] + (False, "inactive", "@NULL@"), "Owner identity or consumed permit mismatch"))
        for row, expected in cases:
            with self.subTest(row_present=row is not None):
                self.connection = FakeConnection(row)
                with self.assertRaisesRegex(ValueError, expected):
                    MODULE.verify_owner_confirmation(
                        self.request, self.connect, now=self.now,
                        dsn_file=self.dsn_file, ca_file=self.ca_file,
                        inventory_file=self.inventory_file,
                        fingerprint_fn=lambda category, resource_id: self.fingerprint,
                        expected_uid=os.getuid(),
                    )
        self.assertTrue(self.connection.closed)

    def test_reader_credentials_reject_symlink_and_permissive_mode(self):
        saved = self.dsn_file
        link = self.root / "reader-link"
        link.symlink_to(saved)
        with self.assertRaisesRegex(ValueError, "custody"):
            MODULE._read_root_file(link, expected_uid=os.getuid())
        os.chmod(saved, 0o644)
        with self.assertRaisesRegex(ValueError, "custody"):
            MODULE._read_root_file(saved, expected_uid=os.getuid())


if __name__ == "__main__":
    unittest.main(verbosity=2)
