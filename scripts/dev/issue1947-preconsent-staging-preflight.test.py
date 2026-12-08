#!/usr/bin/env python3
"""Isolated DEV-only Issue1947 Compose admission tests, no Docker/OTP/secrets."""
import base64
import importlib.util
import json
import pathlib
import unittest

MODULE = pathlib.Path(__file__).with_name("issue1947-preconsent-staging-preflight.py")
spec = importlib.util.spec_from_file_location("issue1947_staging", MODULE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

SECRET_A = base64.urlsafe_b64encode(bytes(range(32))).rstrip(b"=").decode()
SECRET_B = base64.urlsafe_b64encode(bytes(range(32, 64))).rstrip(b"=").decode()
SECRET_C = base64.urlsafe_b64encode(bytes(range(64, 96))).rstrip(b"=").decode()


def sample():
    return {
        "services": {
            "app": {
                "environment": {
                    "NODE_ENV": "development",
                    "APP_ENV": "development",
                    "PUBLIC_APP_BASE_URL": "https://dev-ai-task.cstlogistic.co.id",
                    "ISSUE1947_PHASE0_PRECONSENT_ENABLED": "false",
                    "ISSUE1947_PHASE0_SOURCE_HEAD": module.CORE_SHA,
                    "ISSUE1947_PHASE0_PROJECT": module.PROJECT_ID,
                    "ISSUE1947_PHASE0_OWNER_ID": "27",
                    "ISSUE1947_PHASE0_HUB_OWNER_ID": module.HUB_OWNER_ID,
                    "ISSUE1947_PHASE0_OWNER_EMAIL": "owner@example.test",
                    "ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR": str(module.RECEIPT),
                    "ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256": "a" * 64,
                    "ISSUE1947_PHASE0_INTENT_KEY": SECRET_A,
                    "ISSUE1947_PHASE0_AUDIT_KEY": SECRET_B,
                    "B00106_OWNER_CSRF_SECRET_BASE64URL": SECRET_C,
                    "B00106_OTP_SECRET_BASE64URL": base64.urlsafe_b64encode(bytes(range(96, 128))).rstrip(b"=").decode(),
                    "B00106_REVIEW_SECRET_BASE64URL": base64.urlsafe_b64encode(bytes(range(128, 160))).rstrip(b"=").decode(),
                    "SMTP_HOST": "smtp.hostinger.com",
                    "SMTP_PORT": "465",
                    "SMTP_USER": "sender@example.test",
                    "SMTP_FROM": "sender@example.test",
                    "SMTP_PASS": "synthetic-only-not-real",
                    "B00106_OWNER_OTP_ISSUE_ENABLED": "true",
                },
                "volumes": [{
                    "type": "bind",
                    "source": str(module.RECEIPT),
                    "target": str(module.RECEIPT),
                    # Docker Compose may omit false; that's intentional.
                }],
            }
        }
    }


class AdmissionTests(unittest.TestCase):
    def test_default_off_synthetic_valid(self):
        self.assertTrue(module.validate_resolved(sample()))

    def test_explicit_read_write_is_valid(self):
        s = sample()
        s["services"]["app"]["volumes"][0]["read_only"] = False
        self.assertTrue(module.validate_resolved(s))

    def test_explicit_enable_is_denied(self):
        s = sample()
        s["services"]["app"]["environment"]["ISSUE1947_PHASE0_PRECONSENT_ENABLED"] = "true"
        with self.assertRaisesRegex(ValueError, "FEATURE_MUST_BE_OFF"):
            module.validate_resolved(s)

    def test_prod_and_wrong_origin_are_denied(self):
        for patch in [
            {"NODE_ENV": "production"},
            {"APP_ENV": "production"},
            {"PUBLIC_APP_BASE_URL": "https://ai-task.cstlogistic.co.id"},
        ]:
            s = sample()
            s["services"]["app"]["environment"].update(patch)
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                module.validate_resolved(s)

    def test_wrong_source_project_owner_and_digest_denied(self):
        for patch in [
            {"ISSUE1947_PHASE0_SOURCE_HEAD": "0" * 40},
            {"ISSUE1947_PHASE0_PROJECT": "prod"},
            {"ISSUE1947_PHASE0_OWNER_ID": "28"},
            {"ISSUE1947_PHASE0_HUB_OWNER_ID": "user_two"},
            {"ISSUE1947_PHASE0_OWNER_EMAIL": "bad email"},
            {"ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256": "not-hex"},
            {"ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR": "/tmp"},
        ]:
            s = sample()
            s["services"]["app"]["environment"].update(patch)
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                module.validate_resolved(s)

    def test_missing_or_equal_secrets_are_denied(self):
        for patch in [
            {"ISSUE1947_PHASE0_INTENT_KEY": ""},
            {"ISSUE1947_PHASE0_AUDIT_KEY": "bad"},
            {"ISSUE1947_PHASE0_AUDIT_KEY": SECRET_A},
            {"ISSUE1947_PHASE0_INTENT_KEY": SECRET_C},
        ]:
            s = sample()
            s["services"]["app"]["environment"].update(patch)
            with self.subTest(only_key=list(patch)), self.assertRaises(ValueError):
                module.validate_resolved(s)

    def test_b00106_otp_and_review_secret_reuse_denied(self):
        for key in ("B00106_OWNER_CSRF_SECRET_BASE64URL",
                    "B00106_OTP_SECRET_BASE64URL",
                    "B00106_REVIEW_SECRET_BASE64URL"):
            s = sample()
            s["services"]["app"]["environment"]["ISSUE1947_PHASE0_AUDIT_KEY"] = (
                s["services"]["app"]["environment"][key]
            )
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "B00106_SECRET_REUSE"):
                module.validate_resolved(s)

    def test_existing_smtp_cannot_be_replaced_or_removed(self):
        for patch in [
            {"SMTP_HOST": "smtp.gmail.com"},
            {"SMTP_PORT": "587"},
            {"SMTP_PASS": ""},
            {"SMTP_FROM": "somebody-else@example.test"},
        ]:
            s = sample()
            s["services"]["app"]["environment"].update(patch)
            with self.subTest(only_key=list(patch)), self.assertRaises(ValueError):
                module.validate_resolved(s)

    def test_mount_must_be_dedicated_rw_bind(self):
        variants = [
            [],
            [{"type": "bind", "source": "/tmp", "target": str(module.RECEIPT)}],
            [{"type": "volume", "source": str(module.RECEIPT), "target": str(module.RECEIPT)}],
            [{"type": "bind", "source": str(module.RECEIPT), "target": str(module.RECEIPT), "read_only": True}],
            [{"type": "bind", "source": str(module.RECEIPT), "target": str(module.RECEIPT)}] * 2,
            [{"type": "bind", "source": str(module.STAGE_ENV), "target": str(module.RECEIPT)}],
        ]
        for v in variants:
            s = sample()
            s["services"]["app"]["volumes"] = v
            with self.subTest(count=len(v)), self.assertRaises(ValueError):
                module.validate_resolved(s)

    def test_no_root_credential_file_mounted(self):
        s = sample()
        s["services"]["app"]["volumes"].append(
            {"type": "bind", "source": str(module.STAGE_ENV), "target": "/run/secrets/all.env"}
        )
        with self.assertRaisesRegex(ValueError, "CREDENTIAL_DIRECTORY_MOUNT"):
            module.validate_resolved(s)

    def test_no_env_leak_in_exception_codes(self):
        s = sample()
        s["services"]["app"]["environment"]["ISSUE1947_PHASE0_AUDIT_KEY"] = "sensitive-real-should-not-print"
        try:
            module.validate_resolved(s)
        except ValueError as exc:
            self.assertNotIn("sensitive-real-should-not-print", str(exc))

    def test_deploy_has_optional_dev_only_off_stage_and_does_not_touch_prod(self):
        path = pathlib.Path(__file__).parents[2] / "deploy/hostinger/deploy.sh"
        content = path.read_text()
        self.assertIn('ISSUE1947_PHASE0_RUNTIME_STAGING_ENABLED:-false', content)
        self.assertIn('ISSUE1947_DEV_PRECONSENT_DEFAULT_OFF', content)
        self.assertIn('issue1947-preconsent-staging-preflight.py', content)
        self.assertIn('if [ "$TARGET" = "development" ]', content)
        self.assertIn('COMPOSE_FILES+=(-f "$ISSUE1947_STAGE_OVERRIDE")', content)
        self.assertNotIn('ISSUE1947_PHASE0_PRECONSENT_ENABLED=true', content)


if __name__ == "__main__":
    unittest.main()
