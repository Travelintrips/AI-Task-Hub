"""Offline fixtures. Never invoke a real deployment, Docker daemon or GitHub."""
import contextlib
import copy
import os
from importlib.util import module_from_spec, spec_from_file_location
from io import StringIO
import json
from pathlib import Path
import subprocess
import stat
import tempfile
import unittest
from unittest.mock import patch

spec = spec_from_file_location("planner", Path(__file__).with_name("hostinger-dev-compose.py"))
m = module_from_spec(spec)
spec.loader.exec_module(m)
PRIOR, TARGET, HEAD, NEW = (c * 40 for c in "abcd")
BASE = ["deploy/hostinger/docker-compose.yml", "deploy/hostinger/docker-compose.development.trust.yml",
        "/etc/ai-task/staging.yml", "/etc/ai-task/consent.yml",
        "/etc/ai-task/renewal.yml", "/etc/ai-task/issue1947.yml"]
LOCAL = ["/previous/"+Path(f).name if i < 2 else f for i, f in enumerate(BASE)]
EXTRA = [str(m.ROOT / ("staged-"+key) / ("compose-"+name+".yml")) for key, name in [
    ("11111111", "successor-staged"), ("11111111", "preserve-core-network"),
    ("11111111", "successor-owner-ready"), ("22222222", "hotfix"), ("33333333", "hotfix"),
    (HEAD[:8], "hotfix")]]
FINAL = str(m.ROOT / ("staged-"+NEW[:8]) / "compose-hotfix.yml")


def environment(head, merge, pr):
    return {"NODE_ENV": "development", "APP_ENV": "development",
            "PUBLIC_APP_BASE_URL": "https://dev-ai-task.cstlogistic.co.id",
            m.SOURCE: head, m.REVIEW+"PR": str(pr), m.REVIEW+"HEAD": head,
            m.REVIEW+"MERGE": merge, "B00106_SUCCESSOR_RELEASE_ENABLED": "true",
            "AI_TASK_DEV_B00106_RELEASE_ID": "test", "AI_TASK_DEV_B00106_OPENAI_MODEL": "test",
            "AI_TASK_DEV_B00106_NODE_BIN": "node", "RUN_STARTUP_MIGRATIONS": "false",
            "AI_TASK_DEV_B00106_EXECUTE": "false", "B00106_SUCCESSOR_COORDINATOR_ENABLED": "false",
            "B00106_OWNER_IDENTITY_OTP_ENABLED": "false", "QA_VARIABLE": "unchanged"}


def image_config(env, tag):
    return {"name": m.NAME, "networks": {"default": {"name": "private"}},
            "services": {"app": {"container_name": m.NAME, "environment": env,
             "image": "ai-task-hub:dev-"+tag[:8], "restart": "unless-stopped",
             "networks": ["default"], "healthcheck": {"test": ["CMD", "test"]},
             "volumes": [{"type":"bind", "source":"/qa", "target":"/inside", "read_only":True}],
             "ports": [{"host_ip":"127.0.0.1", "published":"8021", "target":8080,"protocol":"tcp"}]}}}


def documents(head=NEW, merge=TARGET):
    cfg = {"releaseId":"test", "sourceCommit":head, "provider":"openai", "node":"node", "model":"test"}
    common = dict(version=1, environment="CST-DEV", successorId="qa", candidateSha=head, mergeSha=merge)
    rec = dict(common, kind="B00106_ADMINISTRATIVE_EXCLUSION_RECEIPT",
               configSha256=m.digest(json.dumps(cfg,sort_keys=True,separators=(",",":")).encode()),
               grantsClaim=False, grantsExecution=False, grantsAck=False)
    raw = json.dumps(rec).encode()
    plan = dict(common, kind="B00106_SUCCESSOR_ACTIVATION_PLAN", config=cfg, exclusionReceiptSha256=m.digest(raw))
    return {"plan.json":json.dumps(plan).encode(), "exclusion.json":raw}


