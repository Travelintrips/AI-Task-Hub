"""Offline, no credentials or live resources: B001-06 activation contract."""
import copy
import hashlib
import importlib.util
import pathlib
import unittest

ROOT = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location(
    "b00106_consent_activation", ROOT / "b00106-consent-activation-preflight.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
SOURCE = b"verified B00106 synthetic owner source for isolated QA"

def config():
    e = {"NODE_ENV": "development", "APP_ENV": "development",
         "B00106_OWNER_OTP_ISSUE_ENABLED": "true",
         "B00106_OWNER_OTP_HTTP_BINDING_ENABLED": "true",
         "B00106_CONFIRMED_CONSENT_STAGE_ENABLED": "true",
         "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED": "false",
         "B00106_REVIEW_SOURCE_SHA256": hashlib.sha256(SOURCE).hexdigest(),
         "SMTP_HOST": "smtp.hostinger.com", "SMTP_PORT": "465",
         "SMTP_USER": "owner-mail@cstlogistic.co.id",
         "SMTP_FROM": "owner-mail@cstlogistic.co.id",
         "SMTP_PASS": "synthetic-smtp-password-for-tests",
         "B00106_REVIEW_SECRET_BASE64URL": "synthetic-server-key-test-value"}
    for name, role, pw in (
        ("WRITER", "ai_task_b00106_consent_writer_dev", "writer_synthetic_long_password"),
        ("READER", "ai_task_b00106_consent_reader_dev", "reader_synthetic_long_password")):
        for key, val in (
            ("HOST", "db.xssrfshdrtdfupgqwfdw.supabase.co"),
            ("PORT", "5432"), ("USER", role), ("PASSWORD", pw)):
            e["B00106_CONSENT_" + name + "_DB_" + key] = val
    for i,(name,role) in enumerate(module.BASE_ROLES.items(),start=1):
        prefix="B00106_"+name+"_DB_"
        e[prefix+"HOST"]="db.xssrfshdrtdfupgqwfdw.supabase.co"
        e[prefix+"PORT"]="5432"
        e[prefix+"USER"]=role
        e[prefix+"PASSWORD"]="synthetic-base-role-"+str(i)*24
    return {"services": {"app": {"environment": e,
        "volumes": [
            {"source": "/etc/ai-task/b00106-owner-otp",
             "target": "/etc/ai-task/b00106-owner-otp", "read_only": True},
            {"source": "/etc/ai-task/b00106-v2-consent-trust",
             "target": "/etc/ai-task/b00106-v2-consent-trust", "read_only": True}]}}}

class GateTests(unittest.TestCase):
    def test_explicit_dev_only_exact_role_and_mount_pass_no_authorization(self):
        result = module.validate(config(), SOURCE)
        self.assertEqual(result, {"ready": True, "claimPermitted": False,
                                  "releasePermitted": False})
    def test_defaults_and_partial_enable_fail_closed(self):
        for key in module.FLAGS:
            for value in ("false", "", "TRUE"):
                cfg = config()
                cfg["services"]["app"]["environment"][key] = value
                with self.subTest(key=key, value=value):
                    with self.assertRaises(ValueError):
                        module.validate(cfg, SOURCE)
    def test_production_worker_and_changed_sha_denied(self):
        for updates in (
            {"NODE_ENV": "production"},
            {"APP_ENV": "production"},
            {"AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED": "true"},
            {"B00106_REVIEW_SOURCE_SHA256": "a"*64},
            {"B00106_CONSENT_READER_DB_USER": "postgres"},
            {"B00106_CONSENT_WRITER_DB_HOST": "other.example.org"},
            {"SMTP_HOST": "other.example.org"}):
            cfg = config()
            cfg["services"]["app"]["environment"].update(updates)
            with self.subTest(updates=updates):
                with self.assertRaises(ValueError):
                    module.validate(cfg, SOURCE)
    def test_same_role_password_and_read_write_mount_denied(self):
        for fault in ("same_password", "mount_write", "missing_mount"):
            cfg = config()
            app = cfg["services"]["app"]
            e = app["environment"]
            if fault == "same_password":
                e["B00106_CONSENT_READER_DB_PASSWORD"] = e["B00106_CONSENT_WRITER_DB_PASSWORD"]
            elif fault == "mount_write":
                app["volumes"][0]["read_only"] = False
            else:
                app["volumes"] = app["volumes"][1:]
            with self.subTest(fault=fault):
                with self.assertRaises(ValueError):
                    module.validate(cfg, SOURCE)
    def test_reject_each_worker_ack_and_claim_capture_flag(self):
        for flag in module.EXECUTION_FLAGS:
            cfg=config()
            cfg["services"]["app"]["environment"][flag]="true"
            with self.subTest(flag=flag):
                with self.assertRaises(ValueError):module.validate(cfg,SOURCE)
    def test_base_and_consent_roles_use_six_distinct_passwords(self):
        cfg=config();env=cfg["services"]["app"]["environment"]
        env["B00106_CONSENT_WRITER_DB_PASSWORD"]=env["B00106_ISSUER_DB_PASSWORD"]
        with self.assertRaises(ValueError):module.validate(cfg,SOURCE)
        cfg=config();cfg["services"]["app"]["environment"]["B00106_RATE_DB_USER"]="postgres"
        with self.assertRaises(ValueError):module.validate(cfg,SOURCE)
    def test_existing_smtp_and_review_signer_match(self):
        cfg=config();env=cfg["services"]["app"]["environment"]
        module.require_signer_otp_verifier_match(env,env["B00106_REVIEW_SECRET_BASE64URL"])
        with self.assertRaises(ValueError):
            module.require_signer_otp_verifier_match(env,"different-root-signer")
        env["SMTP_FROM"]="attacker@other.invalid"
        with self.assertRaises(ValueError):module.validate(cfg,SOURCE)
    def test_override_is_exactly_3_flags_no_credentials_or_prod(self):
        text = module.EXPECTED
        self.assertEqual(text.count('"true"'), 3)
        self.assertNotIn("PASSWORD", text)
        self.assertNotIn("PROD", text)
        self.assertNotIn("WORKER", text)
    def test_deploy_keeps_original_staging_preflight_before_activation(self):
        deploy = (ROOT.parent.parent / "deploy/hostinger/deploy.sh").read_text()
        original = deploy.index("b00106-existing-runtime-staging-preflight.py")
        activation = deploy.index("b00106-consent-activation-preflight.py")
        self.assertLess(original, activation)
        self.assertIn('B00106_DEV_CONSENT_HTTP_ACTIVATION_ENABLED:-false', deploy)
        self.assertIn('if [ "$TARGET" = "development" ]', deploy[:activation])
        self.assertIn("B00106_CONSENT_DEV_STAGING_REQUIRED", deploy)
        stage = (ROOT/"b00106-existing-runtime-staging-preflight.py").read_text()
        self.assertIn('DEV_FEATURE_FLAG_MUST_REMAIN_OFF', stage)
        self.assertIn('STAGE_CONSENT_MUST_BE_OFF', stage)

if __name__ == "__main__":
    unittest.main()
