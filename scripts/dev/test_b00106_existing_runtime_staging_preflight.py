"""Source-only negative tests: no root files, secrets, DB, mail or deployments."""
import base64
import copy
import hashlib
import importlib.util
import unittest
from pathlib import Path

HERE = Path(__file__).parent
MODULE = HERE / "b00106-existing-runtime-staging-preflight.py"
spec = importlib.util.spec_from_file_location("b00106_staged", MODULE)
pre = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pre)

SOURCE = b"test-only DEV source"
CA = "-----BEGIN CERTIFICATE-----\nSYNTHETIC\n-----END CERTIFICATE-----"


def secret(x):
    return base64.urlsafe_b64encode(bytes([x]) * 32).rstrip(b"=").decode()


def fixture():
    env = {
        "NODE_ENV": "development",
        "APP_ENV": "development",
        "B00106_REVIEW_SOURCE_SHA256": hashlib.sha256(SOURCE).hexdigest(),
        "B00106_DB_CA_PEM": CA,
        "B00106_DB_CA_SHA256": hashlib.sha256(CA.encode()).hexdigest(),
        "SMTP_HOST": "smtp.hostinger.com",
        "SMTP_PORT": "465",
        "SMTP_USER": "sender@cstlogistic.co.id",
        "SMTP_FROM": "sender@cstlogistic.co.id",
        "SMTP_PASS": "fixture-not-a-real-password",
    }
    for flag in pre.FLAGS:
        env[flag] = "false"
    for i, k in enumerate(pre.KEYS, start=1):
        env[k] = secret(i)
    for i, (name, login) in enumerate(pre.ROLES.items(), start=1):
        prefix = "B00106_" + name + "_DB_"
        env[prefix + "HOST"] = "db.xssrfshdrtdfupgqwfdw.supabase.co"
        env[prefix + "PORT"] = "5432"
        env[prefix + "USER"] = login
        env[prefix + "PASSWORD"] = "synthetic-" + str(i) * 30
    return {
        "services": {
            "app": {
                "environment": env,
                "volumes": [
                    {"source": str(pre.REVIEW_DIR), "target": str(pre.REVIEW_DIR), "read_only": True},
                    {"source": "/etc/gpt02-dev", "target": "/etc/gpt02-dev", "read_only": True},
                ],
            },
        },
    }


class StagePreflight(unittest.TestCase):
    def expect_deny(self, c):
        with self.assertRaises(ValueError):
            pre.validate(c, SOURCE)

    def test_valid_off_only_existing_credentials(self):
        self.assertEqual(pre.validate(fixture(), SOURCE)["fields"], 27)

    def test_each_feature_flag_must_remain_off(self):
        for flag in pre.FLAGS:
            with self.subTest(flag=flag):
                x = fixture()
                x["services"]["app"]["environment"][flag] = "true"
                self.expect_deny(x)

    def test_missing_required_credentials(self):
        for field in ("B00106_REVIEW_SECRET_BASE64URL", "B00106_RATE_DB_PASSWORD", "SMTP_PASS"):
            with self.subTest(field=field):
                x = fixture()
                x["services"]["app"]["environment"][field] = ""
                self.expect_deny(x)

    def test_review_source_pin_mismatch(self):
        x = fixture()
        x["services"]["app"]["environment"]["B00106_REVIEW_SOURCE_SHA256"] = "0" * 64
        self.expect_deny(x)

    def test_ca_hash_mismatch(self):
        x = fixture()
        x["services"]["app"]["environment"]["B00106_DB_CA_SHA256"] = "f" * 64
        self.expect_deny(x)

    def test_duplicate_hmac_otp_secret(self):
        x = fixture()
        e = x["services"]["app"]["environment"]
        e["B00106_OTP_SECRET_BASE64URL"] = e["B00106_REVIEW_SECRET_BASE64URL"]
        self.expect_deny(x)

    def test_bad_secret_length(self):
        x = fixture()
        x["services"]["app"]["environment"]["B00106_REVIEW_SECRET_BASE64URL"] = secret(1)[:-1]
        self.expect_deny(x)

    def test_role_cannot_use_administrative_username(self):
        x = fixture()
        x["services"]["app"]["environment"]["B00106_ISSUER_DB_USER"] = "postgres"
        self.expect_deny(x)

    def test_role_passwords_must_remain_distinct(self):
        x = fixture()
        e = x["services"]["app"]["environment"]
        e["B00106_APPROVAL_WRITER_DB_PASSWORD"] = e["B00106_ISSUER_DB_PASSWORD"]
        self.expect_deny(x)

    def test_reject_noncorporate_smtp_sender(self):
        x = fixture()
        e = x["services"]["app"]["environment"]
        e["SMTP_USER"] = "someone@outside.invalid"
        e["SMTP_FROM"] = "someone@outside.invalid"
        self.expect_deny(x)

    def test_reject_smtp_from_mismatch(self):
        x = fixture()
        x["services"]["app"]["environment"]["SMTP_FROM"] = "other@cstlogistic.co.id"
        self.expect_deny(x)

    def test_reject_prod_environment(self):
        x = fixture()
        x["services"]["app"]["environment"]["NODE_ENV"] = "production"
        self.expect_deny(x)

    def test_reject_writable_mount(self):
        x = fixture()
        x["services"]["app"]["volumes"][0]["read_only"] = False
        self.expect_deny(x)

    def test_reject_missing_review_mount(self):
        x = fixture()
        x["services"]["app"]["volumes"] = []
        self.expect_deny(x)

    def test_reject_altered_review_mount_source(self):
        x = fixture()
        x["services"]["app"]["volumes"][0]["source"] = "/tmp/fake-review"
        self.expect_deny(x)


if __name__ == "__main__":
    unittest.main()
