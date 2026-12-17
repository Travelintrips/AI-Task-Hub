#!/usr/bin/env python3
"""Mocked tests for Issue1947 fixed-root-socket DEV HTTP enablement."""
import importlib.util
import pathlib
import unittest

HERE = pathlib.Path(__file__).resolve().parent

def load(name, filename):
    spec = importlib.util.spec_from_file_location(name,HERE/filename)
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

gate=load("issue1947_root_socket_admission","issue1947-preconsent-activation-preflight.py")
s=load("issue1947_stage_samples","issue1947-preconsent-staging-preflight.test.py")

def sample():
    d=s.sample()
    e=d["services"]["app"]["environment"]
    prior={k:e[k] for k in gate.stage.ALLOWED_STAGE_KEYS}
    e["ISSUE1947_PHASE0_PRECONSENT_ENABLED"]="true"
    e["ISSUE1947_GITHUB_ROOT_SOCKET_DIR"]=str(gate.SOCKET_DIR)
    d["services"]["app"]["volumes"].append({
        "type":"bind","source":str(gate.SOCKET_DIR),
        "target":str(gate.SOCKET_DIR),"read_only":True
    })
    return d,prior

class Admission(unittest.TestCase):
    def test_one_separate_ro_socket_and_original_off_stage_pass(self):
        cfg,prior=sample()
        self.assertTrue(gate.validate_final(cfg,prior))
        self.assertTrue(gate.check_override(gate.ACTIVE_YAML))
        self.assertEqual(prior["ISSUE1947_PHASE0_PRECONSENT_ENABLED"],"false")
        self.assertEqual(cfg["services"]["app"]["environment"]["ISSUE1947_PHASE0_PRECONSENT_ENABLED"],"true")

    def test_default_off_does_not_enable_http(self):
        cfg,prior=sample()
        cfg["services"]["app"]["environment"]["ISSUE1947_PHASE0_PRECONSENT_ENABLED"]="false"
        with self.assertRaisesRegex(ValueError,"ACTIVATION_FLAG_NOT_EXPLICIT"):
            gate.validate_final(cfg,prior)

    def test_existing_host_owner_github_token_must_never_enter_container(self):
        cfg,prior=sample()
        cfg["services"]["app"]["environment"]["CST_PHASE0_GITHUB_TOKEN_READONLY"]="gho_"+"x"*60
        with self.assertRaisesRegex(ValueError,"BROAD_GITHUB_CREDENTIAL_IN_CONTAINER_DENIED"):
            gate.validate_final(cfg,prior)

    def test_root_socket_dir_must_be_pinned_in_env_and_mount(self):
        cfg,prior=sample()
        cfg["services"]["app"]["environment"]["ISSUE1947_GITHUB_ROOT_SOCKET_DIR"]="/tmp/untrusted"
        with self.assertRaises(ValueError):
            gate.validate_final(cfg,prior)
        cfg,prior=sample()
        cfg["services"]["app"]["volumes"][-1]["source"]="/tmp/untrusted"
        with self.assertRaises(ValueError):
            gate.validate_final(cfg,prior)
        cfg,prior=sample()
        cfg["services"]["app"]["volumes"][-1]["read_only"]=False
        with self.assertRaises(ValueError):
            gate.validate_final(cfg,prior)
        cfg,prior=sample()
        cfg["services"]["app"]["volumes"].pop()
        with self.assertRaises(ValueError):
            gate.validate_final(cfg,prior)

    def test_unsafe_extra_on_override_env_and_mount_denied(self):
        for other in [
            gate.ACTIVE_YAML.replace('"true"','"false"'),
            gate.ACTIVE_YAML+'      AI_TASK_DEV_B00106_WORKER_EXECUTE: "true"\n',
            gate.ACTIVE_YAML+'      CST_PHASE0_ENABLED: "true"\n',
            gate.ACTIVE_YAML+'      - /var/run/docker.sock:/var/run/docker.sock\n',
            gate.ACTIVE_YAML.replace('read_only: true','read_only: false'),
        ]:
            with self.subTest(tail=other[-22:]),self.assertRaisesRegex(
                ValueError,"ROOT_ACTIVATION_OVERRIDE_NOT_EXACT"):
                gate.check_override(other)

    def test_prod_and_wrong_dev_origin_fail(self):
        for key,value in [
            ("NODE_ENV","production"),
            ("APP_ENV","production"),
            ("PUBLIC_APP_BASE_URL","https://prod.cstlogistic.co.id"),
        ]:
            d,v=sample()
            d["services"]["app"]["environment"][key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):
                gate.validate_final(d,v)

    def test_core_release_schema_worker_must_stay_off(self):
        for key in gate.UNAUTHORIZED_FLAGS:
            d,v=sample()
            d["services"]["app"]["environment"][key]="true"
            with self.subTest(key=key),self.assertRaisesRegex(
                ValueError,"CORE_WORKER_SCHEMA_PROD_AUTH_NOT_ALLOWED"):
                gate.validate_final(d,v)

    def test_b00106_claim_worker_ack_must_stay_off(self):
        for key in gate.stage.B00106_FORBIDDEN_EXECUTION_FLAGS:
            d,v=sample()
            d["services"]["app"]["environment"][key]="true"
            with self.subTest(key=key),self.assertRaises(ValueError):
                gate.validate_final(d,v)

    def test_exact_core_source_owner_and_bundle_pins_retained(self):
        for key,value in [
            ("ISSUE1947_PHASE0_SOURCE_HEAD","0"*40),
            ("ISSUE1947_PHASE0_OWNER_ID","28"),
            ("ISSUE1947_PHASE0_HUB_OWNER_ID","other-admin"),
            ("ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256","no"),
            ("ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR","/tmp"),
        ]:
            d,v=sample()
            d["services"]["app"]["environment"][key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):
                gate.validate_final(d,v)

    def test_stage_private_keys_remain_distinct_and_not_reused(self):
        d,v=sample()
        env=d["services"]["app"]["environment"]
        env["ISSUE1947_PHASE0_INTENT_KEY"]=env["ISSUE1947_PHASE0_AUDIT_KEY"]
        with self.assertRaises(ValueError):
            gate.validate_final(d,v)

    def test_original_stage_must_remain_off(self):
        d,v=sample()
        v["ISSUE1947_PHASE0_PRECONSENT_ENABLED"]="true"
        with self.assertRaises(ValueError):
            gate.validate_final(d,v)

    def test_deploy_requires_explicit_dev_and_original_stage_first(self):
        text=(HERE.parents[1]/"deploy/hostinger/deploy.sh").read_text()
        self.assertIn("ISSUE1947_DEV_PRECONSENT_HTTP_ACTIVATION_ENABLED",text)
        self.assertIn("ISSUE1947_DEV_PRECONSENT_ACTIVATION_REQUIRES_STAGING",text)
        self.assertIn("issue1947-preconsent-activation-preflight.py",text)
        self.assertIn('if [ "$TARGET" = "development" ]',text)
        self.assertLess(text.index("ISSUE1947_DEV_PRECONSENT_DEFAULT_OFF_STAGE_VERIFIED"),
                        text.index("ISSUE1947_OWNER_HTTP_DEV_ACTIVATION_VERIFIED"))

if __name__=="__main__":
    unittest.main()