class Planner(unittest.TestCase):
    def mock(self, obj, key, **kwargs):
        p = patch.object(obj, key, **kwargs)
        self.addCleanup(p.stop)
        return p.start()

    def setUp(self):
        self.files = documents()
        self.old = image_config(environment(HEAD, PRIOR, 438), PRIOR)
        self.new = image_config(environment(NEW, TARGET, 555), TARGET)
        self.app = self.new["services"]["app"]
        self.labels = {m.CONFIG+"project":m.NAME, m.CONFIG+"service":"app",
                       m.CONFIG+"project.environment_file":m.ENV, m.CONFIG+"project.working_dir":"/previous",
                       m.CONFIG+"project.config_files":",".join(LOCAL+EXTRA)}
        self.ct = {"Name":"/"+m.NAME, "Id":"test-id", "Image":"original",
                   "State":{"Health":{"Status":"healthy"}},
                   "Config":{"User":"node","Labels":self.labels, "Env":["=".join(t) for t in environment(HEAD, PRIOR,438).items()],
                             "Image":self.old["services"]["app"]["image"],"Healthcheck":{"Test":["CMD","test"]}},
                   "Mounts":[{"Type":"bind", "Source":"/qa", "Destination":"/inside","RW":False}],
                   "NetworkSettings":{"Networks":{"private":{}}},
                   "HostConfig":{"PortBindings":{"8080/tcp":[{"HostIp":"127.0.0.1","HostPort":"8021"}]},
                                 "RestartPolicy":{"Name":"unless-stopped"}}}
        self.mock(m.os.path, "lexists", return_value=True)
        self.mock(m, "has_hold_manifest", return_value=False)
        self.mock(m, "protected", return_value=(1,2,3,4,5))
        self.mock(m.Path, "read_bytes", autospec=True,side_effect=lambda p:self.files[p.name])
        self.review = self.mock(m, "verify_review")
        self.custody = self.mock(m, "auth_custody", return_value=((1,2,"same"),(3,4,"same")))
        self.proc = self.mock(m,"output",side_effect=lambda *a: b"test-id" if a[1]=="ps" else PRIOR.encode())
        self.docker = self.mock(m,"docker",side_effect=self.command)
        self.rollback_id = "original"

    def command(self, *a):
        if a[0]=="inspect":
            return [self.ct]
        if a[0]=="image":
            tag = a[-1]
            ident = "original" if tag=="original" else ("new" if tag==self.app["image"] else self.rollback_id)
            return [{"Id":ident,"Config":{"User":"node","Env":[]}}]
        self.assertEqual(a[0], "compose")
        self.assertEqual(a[-3:], ("config","--format","json"))
        requested = list(a[4:-3:2])
        if requested==BASE+EXTRA:
            return self.old
        self.assertEqual(requested, BASE+EXTRA+[FINAL])
        return self.new

    def run_plan(self, target=TARGET, built=False):
        return m.plan(target, m.ENV, BASE, built)

    def test_success_and_recheck(self):
        before = self.run_plan()
        self.assertEqual(before[1:], EXTRA+[FINAL])
        self.assertEqual(before,self.run_plan(built=True))
        self.assertEqual(self.review.call_count,2)

    def test_deployment_cannot_use_another_service(self):
        self.labels[m.CONFIG+"project"]="another-project"
        with self.assertRaisesRegex(m.Hold,"PROJECT"): self.run_plan()

    def test_invalid_config_or_head_cannot_replace_approval(self):
        self.files=documents(NEW[:8]+"e"*32,TARGET)
        with self.assertRaisesRegex(m.Hold,"PLAN_MISMATCH"): self.run_plan()
        self.files=documents()
        self.app["environment"]["AI_TASK_DEV_B00106_RELEASE_ID"]="other"
        with self.assertRaisesRegex(m.Hold,"PLAN_MISMATCH"): self.run_plan()

    def test_changed_plan_stamp_is_not_a_stable_build(self):
        first=self.run_plan()
        m.protected.return_value=(2,3,4,5,7)
        self.assertNotEqual(first,self.run_plan(built=True))

    def test_service_policy_and_active_binding(self):
        with patch.dict(self.app,{"privileged":True}),self.assertRaisesRegex(m.Hold,"SERVICE_POLICY"):
            self.run_plan()
        self.proc.side_effect=lambda *a: b"test-id" if a[1]=="ps" else TARGET.encode()
        with self.assertRaisesRegex(m.Hold,"ACTIVE_BINDING"): self.run_plan()

    def test_current_idempotent(self):
        self.files=documents(HEAD,PRIOR)
        self.assertEqual(self.run_plan(PRIOR),["CURRENT"])
        self.review.assert_not_called()

    def test_old_evidence_cannot_transfer(self):
        self.files=documents(HEAD,PRIOR)
        with self.assertRaisesRegex(m.Hold,"TRANSITION_REQUIRED"):
            self.run_plan()
        self.review.assert_not_called()

    def test_approval_cannot_be_inferred_from_review(self):
        self.files["exclusion.json"]+=b" "
        with self.assertRaisesRegex(m.Hold,"RECEIPT_MISMATCH"):
            self.run_plan()
        self.review.assert_not_called()

    def test_denied_review(self):
        self.review.side_effect=m.Hold("REVIEW_UNAVAILABLE_OR_INVALID")
        with self.assertRaisesRegex(m.Hold,"REVIEW_UNAVAILABLE_OR_INVALID"):
            self.run_plan()

    def test_wrong_pins(self):
        for key in [m.SOURCE, m.REVIEW+"HEAD",m.REVIEW+"MERGE",m.REVIEW+"PR"]:
            with self.subTest(key=key),patch.dict(self.app["environment"], {key:"invalid"}),self.assertRaises(m.Hold):
                self.run_plan()

    def test_reject_retag(self):
        self.app["image"]=self.ct["Config"]["Image"]
        with self.assertRaisesRegex(m.Hold,"DISTINCT_IMAGE"):
            self.run_plan()

    def test_rollback_tag_must_exist(self):
        self.rollback_id="different"
        with self.assertRaisesRegex(m.Hold,"ROLLBACK_IMAGE"):
            self.run_plan()

    def test_disabled_action_stays_disabled(self):
        for flag in ["AI_TASK_DEV_B00106_EXECUTE","B00106_SUCCESSOR_COORDINATOR_ENABLED","ISSUE1968_PANEL_HOLD_ENABLED",
                     "RUN_STARTUP_MIGRATIONS","B00106_OWNER_IDENTITY_OTP_ENABLED"]:
            with self.subTest(flag=flag),patch.dict(self.app["environment"],{flag:"true"}),self.assertRaises(m.Hold):
                self.run_plan()

    def test_lost_or_altered_settings(self):
        with patch.dict(self.app["environment"]):
            del self.app["environment"]["QA_VARIABLE"]
            with self.assertRaisesRegex(m.Hold,"ENV_DRIFT"): self.run_plan()
        self.run_plan()
        self.app["environment"]["QA_VARIABLE"]="changed"
        with self.assertRaisesRegex(m.Hold,"ENV_DRIFT"): self.run_plan(built=True)

    def test_fail_closed_no_docker(self):
        self.proc.side_effect=subprocess.CalledProcessError(1,"docker",stderr="sensitive-sentinel")
        err, out = StringIO(),StringIO()
        with contextlib.redirect_stderr(err),contextlib.redirect_stdout(out):
            self.assertEqual(m.main(["before",TARGET,m.ENV,"-f",BASE[0]]),2)
        self.assertEqual(err.getvalue(),"DEV_COMPOSE_HOLD_INSPECTION_FAILED\n")
        self.assertEqual(out.getvalue(),"")

    def test_missing_container(self):
        self.proc.side_effect=lambda *args:b""
        with self.assertRaisesRegex(m.Hold,"ACTIVE_CONTAINER_REQUIRED"): self.run_plan()

    def test_missing_protected_root(self):
        m.os.path.lexists.return_value=False
        with self.assertRaisesRegex(m.Hold,"ACTIVATION_ROOT_MISSING"): self.run_plan()

    def test_no_overlay_guessing(self):
        for tail in ([], EXTRA+EXTRA, EXTRA+["/tmp/test.yml"], EXTRA+[str(m.ROOT)+"/../x.yml"]):
            self.labels[m.CONFIG+"project.config_files"]=",".join(LOCAL+tail)
            with self.assertRaises(m.Hold): self.run_plan()

    def test_partial_baseline(self):
        with self.assertRaisesRegex(m.Hold,"LAYER"): m.plan(TARGET,m.ENV,BASE[:-1])

    def test_wrong_target(self):
        with self.assertRaisesRegex(m.Hold,"DEV_TARGET"): m.plan(TARGET,"/not/dev",BASE)
        self.app["environment"]["APP_ENV"]="production"
        with self.assertRaisesRegex(m.Hold,"DEV_ONLY"): self.run_plan()

    def test_mount_network_ports_drift(self):
        for attr in ["volumes","networks","ports"]:
            with self.subTest(key=attr),patch.dict(self.app,{attr:[]}),self.assertRaises(m.Hold): self.run_plan()

    def test_active_drift(self):
        self.old["services"]["app"]["environment"]["QA_VARIABLE"]="changed"
        with self.assertRaisesRegex(m.Hold,"ACTIVE_DRIFT"): self.run_plan()

    def enable_auth(self):
        self.app["environment"].update(m.AUTH_ENV)
        self.app["volumes"].append(copy.deepcopy(m.AUTH_MOUNT))

    def test_exact_auth_transition_passes_and_rechecks(self):
        self.enable_auth()
        self.assertEqual(self.run_plan(), self.run_plan(built=True))
        self.assertEqual(self.custody.call_count, 4)
        self.assertEqual(self.review.call_args.args[0]["B00106_GITHUB_APP_ID"], "6283799")

    def test_auth_cannot_reuse_old_authority(self):
        self.enable_auth()
        self.files=documents(HEAD,PRIOR)
        with self.assertRaisesRegex(m.Hold,"TRANSITION_REQUIRED"): self.run_plan()
        self.custody.assert_not_called()

    def test_auth_scope_rejects_partial_wrong_installation_or_extra(self):
        for edits in ({"B00106_GITHUB_APP_REVIEW_AUTH_ENABLED":"false"},
                      {"B00106_GITHUB_APP_ID":"1"}, {"B00106_GITHUB_APP_INSTALLATION_ID":"2"},
                      {"B00106_GITHUB_APP_EXTRA":"true"}):
            with self.subTest(edits=edits):
                self.app["environment"].update(m.AUTH_ENV)
                with patch.dict(self.app["environment"], edits),self.assertRaisesRegex(m.Hold,"AUTH_SCOPE"):
                    if not self.app["volumes"][-1] == m.AUTH_MOUNT:
                        self.app["volumes"].append(copy.deepcopy(m.AUTH_MOUNT))
                    self.run_plan()
        with patch.dict(self.app["environment"]):
            del self.app["environment"]["B00106_GITHUB_APP_ID"]
            with self.assertRaisesRegex(m.Hold,"AUTH_SCOPE"): self.run_plan()

    def test_auth_mount_must_be_single_exact_readonly_file(self):
        self.enable_auth()
        for change in ({"read_only":False},{"source":"/tmp/untrusted"},{"target":"/run/credentials"},
                       {"bind":{"create_host_path":True}},{"type":"volume"}):
            with self.subTest(change=change),patch.dict(self.app["volumes"][-1],change),self.assertRaises(m.Hold):
                self.run_plan()
        with patch.dict(self.app,{"volumes":self.app["volumes"]+[copy.deepcopy(m.AUTH_MOUNT)]}),self.assertRaises(m.Hold):
            self.run_plan()

    def test_auth_rejects_unrelated_drift_and_receiver_execution(self):
        self.enable_auth()
        for flag in ("QA_VARIABLE","B00106_SUCCESSOR_RECEIVER_EXECUTE","CREDENTIALS_DIRECTORY"):
            with self.subTest(flag=flag),patch.dict(self.app["environment"],{flag:"true"}),self.assertRaises(m.Hold):
                self.run_plan()
        with patch.dict(self.app["volumes"][0],{"read_only":False}),self.assertRaises(m.Hold):
            self.run_plan()

    def test_auth_key_change_holds_or_changes_fingerprint(self):
        self.enable_auth()
        self.custody.side_effect=[("one",),("two",)]
        with self.assertRaisesRegex(m.Hold,"AUTH_KEY_CHANGED"): self.run_plan()
        self.custody.side_effect=None
        self.custody.return_value=("one",)
        first=self.run_plan()
        self.custody.return_value=("two",)
        self.assertNotEqual(first,self.run_plan(built=True))

    def test_auth_custody_denial(self):
        self.enable_auth()
        self.custody.side_effect=m.Hold("AUTH_KEY_CUSTODY")
        with self.assertRaisesRegex(m.Hold,"AUTH_KEY_CUSTODY"): self.run_plan()
        self.review.assert_not_called()

    def test_auth_already_enabled_cannot_downgrade(self):
        self.old["services"]["app"]["environment"].update(m.AUTH_ENV)
        self.old["services"]["app"]["volumes"].append(copy.deepcopy(m.AUTH_MOUNT))
        self.ct["Config"]["Env"] += ["=".join(kv) for kv in m.AUTH_ENV.items()]
        self.ct["Mounts"].append({"Type":"bind","Source":m.AUTH_SOURCE,"Destination":m.AUTH_TARGET,"RW":False})
        with self.assertRaisesRegex(m.Hold,"AUTH_DOWNGRADE"): self.run_plan()
        self.enable_auth()
        self.assertEqual(self.run_plan(), self.run_plan(built=True))

    def test_auth_new_runtime_image_user_must_be_node(self):
        self.enable_auth()
        original=self.command
        def wrong(*args):
            result=original(*args)
            if args[0]=="image" and args[-1]==self.app["image"]:
                result[0]["Config"]["User"]="root"
            return result
        self.docker.side_effect=wrong
        with self.assertRaisesRegex(m.Hold,"AUTH_RUNTIME_USER"): self.run_plan(built=True)

    def setup_hold(self):
        # No real host/files/DB/GitHub; exact preserved activation pins in the prior image.
        self.files=documents(HEAD,PRIOR)
        self.files["replacement-exclusion.json"]=b"retained historical bytes"
        old=self.old["services"]["app"]
        old["environment"].update(m.AUTH_ENV)
        old["environment"].update({k:"false" for k in m.HOLD_OFF})
        old["environment"]["B00106_SUCCESSOR_RELEASE_ENABLED"]="false"
        old["environment"]["B00106_OWNER_OTP_ISSUE_ENABLED"]="true"
        old["environment"].update({k:"false" for k in m.JOB08_OFF})
        old["volumes"].append(copy.deepcopy(m.AUTH_MOUNT))
        self.ct["Config"]["Env"]=["=".join(kv) for kv in old["environment"].items()]
        self.ct["Mounts"].append({"Type":"bind","Source":m.AUTH_SOURCE,"Destination":m.AUTH_TARGET,"RW":False})
        self.ct["Image"]=self.rollback_id="sha256:"+"1"*64
        self.new=copy.deepcopy(self.old)
        self.app=self.new["services"]["app"]
        self.app["image"]="ai-task-hub:dev-hold-"+TARGET[:12]
        self.app["environment"].update({k:"false" for k in m.HOLD_OFF})
        self.app["environment"].update({k:"false" for k in m.JOB08_OFF})
        self.app["environment"][m.B00106_SOURCE_MERGE]=TARGET
        self.app["environment"][m.HOLD_MARKER]="true"
        self.manifest={"kind":"CST_DEV_INDEPENDENT_HOLD_RELEASE","version":1,"environment":"CST-DEV",
            "mergeSha":TARGET,"candidateSha":NEW,"prNumber":555,"priorMergeSha":PRIOR,
            "priorImage":old["image"],"priorImageId":self.ct["Image"],
            "legacyAuthoritySha256":{n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES},
            "grantsClaim":False,"grantsExecution":False,"grantsAck":False,"ownerDecisionRef":"owner-dev-hold-1"}
        self.files["release.json"]=json.dumps(self.manifest).encode()
        self.hold_final=str(m.HOLD_ROOT/("release-"+TARGET)/"compose-hold.yml")
        m.has_hold_manifest.return_value=True
        self.mock(m,"protected_hold",return_value=(11,12,13,14,15))
        self.hold_review=self.mock(m,"verify_hold_review")
        self.core=self.mock(m,"check_core_off",return_value="core-dev-id")
        def command(*a):
            if a[0]=="inspect": return [self.ct]
            if a[0]=="image":
                ident=("sha256:"+"2"*64) if a[-1]==self.app["image"] else self.rollback_id
                return [{"Id":ident,"Config":{"User":"node","Env":[]}}]
            self.assertEqual(a[0],"compose")
            req=list(a[4:-3:2])
            if req==BASE+EXTRA: return self.old
            self.assertEqual(req,BASE+EXTRA+[self.hold_final])
            return self.new
        self.docker.side_effect=command

    def test_independent_hold_release_is_explicit_and_stable(self):
        self.setup_hold()
        first=self.run_plan()
        self.assertEqual(first[1:],EXTRA+[self.hold_final])
        self.assertEqual(first,self.run_plan(built=True))
        self.assertEqual(self.hold_review.call_count,2)
        self.review.assert_not_called()
        self.assertEqual(self.app["environment"][m.REVIEW+"MERGE"],PRIOR)

    def test_hold_legacy_plan_no_longer_matches_NEW_but_is_not_replaced(self):
        self.setup_hold()
        self.assertNotEqual(json.loads(self.files["plan.json"])["mergeSha"],TARGET)
        self.run_plan()
        self.files["replacement-exclusion.json"]+=b"changed"
        with self.assertRaisesRegex(m.Hold,"HOLD_MANIFEST_BINDING"): self.run_plan()

    def test_hold_manifest_allows_prior_exclusion_only_with_exact_root_backup(self):
        self.setup_hold()
        old_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        backup_bytes = self.files["replacement-exclusion.json"]
        self.files["replacement-exclusion.json"] = b"fresh audited replacement exclusion"
        current_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        old_manifest = {**self.manifest, "mergeSha":PRIOR, "candidateSha":HEAD,
                        "priorMergeSha":"0"*40, "legacyAuthoritySha256":old_authority}
        new_manifest = {**self.manifest, "legacyAuthoritySha256":current_authority}
        backup = m.LEGACY_REPLACEMENT_EXCLUSION_BACKUP
        prior_path = m.HOLD_ROOT / ("release-" + PRIOR) / "release.json"
        target_path = m.HOLD_ROOT / ("release-" + TARGET) / "release.json"
        def read_bytes(path):
            if path == backup:
                return backup_bytes
            if path == prior_path:
                return json.dumps(old_manifest).encode()
            if path == target_path:
                return json.dumps(new_manifest).encode()
            return self.files[path.name]
        m.Path.read_bytes.side_effect = read_bytes
        m.protected_hold.return_value = (11,12,13,14,15)
        original_lstat = Path.lstat
        def lstat(path):
            if path == backup:
                return os.stat_result((stat.S_IFREG | 0o400, 123, 1, 1, 0, 0,
                                       len(backup_bytes), 0, 0, 0))
            return original_lstat(path)
        self.mock(m.Path, "lstat", autospec=True, side_effect=lstat)

        prior, _, _, transition_stamp = m.hold_manifest(
            PRIOR, current_authority, allow_legacy_replacement_exclusion=True)
        self.assertEqual(prior["legacyAuthoritySha256"], old_authority)
        self.assertIsNotNone(transition_stamp)
        with self.assertRaisesRegex(m.Hold, "HOLD_MANIFEST_BINDING"):
            m.hold_manifest(PRIOR, current_authority)
        current, _, _, no_transition = m.hold_manifest(TARGET, current_authority)
        self.assertEqual(current["legacyAuthoritySha256"], current_authority)
        self.assertIsNone(no_transition)

    def test_hold_manifest_rejects_changed_or_writable_legacy_backup(self):
        self.setup_hold()
        old_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        current_bytes = b"fresh audited replacement exclusion"
        backup_bytes = b"tampered prior bytes"
        self.files["replacement-exclusion.json"] = current_bytes
        current_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        old_manifest = {**self.manifest, "mergeSha":PRIOR, "candidateSha":HEAD,
                        "priorMergeSha":"0"*40, "legacyAuthoritySha256":old_authority}
        backup = m.LEGACY_REPLACEMENT_EXCLUSION_BACKUP
        prior_path = m.HOLD_ROOT / ("release-" + PRIOR) / "release.json"
        m.Path.read_bytes.side_effect=lambda path: backup_bytes if path == backup else (
            json.dumps(old_manifest).encode() if path == prior_path else self.files[path.name])
        m.protected_hold.return_value = (11,12,13,14,15)
        original_lstat = Path.lstat
        def lstat(path):
            if path == backup:
                return os.stat_result((stat.S_IFREG | 0o400, 123, 1, 1, 0, 0,
                                       len(backup_bytes), 0, 0, 0))
            return original_lstat(path)
        self.mock(m.Path, "lstat", autospec=True, side_effect=lstat)
        with self.assertRaisesRegex(m.Hold, "HOLD_LEGACY_EXCLUSION_BACKUP_DIGEST"):
            m.hold_manifest(PRIOR, current_authority, allow_legacy_replacement_exclusion=True)

        backup_bytes = self.files["replacement-exclusion.json"]
        def writable_lstat(path):
            if path == backup:
                return os.stat_result((stat.S_IFREG | 0o600, 123, 1, 1, 0, 0,
                                       len(backup_bytes), 0, 0, 0))
            return original_lstat(path)
        m.Path.lstat.side_effect=writable_lstat
        m.Path.read_bytes.side_effect=lambda path: backup_bytes if path == backup else (
            json.dumps(old_manifest).encode() if path == prior_path else self.files[path.name])
        with self.assertRaisesRegex(m.Hold, "HOLD_LEGACY_EXCLUSION_BACKUP_CUSTODY"):
            m.hold_manifest(PRIOR, current_authority, allow_legacy_replacement_exclusion=True)

    def test_hold_denies_stale_prior_or_authorization(self):
        self.setup_hold()
        for change in ({"priorMergeSha":NEW},{"priorImageId":"sha256:"+"9"*64},
                       {"grantsExecution":True},{"grantsClaim":True},{"grantsAck":True},
                       {"environment":"PROD"},{"mergeSha":PRIOR},{"prNumber":True}):
            with self.subTest(change=change):
                data={**self.manifest,**change}
                self.files["release.json"]=json.dumps(data).encode()
                with self.assertRaises(m.Hold): self.run_plan()
        self.hold_review.assert_not_called()

    def test_hold_denies_privilege_activation_or_unrelated_config_drift(self):
        self.setup_hold()
        for k,v in [(k,"true") for k in m.HOLD_OFF]+[
            ("B00106_FUTURE_UNKNOWN_ENABLED","true"),("QA_VARIABLE","changed"),
            (m.REVIEW+"MERGE",TARGET),("RUN_STARTUP_MIGRATIONS","true"),
            ("PUBLIC_APP_BASE_URL","https://ai-task.cstlogistic.co.id"),
            (m.HOLD_MARKER,"false")]:
            with self.subTest(k=k),patch.dict(self.app["environment"],{k:v}),self.assertRaises(m.Hold):
                self.run_plan()
        self.hold_review.assert_not_called()

    def test_hold_does_not_cutover_if_prior_execution_is_active(self):
        self.setup_hold()
        self.old["services"]["app"]["environment"]["B00106_SUCCESSOR_RECEIVER_EXECUTE"]="true"
        self.ct["Config"]["Env"]=["=".join(kv) for kv in self.old["services"]["app"]["environment"].items()]
        with self.assertRaisesRegex(m.Hold,"HOLD_PRIOR_EXECUTION_NOT_OFF"): self.run_plan()

    def test_hold_allows_only_owner_approved_disable_of_exact_eight_prior_flags(self):
        self.setup_hold()
        prior_release = m.HOLD_ROOT / ("release-" + PRIOR) / "release.json"
        prior_overlay = str(prior_release.with_name("compose-hold.yml"))
        old = self.old["services"]["app"]
        old["environment"][m.HOLD_MARKER] = "true"
        old["environment"].update({k:"true" for k in m.B00106_DISABLE_ONLY_KEYS})
        # The previously observed owner-OTP issue switch is not part of this
        # eight-key consent and must already be off.
        old["environment"]["B00106_OWNER_OTP_ISSUE_ENABLED"] = "false"
        old["environment"][m.REVIEW+"PR"] = "517"
        old["environment"][m.REVIEW+"HEAD"] = old["environment"][m.SOURCE]
        old["image"] = "ai-task-hub:dev-hold-" + PRIOR[:12]
        self.ct["Config"]["Env"] = ["=".join(kv) for kv in old["environment"].items()]
        self.ct["Config"]["Image"] = old["image"]
        self.ct["Image"] = self.rollback_id = "sha256:" + "1"*64
        self.labels[m.CONFIG+"project.config_files"] = ",".join(LOCAL + EXTRA + [prior_overlay])

        authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        prior_manifest = {
            "kind":"CST_DEV_INDEPENDENT_HOLD_RELEASE", "version":1, "environment":"CST-DEV",
            "mergeSha":PRIOR, "candidateSha":HEAD, "prNumber":516, "priorMergeSha":NEW,
            "priorImage":old["image"], "priorImageId":self.ct["Image"],
            "legacyAuthoritySha256":authority, "grantsClaim":False,
            "grantsExecution":False, "grantsAck":False, "ownerDecisionRef":"owner-dev-hold-prior",
        }
        # Mirror the actual CST-DEV predecessor: its root manifest contains an
        # active refresh authorization and the matching consent pins.
        prior_statement = {
            **m.B00106_REFRESH_FIXED,
            "deployedSha":NEW,
            "consentBaseSha":PRIOR,
            "candidateSha":HEAD,
            "mergeSha":PRIOR,
            "manifestSha256":"1"*64,
            "exclusionSha256":"2"*64,
            "reviewEvidenceSha256":"3"*64,
            "parentHistorySha256":"4"*64,
            "archiveHistorySha256":"5"*64,
            "predecessorAcceptanceSha256":"6"*64,
            "deadline":"2026-12-21T20:30:00Z",
        }
        prior_activation = {
            "consentPrNumber":509,
            "approvalHead":"f"*40,
            "statement":prior_statement,
        }
        prior_manifest["b00106RefreshActivation"] = prior_activation
        old["environment"].update({
            m.B00106_REFRESH_CONSENT_PR:"509",
            m.B00106_REFRESH_CONSENT_HEAD:"f"*40,
            m.B00106_REFRESH_DEADLINE:prior_statement["deadline"],
            m.B00106_REFRESH_DEPLOYED_SHA:NEW,
            m.B00106_REFRESH_CONSENT_BASE_SHA:PRIOR,
        })
        self.manifest["priorImage"] = old["image"]
        self.manifest["priorImageId"] = self.ct["Image"]
        self.manifest["b00106DisableOnly"] = {
            "kind":"CST_DEV_B00106_DISABLE_ONLY_V1",
            "priorMergeSha":PRIOR,
            "priorImageId":self.ct["Image"],
            "keys":sorted(m.B00106_DISABLE_ONLY_KEYS),
            "priorTrueKeys":sorted(m.B00106_DISABLE_ONLY_KEYS),
            "ownerConsentRef":m.B00106_DISABLE_ONLY_CONSENT_REF,
        }
        target_release = m.HOLD_ROOT / ("release-" + TARGET) / "release.json"
        target_manifest_bytes = json.dumps(self.manifest).encode()
        prior_manifest_bytes = json.dumps(prior_manifest).encode()
        def read_bytes(path):
            if path == prior_release:
                return prior_manifest_bytes
            if path == target_release:
                return target_manifest_bytes
            return self.files[path.name]
        m.Path.read_bytes.side_effect = read_bytes

        self.new = copy.deepcopy(self.old)
        self.app = self.new["services"]["app"]
        self.app["image"] = "ai-task-hub:dev-hold-" + TARGET[:12]
