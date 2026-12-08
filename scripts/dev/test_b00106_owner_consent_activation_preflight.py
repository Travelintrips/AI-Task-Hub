"""Deterministic source-only preflight tests. Never opens mail, DB or VPS."""
import copy
import importlib.util
import unittest
from pathlib import Path

HERE=Path(__file__).parent
def module(path,name):
    spec=importlib.util.spec_from_file_location(name,path)
    obj=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(obj)
    return obj
oldtests=module(HERE/"test_b00106_existing_runtime_staging_preflight.py","old_staging_test")
new=module(HERE/"b00106-owner-consent-activation-preflight.py","consent_activation")
SOURCE=oldtests.SOURCE
def fixture():
    config=oldtests.fixture()
    env=config["services"]["app"]["environment"]
    for k in new.FLAGS:env[k]="true"
    env["AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED"]="false"
    for i,(name,role) in enumerate(new.EXPECTED.items(),start=7):
        p="B00106_"+name+"_DB_"
        env[p+"HOST"]=new.PROJECT
        env[p+"PORT"]="5432"
        env[p+"USER"]=role
        env[p+"PASSWORD"]="synthetic-"+str(i)*30
    return config
class ConsentActivationTests(unittest.TestCase):
    def assertDenied(self,config):
        with self.assertRaises(ValueError):
            new.validate_activation(config,SOURCE)
    def test_good_two_role_activation_requires_legacy_27_fields(self):
        result=new.validate_activation(fixture(),SOURCE)
        self.assertEqual(result["fields"],27)
        self.assertEqual(result["consent_roles"],2)
        self.assertEqual(result["claim_off"],True)
    def test_every_feature_flag_must_be_true(self):
        for key in new.FLAGS:
            x=fixture()
            x["services"]["app"]["environment"][key]="false"
            with self.subTest(key=key):self.assertDenied(x)
    def test_claim_must_remain_off(self):
        x=fixture();x["services"]["app"]["environment"]["AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED"]="true"
        self.assertDenied(x)
    def test_worker_ack_and_capture_guards_must_remain_off(self):
        for key in (
            "AI_TASK_DEV_B00106_WORKER_EXECUTE",
            "AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED",
            "AI_TASK_DEV_B00106_POSTNATIVE_WORKER_EXECUTE",
            "AI_TASK_DEV_B00106_POSTNATIVE_ACK_HOST_EXECUTE",
            "AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED",
            "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_CAPTURE_ENABLED",
        ):
            x=fixture();x["services"]["app"]["environment"][key]="true"
            with self.subTest(key=key):self.assertDenied(x)
    def test_six_distinct_database_credentials(self):
        x=fixture();e=x["services"]["app"]["environment"]
        e["B00106_CONSENT_WRITER_DB_PASSWORD"]=e["B00106_ISSUER_DB_PASSWORD"]
        self.assertDenied(x)
    def test_consents_require_exact_supabase_roles(self):
        for key,value in [
            ("B00106_CONSENT_READER_DB_USER","postgres"),
            ("B00106_CONSENT_WRITER_DB_HOST","db.other.supabase.co"),
            ("B00106_CONSENT_WRITER_DB_PORT","6543"),
            ("B00106_CONSENT_READER_DB_PASSWORD","short")
        ]:
            x=fixture();x["services"]["app"]["environment"][key]=value
            with self.subTest(key=key):self.assertDenied(x)
    def test_reject_prod_and_bad_source_pin(self):
        x=fixture();x["services"]["app"]["environment"]["NODE_ENV"]="production";self.assertDenied(x)
        x=fixture()
        with self.assertRaises(ValueError):new.validate_activation(x,b"tampered source")
    def test_reject_writable_or_missing_root_review_mount(self):
        x=fixture();x["services"]["app"]["volumes"][0]["read_only"]=False;self.assertDenied(x)
        x=fixture();x["services"]["app"]["volumes"]=[];self.assertDenied(x)
    def test_reject_missing_smtp_and_ca(self):
        for field in ("SMTP_PASS","B00106_DB_CA_PEM","B00106_REVIEW_SECRET_BASE64URL"):
            x=fixture();x["services"]["app"]["environment"][field]=""
            with self.subTest(field=field):self.assertDenied(x)

if __name__=="__main__":unittest.main()
