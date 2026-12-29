"""Isolated fail-closed tests for the B001-06 renewal deployment gate."""
import importlib.util
import sys
sys.dont_write_bytecode=True
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
SOURCE=ROOT/"scripts"/"dev"/"b00106-review-renewal-activation-preflight.py"
spec=importlib.util.spec_from_file_location("renewal_gate",SOURCE)
gate=importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
SRC="a"*64

def valid_config():
    env={
        "NODE_ENV":"development","APP_ENV":"development",
        "B00106_OWNER_OTP_ISSUE_ENABLED":"true",
        "B00106_OWNER_OTP_HTTP_BINDING_ENABLED":"true",
        "B00106_CONFIRMED_CONSENT_STAGE_ENABLED":"true",
        "B00106_REVIEW_RENEWAL_ENABLED":"true",
        "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED":"false",
        "B00106_REVIEW_SOURCE_SHA256":SRC,
    }
    for suffix,role in gate.ROLES.items():
        prefix="B00106_"+suffix+"_DB_"
        env.update({
            prefix+"HOST":gate.HOST,
            prefix+"PORT":"5432",
            prefix+"USER":role,
            prefix+"PASSWORD":"synthetic-"+suffix+"-test-password-only",
        })
    return {"name":"ai-task-development","services":{"app":{
        "environment":env,
        "volumes":[{
            "source":str(gate.ROOT),"target":str(gate.ROOT),"read_only":True
        }]
    }}}

class RenewalGateTests(unittest.TestCase):
    def test_exact_dev_only_scoped_config_passes(self):
        self.assertEqual(gate.validate(valid_config(),SRC)["ready"],True)
    def test_prod_never_accepted(self):
        c=valid_config();c["services"]["app"]["environment"]["NODE_ENV"]="production"
        with self.assertRaises(ValueError):gate.validate(c,SRC)
    def test_default_off_never_accepted(self):
        c=valid_config();c["services"]["app"]["environment"].pop("B00106_REVIEW_RENEWAL_ENABLED")
        with self.assertRaises(ValueError):gate.validate(c,SRC)
    def test_worker_claim_and_ack_never_accepted(self):
        for key in ("AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED",
                    "AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED",
                    "AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED"):
            c=valid_config();c["services"]["app"]["environment"][key]="true"
            with self.assertRaises(ValueError):gate.validate(c,SRC)
    def test_source_hash_mismatch_denied(self):
        with self.assertRaises(ValueError):gate.validate(valid_config(),"b"*64)
    def test_wrong_db_and_reused_password_denied(self):
        c=valid_config()
        c["services"]["app"]["environment"]["B00106_APPROVAL_WRITER_DB_HOST"]="db.other.supabase.co"
        with self.assertRaises(ValueError):gate.validate(c,SRC)
        c=valid_config()
        c["services"]["app"]["environment"]["B00106_APPROVAL_WRITER_DB_PASSWORD"]=c["services"]["app"]["environment"]["B00106_APPROVAL_READER_DB_PASSWORD"]
        with self.assertRaises(ValueError):gate.validate(c,SRC)
    def test_world_writable_mount_denied(self):
        c=valid_config();c["services"]["app"]["volumes"][0]["read_only"]=False
        with self.assertRaises(ValueError):gate.validate(c,SRC)
    def test_wrong_compose_project_denied(self):
        c=valid_config();c["name"]="ai-task-production"
        with self.assertRaises(ValueError):gate.validate(c,SRC)
    def test_extra_service_denied(self):
        c=valid_config();c["services"]["worker"]={}
        with self.assertRaises(ValueError):gate.validate(c,SRC)
    def test_mount_absent_denied(self):
        c=valid_config();c["services"]["app"]["volumes"]=[]
        with self.assertRaises(ValueError):gate.validate(c,SRC)
    def test_static_deploy_gate_keeps_consent_first_and_issue1947_after(self):
        s=(ROOT/"deploy"/"hostinger"/"deploy.sh").read_text()
        a=s.index("python3 -B scripts/dev/b00106-consent-activation-preflight.py")
        b=s.index("python3 -B scripts/dev/b00106-review-renewal-activation-preflight.py")
        c=s.index("python3 -B scripts/dev/issue1947-preconsent-staging-preflight.py")
        self.assertLess(a,b);self.assertLess(b,c)
        self.assertIn('B00106_DEV_REVIEW_RENEWAL_ACTIVATION_ENABLED:-false',s)
        self.assertIn('RENEWAL_OVERRIDE="/etc/ai-task/b00106-owner-otp/compose-review-renewal-dev.yml"',s)
        self.assertIn('B00106_RENEWAL_DEV_ACTIVATION_DENIED_BEFORE_BUILD',s)
    def test_root_override_exactly_one_true_flag(self):
        self.assertEqual(gate.EXPECTED.count("B00106_REVIEW_RENEWAL_ENABLED"),1)
        self.assertNotIn("B00106_OWNER_OTP_ISSUE_ENABLED",gate.EXPECTED)
        self.assertNotIn("SECRET",gate.EXPECTED)
if __name__=="__main__":
    unittest.main(verbosity=2)