"""Offline fixtures. Never invoke a real deployment, Docker daemon or GitHub."""
import contextlib
import copy
import os
from importlib.util import module_from_spec, spec_from_file_location
from io import StringIO
import json
from pathlib import Path
import subprocess
import stat
import tempfile
import unittest
from unittest.mock import patch

spec = spec_from_file_location("planner", Path(__file__).with_name("hostinger-dev-compose.py"))
m = module_from_spec(spec)
spec.loader.exec_module(m)
PRIOR, TARGET, HEAD, NEW = (c * 40 for c in "abcd")
BASE = ["deploy/hostinger/docker-compose.yml", "deploy/hostinger/docker-compose.development.trust.yml",
        "/etc/ai-task/staging.yml", "/etc/ai-task/consent.yml",
        "/etc/ai-task/renewal.yml", "/etc/ai-task/issue1947.yml"]
LOCAL = ["/previous/"+Path(f).name if i < 2 else f for i, f in enumerate(BASE)]
EXTRA = [str(m.ROOT / ("staged-"+key) / ("compose-"+name+".yml")) for key, name in [
    ("11111111", "successor-staged"), ("11111111", "preserve-core-network"),
    ("11111111", "successor-owner-ready"), ("22222222", "hotfix"), ("33333333", "hotfix"),
    (HEAD[:8], "hotfix")]]
FINAL = str(m.ROOT / ("staged-"+NEW[:8]) / "compose-hotfix.yml")


def environment(head, merge, pr):
    return {"NODE_ENV": "development", "APP_ENV": "development",
            "PUBLIC_APP_BASE_URL": "https://dev-ai-task.cstlogistic.co.id",
            m.SOURCE: head, m.REVIEW+"PR": str(pr), m.REVIEW+"HEAD": head,
            m.REVIEW+"MERGE": merge, "B00106_SUCCESSOR_RELEASE_ENABLED": "true",
            "AI_TASK_DEV_B00106_RELEASE_ID": "test", "AI_TASK_DEV_B00106_OPENAI_MODEL": "test",
            "AI_TASK_DEV_B00106_NODE_BIN": "node", "RUN_STARTUP_MIGRATIONS": "false",
            "AI_TASK_DEV_B00106_EXECUTE": "false", "B00106_SUCCESSOR_COORDINATOR_ENABLED": "false",
            "B00106_OWNER_IDENTITY_OTP_ENABLED": "false", "QA_VARIABLE": "unchanged"}


def image_config(env, tag):
    return {"name": m.NAME, "networks": {"default": {"name": "private"}},
            "services": {"app": {"container_name": m.NAME, "environment": env,
             "image": "ai-task-hub:dev-"+tag[:8], "restart": "unless-stopped",
             "networks": ["default"], "healthcheck": {"test": ["CMD", "test"]},
             "volumes": [{"type":"bind", "source":"/qa", "target":"/inside", "read_only":True}],
             "ports": [{"host_ip":"127.0.0.1", "published":"8021", "target":8080,"protocol":"tcp"}]}}}


def documents(head=NEW, merge=TARGET):
    cfg = {"releaseId":"test", "sourceCommit":head, "provider":"openai", "node":"node", "model":"test"}
    common = dict(version=1, environment="CST-DEV", successorId="qa", candidateSha=head, mergeSha=merge)
    rec = dict(common, kind="B00106_ADMINISTRATIVE_EXCLUSION_RECEIPT",
               configSha256=m.digest(json.dumps(cfg,sort_keys=True,separators=(",",":")).encode()),
               grantsClaim=False, grantsExecution=False, grantsAck=False)
    raw = json.dumps(rec).encode()
    plan = dict(common, kind="B00106_SUCCESSOR_ACTIVATION_PLAN", config=cfg, exclusionReceiptSha256=m.digest(raw))
    return {"plan.json":json.dumps(plan).encode(), "exclusion.json":raw}


class Planner(unittest.TestCase):
    def mock(self, obj, key, **kwargs):
        p = patch.object(obj, key, **kwargs)
        self.addCleanup(p.stop)
        return p.start()

    def setUp(self):
        self.files = documents()
        self.old = image_config(environment(HEAD, PRIOR, 438), PRIOR)
        self.new = image_config(environment(NEW, TARGET, 555), TARGET)
        self.app = self.new["services"]["app"]
        self.labels = {m.CONFIG+"project":m.NAME, m.CONFIG+"service":"app",
                       m.CONFIG+"project.environment_file":m.ENV, m.CONFIG+"project.working_dir":"/previous",
                       m.CONFIG+"project.config_files":",".join(LOCAL+EXTRA)}
        self.ct = {"Name":"/"+m.NAME, "Id":"test-id", "Image":"original",
                   "State":{"Health":{"Status":"healthy"}},
                   "Config":{"User":"node","Labels":self.labels, "Env":["=".join(t) for t in environment(HEAD, PRIOR,438).items()],
                             "Image":self.old["services"]["app"]["image"],"Healthcheck":{"Test":["CMD","test"]}},
                   "Mounts":[{"Type":"bind", "Source":"/qa", "Destination":"/inside","RW":False}],
                   "NetworkSettings":{"Networks":{"private":{}}},
                   "HostConfig":{"PortBindings":{"8080/tcp":[{"HostIp":"127.0.0.1","HostPort":"8021"}]},
                                 "RestartPolicy":{"Name":"unless-stopped"}}}
        self.mock(m.os.path, "lexists", return_value=True)
        self.mock(m, "has_hold_manifest", return_value=False)
        self.mock(m, "protected", return_value=(1,2,3,4,5))
        self.mock(m.Path, "read_bytes", autospec=True,side_effect=lambda p:self.files[p.name])
        self.review = self.mock(m, "verify_review")
        self.custody = self.mock(m, "auth_custody", return_value=((1,2,"same"),(3,4,"same")))
        self.proc = self.mock(m,"output",side_effect=lambda *a: b"test-id" if a[1]=="ps" else PRIOR.encode())
        self.docker = self.mock(m,"docker",side_effect=self.command)
        self.rollback_id = "original"

    def command(self, *a):
        if a[0]=="inspect":
            return [self.ct]
        if a[0]=="image":
            tag = a[-1]
            ident = "original" if tag=="original" else ("new" if tag==self.app["image"] else self.rollback_id)
            return [{"Id":ident,"Config":{"User":"node","Env":[]}}]
        self.assertEqual(a[0], "compose")
        self.assertEqual(a[-3:], ("config","--format","json"))
        requested = list(a[4:-3:2])
        if requested==BASE+EXTRA:
            return self.old
        self.assertEqual(requested, BASE+EXTRA+[FINAL])
        return self.new

    def run_plan(self, target=TARGET, built=False):
        return m.plan(target, m.ENV, BASE, built)

    def test_success_and_recheck(self):
        before = self.run_plan()
        self.assertEqual(before[1:], EXTRA+[FINAL])
        self.assertEqual(before,self.run_plan(built=True))
        self.assertEqual(self.review.call_count,2)

    def test_deployment_cannot_use_another_service(self):
        self.labels[m.CONFIG+"project"]="another-project"
        with self.assertRaisesRegex(m.Hold,"PROJECT"): self.run_plan()

    def test_invalid_config_or_head_cannot_replace_approval(self):
        self.files=documents(NEW[:8]+"e"*32,TARGET)
        with self.assertRaisesRegex(m.Hold,"PLAN_MISMATCH"): self.run_plan()
        self.files=documents()
        self.app["environment"]["AI_TASK_DEV_B00106_RELEASE_ID"]="other"
        with self.assertRaisesRegex(m.Hold,"PLAN_MISMATCH"): self.run_plan()

    def test_changed_plan_stamp_is_not_a_stable_build(self):
        first=self.run_plan()
        m.protected.return_value=(2,3,4,5,7)
        self.assertNotEqual(first,self.run_plan(built=True))

    def test_service_policy_and_active_binding(self):
        with patch.dict(self.app,{"privileged":True}),self.assertRaisesRegex(m.Hold,"SERVICE_POLICY"):
            self.run_plan()
        self.proc.side_effect=lambda *a: b"test-id" if a[1]=="ps" else TARGET.encode()
        with self.assertRaisesRegex(m.Hold,"ACTIVE_BINDING"): self.run_plan()

    def test_current_idempotent(self):
        self.files=documents(HEAD,PRIOR)
        self.assertEqual(self.run_plan(PRIOR),["CURRENT"])
        self.review.assert_not_called()

    def test_old_evidence_cannot_transfer(self):
        self.files=documents(HEAD,PRIOR)
        with self.assertRaisesRegex(m.Hold,"TRANSITION_REQUIRED"):
            self.run_plan()
        self.review.assert_not_called()

    def test_approval_cannot_be_inferred_from_review(self):
        self.files["exclusion.json"]+=b" "
        with self.assertRaisesRegex(m.Hold,"RECEIPT_MISMATCH"):
            self.run_plan()
        self.review.assert_not_called()

    def test_denied_review(self):
        self.review.side_effect=m.Hold("REVIEW_UNAVAILABLE_OR_INVALID")
        with self.assertRaisesRegex(m.Hold,"REVIEW_UNAVAILABLE_OR_INVALID"):
            self.run_plan()

    def test_wrong_pins(self):
        for key in [m.SOURCE, m.REVIEW+"HEAD",m.REVIEW+"MERGE",m.REVIEW+"PR"]:
            with self.subTest(key=key),patch.dict(self.app["environment"], {key:"invalid"}),self.assertRaises(m.Hold):
                self.run_plan()

    def test_reject_retag(self):
        self.app["image"]=self.ct["Config"]["Image"]
        with self.assertRaisesRegex(m.Hold,"DISTINCT_IMAGE"):
            self.run_plan()

    def test_rollback_tag_must_exist(self):
        self.rollback_id="different"
        with self.assertRaisesRegex(m.Hold,"ROLLBACK_IMAGE"):
            self.run_plan()

    def test_disabled_action_stays_disabled(self):
        for flag in ["AI_TASK_DEV_B00106_EXECUTE","B00106_SUCCESSOR_COORDINATOR_ENABLED","ISSUE1968_PANEL_HOLD_ENABLED",
                     "RUN_STARTUP_MIGRATIONS","B00106_OWNER_IDENTITY_OTP_ENABLED"]:
            with self.subTest(flag=flag),patch.dict(self.app["environment"],{flag:"true"}),self.assertRaises(m.Hold):
                self.run_plan()

    def test_lost_or_altered_settings(self):
        with patch.dict(self.app["environment"]):
            del self.app["environment"]["QA_VARIABLE"]
            with self.assertRaisesRegex(m.Hold,"ENV_DRIFT"): self.run_plan()
        self.run_plan()
        self.app["environment"]["QA_VARIABLE"]="changed"
        with self.assertRaisesRegex(m.Hold,"ENV_DRIFT"): self.run_plan(built=True)

    def test_fail_closed_no_docker(self):
        self.proc.side_effect=subprocess.CalledProcessError(1,"docker",stderr="sensitive-sentinel")
        err, out = StringIO(),StringIO()
        with contextlib.redirect_stderr(err),contextlib.redirect_stdout(out):
            self.assertEqual(m.main(["before",TARGET,m.ENV,"-f",BASE[0]]),2)
        self.assertEqual(err.getvalue(),"DEV_COMPOSE_HOLD_INSPECTION_FAILED\n")
        self.assertEqual(out.getvalue(),"")

    def test_missing_container(self):
        self.proc.side_effect=lambda *args:b""
        with self.assertRaisesRegex(m.Hold,"ACTIVE_CONTAINER_REQUIRED"): self.run_plan()

    def test_missing_protected_root(self):
        m.os.path.lexists.return_value=False
        with self.assertRaisesRegex(m.Hold,"ACTIVATION_ROOT_MISSING"): self.run_plan()

    def test_no_overlay_guessing(self):
        for tail in ([], EXTRA+EXTRA, EXTRA+["/tmp/test.yml"], EXTRA+[str(m.ROOT)+"/../x.yml"]):
            self.labels[m.CONFIG+"project.config_files"]=",".join(LOCAL+tail)
            with self.assertRaises(m.Hold): self.run_plan()

    def test_partial_baseline(self):
        with self.assertRaisesRegex(m.Hold,"LAYER"): m.plan(TARGET,m.ENV,BASE[:-1])

    def test_wrong_target(self):
        with self.assertRaisesRegex(m.Hold,"DEV_TARGET"): m.plan(TARGET,"/not/dev",BASE)
        self.app["environment"]["APP_ENV"]="production"
        with self.assertRaisesRegex(m.Hold,"DEV_ONLY"): self.run_plan()

    def test_mount_network_ports_drift(self):
        for attr in ["volumes","networks","ports"]:
            with self.subTest(key=attr),patch.dict(self.app,{attr:[]}),self.assertRaises(m.Hold): self.run_plan()

    def test_active_drift(self):
        self.old["services"]["app"]["environment"]["QA_VARIABLE"]="changed"
        with self.assertRaisesRegex(m.Hold,"ACTIVE_DRIFT"): self.run_plan()

    def enable_auth(self):
        self.app["environment"].update(m.AUTH_ENV)
        self.app["volumes"].append(copy.deepcopy(m.AUTH_MOUNT))

    def test_exact_auth_transition_passes_and_rechecks(self):
        self.enable_auth()
        self.assertEqual(self.run_plan(), self.run_plan(built=True))
        self.assertEqual(self.custody.call_count, 4)
        self.assertEqual(self.review.call_args.args[0]["B00106_GITHUB_APP_ID"], "6283799")

    def test_auth_cannot_reuse_old_authority(self):
        self.enable_auth()
        self.files=documents(HEAD,PRIOR)
        with self.assertRaisesRegex(m.Hold,"TRANSITION_REQUIRED"): self.run_plan()
        self.custody.assert_not_called()

    def test_auth_scope_rejects_partial_wrong_installation_or_extra(self):
        for edits in ({"B00106_GITHUB_APP_REVIEW_AUTH_ENABLED":"false"},
                      {"B00106_GITHUB_APP_ID":"1"}, {"B00106_GITHUB_APP_INSTALLATION_ID":"2"},
                      {"B00106_GITHUB_APP_EXTRA":"true"}):
            with self.subTest(edits=edits):
                self.app["environment"].update(m.AUTH_ENV)
                with patch.dict(self.app["environment"], edits),self.assertRaisesRegex(m.Hold,"AUTH_SCOPE"):
                    if not self.app["volumes"][-1] == m.AUTH_MOUNT:
                        self.app["volumes"].append(copy.deepcopy(m.AUTH_MOUNT))
                    self.run_plan()
        with patch.dict(self.app["environment"]):
            del self.app["environment"]["B00106_GITHUB_APP_ID"]
            with self.assertRaisesRegex(m.Hold,"AUTH_SCOPE"): self.run_plan()

    def test_auth_mount_must_be_single_exact_readonly_file(self):
        self.enable_auth()
        for change in ({"read_only":False},{"source":"/tmp/untrusted"},{"target":"/run/credentials"},
                       {"bind":{"create_host_path":True}},{"type":"volume"}):
            with self.subTest(change=change),patch.dict(self.app["volumes"][-1],change),self.assertRaises(m.Hold):
                self.run_plan()
        with patch.dict(self.app,{"volumes":self.app["volumes"]+[copy.deepcopy(m.AUTH_MOUNT)]}),self.assertRaises(m.Hold):
            self.run_plan()

    def test_auth_rejects_unrelated_drift_and_receiver_execution(self):
        self.enable_auth()
        for flag in ("QA_VARIABLE","B00106_SUCCESSOR_RECEIVER_EXECUTE","CREDENTIALS_DIRECTORY"):
            with self.subTest(flag=flag),patch.dict(self.app["environment"],{flag:"true"}),self.assertRaises(m.Hold):
                self.run_plan()
        with patch.dict(self.app["volumes"][0],{"read_only":False}),self.assertRaises(m.Hold):
            self.run_plan()

    def test_auth_key_change_holds_or_changes_fingerprint(self):
        self.enable_auth()
        self.custody.side_effect=[("one",),("two",)]
        with self.assertRaisesRegex(m.Hold,"AUTH_KEY_CHANGED"): self.run_plan()
        self.custody.side_effect=None
        self.custody.return_value=("one",)
        first=self.run_plan()
        self.custody.return_value=("two",)
        self.assertNotEqual(first,self.run_plan(built=True))

    def test_auth_custody_denial(self):
        self.enable_auth()
        self.custody.side_effect=m.Hold("AUTH_KEY_CUSTODY")
        with self.assertRaisesRegex(m.Hold,"AUTH_KEY_CUSTODY"): self.run_plan()
        self.review.assert_not_called()

    def test_auth_already_enabled_cannot_downgrade(self):
        self.old["services"]["app"]["environment"].update(m.AUTH_ENV)
        self.old["services"]["app"]["volumes"].append(copy.deepcopy(m.AUTH_MOUNT))
        self.ct["Config"]["Env"] += ["=".join(kv) for kv in m.AUTH_ENV.items()]
        self.ct["Mounts"].append({"Type":"bind","Source":m.AUTH_SOURCE,"Destination":m.AUTH_TARGET,"RW":False})
        with self.assertRaisesRegex(m.Hold,"AUTH_DOWNGRADE"): self.run_plan()
        self.enable_auth()
        self.assertEqual(self.run_plan(), self.run_plan(built=True))

    def test_auth_new_runtime_image_user_must_be_node(self):
        self.enable_auth()
        original=self.command
        def wrong(*args):
            result=original(*args)
            if args[0]=="image" and args[-1]==self.app["image"]:
                result[0]["Config"]["User"]="root"
            return result
        self.docker.side_effect=wrong
        with self.assertRaisesRegex(m.Hold,"AUTH_RUNTIME_USER"): self.run_plan(built=True)

    def setup_hold(self):
        # No real host/files/DB/GitHub; exact preserved activation pins in the prior image.
        self.files=documents(HEAD,PRIOR)
        self.files["replacement-exclusion.json"]=b"retained historical bytes"
        old=self.old["services"]["app"]
        old["environment"].update(m.AUTH_ENV)
        old["environment"].update({k:"false" for k in m.HOLD_OFF})
        old["environment"]["B00106_SUCCESSOR_RELEASE_ENABLED"]="false"
        old["environment"]["B00106_OWNER_OTP_ISSUE_ENABLED"]="true"
        old["environment"].update({k:"false" for k in m.JOB08_OFF})
        old["volumes"].append(copy.deepcopy(m.AUTH_MOUNT))
        self.ct["Config"]["Env"]=["=".join(kv) for kv in old["environment"].items()]
        self.ct["Mounts"].append({"Type":"bind","Source":m.AUTH_SOURCE,"Destination":m.AUTH_TARGET,"RW":False})
        self.ct["Image"]=self.rollback_id="sha256:"+"1"*64
        self.new=copy.deepcopy(self.old)
        self.app=self.new["services"]["app"]
        self.app["image"]="ai-task-hub:dev-hold-"+TARGET[:12]
        self.app["environment"].update({k:"false" for k in m.HOLD_OFF})
        self.app["environment"].update({k:"false" for k in m.JOB08_OFF})
        # The disable-only transition must remove all five stale consent pins.
        for key in (m.B00106_REFRESH_CONSENT_PR, m.B00106_REFRESH_CONSENT_HEAD,
                    m.B00106_REFRESH_DEADLINE, m.B00106_REFRESH_DEPLOYED_SHA,
                    m.B00106_REFRESH_CONSENT_BASE_SHA):
            self.app["environment"].pop(key, None)
        self.app["environment"][m.B00106_SOURCE_MERGE]=TARGET
        self.app["environment"][m.HOLD_MARKER]="true"
        self.manifest={"kind":"CST_DEV_INDEPENDENT_HOLD_RELEASE","version":1,"environment":"CST-DEV",
            "mergeSha":TARGET,"candidateSha":NEW,"prNumber":555,"priorMergeSha":PRIOR,
            "priorImage":old["image"],"priorImageId":self.ct["Image"],
            "legacyAuthoritySha256":{n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES},
            "grantsClaim":False,"grantsExecution":False,"grantsAck":False,"ownerDecisionRef":"owner-dev-hold-1"}
        self.files["release.json"]=json.dumps(self.manifest).encode()
        self.hold_final=str(m.HOLD_ROOT/("release-"+TARGET)/"compose-hold.yml")
        m.has_hold_manifest.return_value=True
        self.mock(m,"protected_hold",return_value=(11,12,13,14,15))
        self.hold_review=self.mock(m,"verify_hold_review")
        self.core=self.mock(m,"check_core_off",return_value="core-dev-id")
        def command(*a):
            if a[0]=="inspect": return [self.ct]
            if a[0]=="image":
                ident=("sha256:"+"2"*64) if a[-1]==self.app["image"] else self.rollback_id
                return [{"Id":ident,"Config":{"User":"node","Env":[]}}]
            self.assertEqual(a[0],"compose")
            req=list(a[4:-3:2])
            if req==BASE+EXTRA: return self.old
            self.assertEqual(req,BASE+EXTRA+[self.hold_final])
            return self.new
        self.docker.side_effect=command

    def test_independent_hold_release_is_explicit_and_stable(self):
        self.setup_hold()
        first=self.run_plan()
        self.assertEqual(first[1:],EXTRA+[self.hold_final])
        self.assertEqual(first,self.run_plan(built=True))
        self.assertEqual(self.hold_review.call_count,2)
        self.review.assert_not_called()
        self.assertEqual(self.app["environment"][m.REVIEW+"MERGE"],PRIOR)

    def test_hold_legacy_plan_no_longer_matches_NEW_but_is_not_replaced(self):
        self.setup_hold()
        self.assertNotEqual(json.loads(self.files["plan.json"])["mergeSha"],TARGET)
        self.run_plan()
        self.files["replacement-exclusion.json"]+=b"changed"
        with self.assertRaisesRegex(m.Hold,"HOLD_MANIFEST_BINDING"): self.run_plan()

    def test_hold_manifest_allows_prior_exclusion_only_with_exact_root_backup(self):
        self.setup_hold()
        old_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        backup_bytes = self.files["replacement-exclusion.json"]
        self.files["replacement-exclusion.json"] = b"fresh audited replacement exclusion"
        current_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        old_manifest = {**self.manifest, "mergeSha":PRIOR, "candidateSha":HEAD,
                        "priorMergeSha":"0"*40, "legacyAuthoritySha256":old_authority}
        new_manifest = {**self.manifest, "legacyAuthoritySha256":current_authority}
        backup = m.LEGACY_REPLACEMENT_EXCLUSION_BACKUP
        prior_path = m.HOLD_ROOT / ("release-" + PRIOR) / "release.json"
        target_path = m.HOLD_ROOT / ("release-" + TARGET) / "release.json"
        def read_bytes(path):
            if path == backup:
                return backup_bytes
            if path == prior_path:
                return json.dumps(old_manifest).encode()
            if path == target_path:
                return json.dumps(new_manifest).encode()
            return self.files[path.name]
        m.Path.read_bytes.side_effect = read_bytes
        m.protected_hold.return_value = (11,12,13,14,15)
        original_lstat = Path.lstat
        def lstat(path):
            if path == backup:
                return os.stat_result((stat.S_IFREG | 0o400, 123, 1, 1, 0, 0,
                                       len(backup_bytes), 0, 0, 0))
            return original_lstat(path)
        self.mock(m.Path, "lstat", autospec=True, side_effect=lstat)

        prior, _, _, transition_stamp = m.hold_manifest(
            PRIOR, current_authority, allow_legacy_replacement_exclusion=True)
        self.assertEqual(prior["legacyAuthoritySha256"], old_authority)
        self.assertIsNotNone(transition_stamp)
        with self.assertRaisesRegex(m.Hold, "HOLD_MANIFEST_BINDING"):
            m.hold_manifest(PRIOR, current_authority)
        current, _, _, no_transition = m.hold_manifest(TARGET, current_authority)
        self.assertEqual(current["legacyAuthoritySha256"], current_authority)
        self.assertIsNone(no_transition)

    def test_hold_manifest_rejects_changed_or_writable_legacy_backup(self):
        self.setup_hold()
        old_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        current_bytes = b"fresh audited replacement exclusion"
        backup_bytes = b"tampered prior bytes"
        self.files["replacement-exclusion.json"] = current_bytes
        current_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        old_manifest = {**self.manifest, "mergeSha":PRIOR, "candidateSha":HEAD,
                        "priorMergeSha":"0"*40, "legacyAuthoritySha256":old_authority}
        backup = m.LEGACY_REPLACEMENT_EXCLUSION_BACKUP
        prior_path = m.HOLD_ROOT / ("release-" + PRIOR) / "release.json"
        m.Path.read_bytes.side_effect=lambda path: backup_bytes if path == backup else (
            json.dumps(old_manifest).encode() if path == prior_path else self.files[path.name])
        m.protected_hold.return_value = (11,12,13,14,15)
        original_lstat = Path.lstat
        def lstat(path):
            if path == backup:
                return os.stat_result((stat.S_IFREG | 0o400, 123, 1, 1, 0, 0,
                                       len(backup_bytes), 0, 0, 0))
            return original_lstat(path)
        self.mock(m.Path, "lstat", autospec=True, side_effect=lstat)
        with self.assertRaisesRegex(m.Hold, "HOLD_LEGACY_EXCLUSION_BACKUP_DIGEST"):
            m.hold_manifest(PRIOR, current_authority, allow_legacy_replacement_exclusion=True)

        backup_bytes = self.files["replacement-exclusion.json"]
        def writable_lstat(path):
            if path == backup:
                return os.stat_result((stat.S_IFREG | 0o600, 123, 1, 1, 0, 0,
                                       len(backup_bytes), 0, 0, 0))
            return original_lstat(path)
        m.Path.lstat.side_effect=writable_lstat
        m.Path.read_bytes.side_effect=lambda path: backup_bytes if path == backup else (
            json.dumps(old_manifest).encode() if path == prior_path else self.files[path.name])
        with self.assertRaisesRegex(m.Hold, "HOLD_LEGACY_EXCLUSION_BACKUP_CUSTODY"):
            m.hold_manifest(PRIOR, current_authority, allow_legacy_replacement_exclusion=True)

    def test_hold_denies_stale_prior_or_authorization(self):
        self.setup_hold()
        for change in ({"priorMergeSha":NEW},{"priorImageId":"sha256:"+"9"*64},
                       {"grantsExecution":True},{"grantsClaim":True},{"grantsAck":True},
                       {"environment":"PROD"},{"mergeSha":PRIOR},{"prNumber":True}):
            with self.subTest(change=change):
                data={**self.manifest,**change}
                self.files["release.json"]=json.dumps(data).encode()
                with self.assertRaises(m.Hold): self.run_plan()
        self.hold_review.assert_not_called()

    def test_hold_denies_privilege_activation_or_unrelated_config_drift(self):
        self.setup_hold()
        for k,v in [(k,"true") for k in m.HOLD_OFF]+[
            ("B00106_FUTURE_UNKNOWN_ENABLED","true"),("QA_VARIABLE","changed"),
            (m.REVIEW+"MERGE",TARGET),("RUN_STARTUP_MIGRATIONS","true"),
            ("PUBLIC_APP_BASE_URL","https://ai-task.cstlogistic.co.id"),
            (m.HOLD_MARKER,"false")]:
            with self.subTest(k=k),patch.dict(self.app["environment"],{k:v}),self.assertRaises(m.Hold):
                self.run_plan()
        self.hold_review.assert_not_called()

    def test_hold_does_not_cutover_if_prior_execution_is_active(self):
        self.setup_hold()
        self.old["services"]["app"]["environment"]["B00106_SUCCESSOR_RECEIVER_EXECUTE"]="true"
        self.ct["Config"]["Env"]=["=".join(kv) for kv in self.old["services"]["app"]["environment"].items()]
        with self.assertRaisesRegex(m.Hold,"HOLD_PRIOR_EXECUTION_NOT_OFF"): self.run_plan()

    def test_hold_allows_only_owner_approved_disable_of_exact_eight_prior_flags(self):
        self.setup_hold()
        prior_release = m.HOLD_ROOT / ("release-" + PRIOR) / "release.json"
        prior_overlay = str(prior_release.with_name("compose-hold.yml"))
        old = self.old["services"]["app"]
        old["environment"][m.HOLD_MARKER] = "true"
        old["environment"].update({k:"true" for k in m.B00106_DISABLE_ONLY_KEYS})
        # The previously observed owner-OTP issue switch is not part of this
        # eight-key consent and must already be off.
        old["environment"]["B00106_OWNER_OTP_ISSUE_ENABLED"] = "false"
        old["environment"][m.REVIEW+"PR"] = "517"
        old["environment"][m.REVIEW+"HEAD"] = old["environment"][m.SOURCE]
        old["image"] = "ai-task-hub:dev-hold-" + PRIOR[:12]
        self.ct["Config"]["Env"] = ["=".join(kv) for kv in old["environment"].items()]
        self.ct["Config"]["Image"] = old["image"]
        self.ct["Image"] = self.rollback_id = "sha256:" + "1"*64
        self.labels[m.CONFIG+"project.config_files"] = ",".join(LOCAL + EXTRA + [prior_overlay])

        authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        prior_manifest = {
            "kind":"CST_DEV_INDEPENDENT_HOLD_RELEASE", "version":1, "environment":"CST-DEV",
            "mergeSha":PRIOR, "candidateSha":HEAD, "prNumber":516, "priorMergeSha":NEW,
            "priorImage":old["image"], "priorImageId":self.ct["Image"],
            "legacyAuthoritySha256":authority, "grantsClaim":False,
            "grantsExecution":False, "grantsAck":False, "ownerDecisionRef":"owner-dev-hold-prior",
        }
        # Mirror the actual CST-DEV predecessor: its root manifest contains an
        # active refresh authorization and the matching consent pins.
        prior_statement = {
            **m.B00106_REFRESH_FIXED,
            "deployedSha":NEW,
            "consentBaseSha":PRIOR,
            "candidateSha":HEAD,
            "mergeSha":PRIOR,
            "manifestSha256":"1"*64,
            "exclusionSha256":"2"*64,
            "reviewEvidenceSha256":"3"*64,
            "parentHistorySha256":"4"*64,
            "archiveHistorySha256":"5"*64,
            "predecessorAcceptanceSha256":"6"*64,
            "deadline":"2026-12-21T20:30:00Z",
        }
        prior_activation = {
            "consentPrNumber":509,
            "approvalHead":"f"*40,
            "statement":prior_statement,
        }
        prior_manifest["b00106RefreshActivation"] = prior_activation
        old["environment"].update({
            m.B00106_REFRESH_CONSENT_PR:"509",
            m.B00106_REFRESH_CONSENT_HEAD:"f"*40,
            m.B00106_REFRESH_DEADLINE:prior_statement["deadline"],
            m.B00106_REFRESH_DEPLOYED_SHA:NEW,
            m.B00106_REFRESH_CONSENT_BASE_SHA:PRIOR,
        })
        self.manifest["priorImage"] = old["image"]
        self.manifest["priorImageId"] = self.ct["Image"]
        self.manifest["b00106DisableOnly"] = {
            "kind":"CST_DEV_B00106_DISABLE_ONLY_V1",
            "priorMergeSha":PRIOR,
            "priorImageId":self.ct["Image"],
            "keys":sorted(m.B00106_DISABLE_ONLY_KEYS),
            "priorTrueKeys":sorted(m.B00106_DISABLE_ONLY_KEYS),
            "ownerConsentRef":m.B00106_DISABLE_ONLY_CONSENT_REF,
        }
        target_release = m.HOLD_ROOT / ("release-" + TARGET) / "release.json"
        target_manifest_bytes = json.dumps(self.manifest).encode()
        prior_manifest_bytes = json.dumps(prior_manifest).encode()
        def read_bytes(path):
            if path == prior_release:
                return prior_manifest_bytes
            if path == target_release:
                return target_manifest_bytes
            return self.files[path.name]
        m.Path.read_bytes.side_effect = read_bytes

        self.new = copy.deepcopy(self.old)
        self.app = self.new["services"]["app"]
        self.app["image"] = "ai-task-hub:dev-hold-" + TARGET[:12]
