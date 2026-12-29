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

    def test_exact_preexisting_owner_and_issue1947_layers_are_admitted(self):
        external = list(m.APPROVED_EXTERNAL_LAYERS)
        checker = self.mock(m, "protected_file", return_value=("root-owned",))
        paths = LOCAL + external + EXTRA
        labels = dict(self.labels)
        labels[m.CONFIG+"project.config_files"] = ",".join(paths)
        self.assertEqual(m.layers(labels, BASE), external + EXTRA)
        self.assertEqual(checker.call_count, len(external))
        self.assertEqual([call.args[1] for call in checker.call_args_list],
                         [m.APPROVED_EXTERNAL_LAYERS[p] for p in external])

    def test_external_layer_allowlist_rejects_unknown_and_near_match_paths(self):
        for path in ("/etc/ai-task/issue1947-preconsent/compose-extra.yml",
                     "/etc/ai-task/b00106-owner-otp/compose-otp-disabled-stage.yml.bak",
                     "/etc/ai-task/other/compose-preconsent-disabled-stage.yml"):
            with self.subTest(path=path):
                labels = dict(self.labels)
                labels[m.CONFIG+"project.config_files"] = ",".join(LOCAL + [path] + EXTRA)
                with self.assertRaisesRegex(m.Hold, "UNRECOGNIZED_LAYER"):
                    m.layers(labels, BASE)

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

    def test_hold_manifest_allows_subsequent_exact_digest_addressed_backup(self):
        self.setup_hold()
        old_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        backup_bytes = self.files["replacement-exclusion.json"]
        self.files["replacement-exclusion.json"] = b"fresh audited replacement exclusion"
        current_authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        old_manifest = {**self.manifest, "mergeSha":PRIOR, "candidateSha":HEAD,
                        "priorMergeSha":"0"*40, "legacyAuthoritySha256":old_authority}
        new_manifest = {**self.manifest, "legacyAuthoritySha256":current_authority}
        backup = m.ROOT / ("replacement-exclusion.json.backup.sha256-" + old_authority["replacement-exclusion.json"])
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
        self.assertEqual(transition_stamp[0:2], (str(backup), old_authority["replacement-exclusion.json"]))
        self.assertTrue(m.unchanged_replacement_exclusion_backup(transition_stamp))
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

    def test_digest_addressed_exclusion_backup_is_bound_and_rechecked(self):
        self.setup_hold()
        raw = b"previous active exclusion"
        expected = m.digest(raw)
        backup = m.ROOT / ("replacement-exclusion.json.backup.sha256-" + expected)
        regular = os.stat_result((stat.S_IFREG | 0o400, 123, 1, 1, 0, 0,
                                  len(raw), 0, 0, 0))
        self.mock(m.Path, "lstat", autospec=True, return_value=regular)
        m.Path.read_bytes.side_effect = lambda path: raw if path == backup else self.fail("unexpected backup path")
        evidence = m.verify_legacy_replacement_exclusion_backup(expected)
        self.assertEqual(evidence[0:2], (str(backup), expected))
        self.assertTrue(m.unchanged_replacement_exclusion_backup(evidence))
        m.Path.read_bytes.side_effect = lambda path: b"changed" if path == backup else self.fail("fallback")
        with self.assertRaisesRegex(m.Hold, "HOLD_LEGACY_EXCLUSION_BACKUP_DIGEST"):
            m.unchanged_replacement_exclusion_backup(evidence)

    def test_digest_addressed_exclusion_backup_rejects_unsafe_custody(self):
        self.setup_hold()
        raw = b"previous active exclusion"
        expected = m.digest(raw)
        for mode, nlink, uid in [(stat.S_IFLNK | 0o400, 1, 0),
                                  (stat.S_IFREG | 0o600, 1, 0),
                                  (stat.S_IFREG | 0o400, 2, 0),
                                  (stat.S_IFREG | 0o400, 1, 1000)]:
            with self.subTest(mode=mode, nlink=nlink, uid=uid):
                with unittest.mock.patch.object(m.Path, "lstat", autospec=True,
                    return_value=os.stat_result((mode, 123, 1, nlink, uid, 0, len(raw), 0, 0, 0))):
                    with self.assertRaisesRegex(m.Hold, "HOLD_LEGACY_EXCLUSION_BACKUP_CUSTODY"):
                        m.verify_legacy_replacement_exclusion_backup(expected)
        with self.assertRaisesRegex(m.Hold, "HOLD_LEGACY_EXCLUSION_BACKUP_DIGEST"):
            m.verify_legacy_replacement_exclusion_backup("../invalid")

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
        # Mirror the actual CST-DEV predecessor: the prior root manifest carries
        # an active refresh authorization and the matching five consent pins.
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
        old["environment"][m.B00106_SOURCE_MERGE] = PRIOR
        old["environment"].update({
            m.B00106_REFRESH_CONSENT_PR:"509",
            m.B00106_REFRESH_CONSENT_HEAD:"f"*40,
            m.B00106_REFRESH_DEADLINE:prior_statement["deadline"],
            m.B00106_REFRESH_DEPLOYED_SHA:NEW,
            m.B00106_REFRESH_CONSENT_BASE_SHA:PRIOR,
        })
        self.ct["Config"]["Env"] = ["=".join(kv) for kv in old["environment"].items()]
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
        self.app["environment"].update({k:"false" for k in m.HOLD_OFF})
        self.app["environment"].update({k:"false" for k in m.JOB08_OFF})
        # The disable-only transition must remove all five stale consent pins.
        for key in (m.B00106_REFRESH_CONSENT_PR, m.B00106_REFRESH_CONSENT_HEAD,
                    m.B00106_REFRESH_DEADLINE, m.B00106_REFRESH_DEPLOYED_SHA,
                    m.B00106_REFRESH_CONSENT_BASE_SHA):
            self.app["environment"].pop(key, None)
        self.app["environment"][m.HOLD_MARKER] = "true"
        self.app["environment"][m.SOURCE] = HEAD
        self.app["environment"][m.REVIEW+"PR"] = "517"
        self.app["environment"][m.REVIEW+"HEAD"] = HEAD
        self.app["environment"][m.REVIEW+"MERGE"] = PRIOR
        self.app["environment"][m.B00106_SOURCE_MERGE] = TARGET
        self.files["release.json"] = target_manifest_bytes
        self.hold_final = str(m.HOLD_ROOT / ("release-" + TARGET) / "compose-hold.yml")
        def command(*a):
            if a[0] == "inspect":
                return [self.ct]
            if a[0] == "image":
                ident = ("sha256:" + "2"*64) if a[-1] == self.app["image"] else self.rollback_id
                return [{"Id":ident,"Config":{"User":"node","Env":[]}}]
            self.assertEqual(a[0], "compose")
            req = list(a[4:-3:2])
            if req == BASE + EXTRA + [prior_overlay]:
                return self.old
            self.assertEqual(req, BASE + EXTRA + [self.hold_final])
            return self.new
        self.docker.side_effect = command

        first = self.run_plan()
        self.assertEqual(first[1:], EXTRA + [self.hold_final])
        self.assertEqual(first, self.run_plan(built=True))
        self.assertEqual(self.hold_review.call_count, 2)
        self.assertTrue(all(self.app["environment"][k] == "false"
                            for k in m.B00106_DISABLE_ONLY_KEYS))
        active = sorted(k for k, value in self.app["environment"].items()
                        if ("B00106" in k or "B00107" in k) and value == "true"
                        and k not in {m.HOLD_MARKER, "B00106_GITHUB_APP_REVIEW_AUTH_ENABLED"})
        self.assertEqual(active, [])

    def test_hold_disable_only_rejects_any_additional_prior_active_flag(self):
        keys = sorted(m.B00106_DISABLE_ONLY_KEYS)
        before = {k:"true" for k in keys}
        before["B00106_FUTURE_EXECUTE_ENABLED"] = "true"
        target = {k:"false" for k in keys}
        target.update({k:"false" for k in m.JOB08_OFF})
        target[m.B00106_SOURCE_MERGE] = TARGET
        target["B00106_SUCCESSOR_OTP_HTTP_ENABLED"] = "false"
        release = {"priorMergeSha":PRIOR,"mergeSha":TARGET,"priorImageId":"sha256:"+"1"*64}
        spec = {
            "kind":"CST_DEV_B00106_DISABLE_ONLY_V1",
            "priorMergeSha":PRIOR,
            "priorImageId":release["priorImageId"],
            "keys":keys,
            "priorTrueKeys":keys,
            "ownerConsentRef":m.B00106_DISABLE_ONLY_CONSENT_REF,
        }
        with self.assertRaisesRegex(m.Hold, "B00106_DISABLE_ONLY_UNEXPECTED_ACTIVE"):
            m.b00106_disable_only_transition(before,target,spec,release,PRIOR,TARGET)

    def test_hold_review_pins_approved_merge_and_requires_release_descendant(self):
        data = {"prNumber":521, "candidateSha":"1"*40, "reviewedMergeSha":PRIOR}
        with patch.object(m, "output", return_value=b"") as ancestry, \
             patch.object(m.subprocess, "check_output", return_value=b"{}") as github_read:
            m.verify_hold_review(data, TARGET)
        ancestry.assert_called_once_with("git", "merge-base", "--is-ancestor", PRIOR, TARGET)
        args = github_read.call_args.args[0]
        self.assertEqual(args[-1], PRIOR)

        with patch.object(m, "output", side_effect=subprocess.CalledProcessError(1, ["git"])):
            with self.assertRaisesRegex(m.Hold, "HOLD_REVIEW_RELEASE_ANCESTRY"):
                m.verify_hold_review(data, TARGET)

        # Legacy manifests without a separate reviewed merge remain exact-SHA pinned.
        exact = {"prNumber":521, "candidateSha":"1"*40}
        with patch.object(m, "output", return_value=b"") as exact_ancestry, \
             patch.object(m.subprocess, "check_output", return_value=b"{}") as exact_read:
            m.verify_hold_review(exact, TARGET)
        exact_ancestry.assert_called_once_with("git", "merge-base", "--is-ancestor", TARGET, TARGET)
        self.assertEqual(exact_read.call_args.args[0][-1], TARGET)

    def test_hold_requires_auth_and_distinct_review(self):
        self.setup_hold()
        self.hold_review.side_effect=m.Hold("HOLD_REVIEW_UNAVAILABLE_OR_INVALID")
        with self.assertRaisesRegex(m.Hold,"HOLD_REVIEW"): self.run_plan()
        self.hold_review.side_effect=None
        with patch.dict(self.app["environment"],{"B00106_GITHUB_APP_REVIEW_AUTH_ENABLED":"false"}),self.assertRaises(m.Hold):
            self.run_plan()

    def test_hold_denies_shape_drift_and_rollback_loss(self):
        self.setup_hold()
        with patch.dict(self.app,{"privileged":True}),self.assertRaisesRegex(m.Hold,"SERVICE_POLICY"):
            self.run_plan()
        self.rollback_id="sha256:"+"4"*64
        with self.assertRaisesRegex(m.Hold,"ROLLBACK_IMAGE"): self.run_plan()

    def test_independent_hold_release_binds_exact_b00106_refresh_consent(self):
        self.setup_hold()
        prior_release = m.HOLD_ROOT / ("release-" + PRIOR) / "release.json"
        prior_overlay = str(prior_release.with_name("compose-hold.yml"))
        old = self.old["services"]["app"]
        old["environment"][m.HOLD_MARKER] = "true"
        old["environment"][m.REVIEW+"PR"] = "484"
        old["image"] = "ai-task-hub:dev-hold-" + PRIOR[:12]
        self.ct["Config"]["Env"] = ["=".join(kv) for kv in old["environment"].items()]
        self.ct["Config"]["Image"] = old["image"]
        self.labels[m.CONFIG+"project.config_files"] = ",".join(LOCAL + EXTRA + [prior_overlay])

        authority = {n:m.digest(self.files[n]) for n in m.HOLD_AUTHORITY_FILES}
        prior_manifest = {
            "kind":"CST_DEV_INDEPENDENT_HOLD_RELEASE", "version":1, "environment":"CST-DEV",
            "mergeSha":PRIOR, "candidateSha":HEAD, "prNumber":438, "priorMergeSha":NEW,
            "priorImage":"ai-task-hub:dev-hold-" + PRIOR[:12],
            "priorImageId":"sha256:" + "1"*64, "legacyAuthoritySha256":authority,
            "grantsClaim":False, "grantsExecution":False, "grantsAck":False,
            "ownerDecisionRef":"owner-dev-hold-prior",
        }
        target_release = m.HOLD_ROOT / ("release-" + TARGET) / "release.json"
        target_manifest = json.dumps(self.manifest).encode()
        prior_manifest_bytes = json.dumps(prior_manifest).encode()
        def read_bytes(path):
            if path == prior_release:
                return prior_manifest_bytes
            if path == target_release:
                return target_manifest
            return self.files[path.name]
        m.Path.read_bytes.side_effect = read_bytes

        self.new = copy.deepcopy(self.old)
        self.app = self.new["services"]["app"]
        self.app["image"] = "ai-task-hub:dev-hold-" + TARGET[:12]
        self.app["environment"].update({k:"false" for k in m.HOLD_OFF})
        self.app["environment"].update({k:"false" for k in m.JOB08_OFF})
        self.app["environment"][m.HOLD_MARKER] = "true"
        self.app["environment"][m.SOURCE] = HEAD
        self.app["environment"][m.REVIEW+"PR"] = "484"
        self.app["environment"][m.REVIEW+"HEAD"] = HEAD
        self.app["environment"][m.REVIEW+"MERGE"] = PRIOR
        self.app["environment"][m.B00106_SOURCE_MERGE] = TARGET
        self.manifest["priorImage"] = old["image"]
        self.manifest["priorImageId"] = self.ct["Image"]

        statement = {
            **m.B00106_REFRESH_FIXED,
            "deployedSha":PRIOR,
            "consentBaseSha":NEW,
            "candidateSha":HEAD,
            "mergeSha":PRIOR,
            "manifestSha256":"1"*64,
            "exclusionSha256":"2"*64,
            "reviewEvidenceSha256":"3"*64,
            "parentHistorySha256":"4"*64,
            "archiveHistorySha256":"5"*64,
            "predecessorAcceptanceSha256":"6"*64,
            "deadline":"2026-12-21T16:30:00Z",
        }
        activation={"consentPrNumber":509,"approvalHead":"f"*40,"statement":statement}
        self.app["environment"].update(m.B00106_REFRESH_ON)
        self.app["environment"].update({
            m.B00106_REFRESH_CONSENT_PR:"509",
            m.B00106_REFRESH_CONSENT_HEAD:"f"*40,
            m.B00106_REFRESH_DEADLINE:statement["deadline"],
            m.B00106_REFRESH_DEPLOYED_SHA:PRIOR,
            m.B00106_REFRESH_CONSENT_BASE_SHA:NEW,
        })
        self.manifest["b00106RefreshActivation"] = activation
        target_manifest = json.dumps(self.manifest).encode()
        self.files["release.json"] = target_manifest
        self.hold_final = str(m.HOLD_ROOT / ("release-" + TARGET) / "compose-hold.yml")
        self.hold_review = self.mock(m,"verify_hold_review")
        self.core = self.mock(m,"check_core_off",return_value="core-dev-id")
        self.refresh_review = self.mock(m,"verify_b00106_refresh_review")

        def command(*a):
            if a[0]=="inspect": return [self.ct]
            if a[0]=="image":
                ident=("sha256:"+"2"*64) if a[-1]==self.app["image"] else self.rollback_id
                return [{"Id":ident,"Config":{"User":"node","Env":[]}}]
            self.assertEqual(a[0],"compose")
            req=list(a[4:-3:2])
            if req == BASE + EXTRA + [prior_overlay]:
                return self.old
            self.assertEqual(req,BASE+EXTRA+[self.hold_final])
            return self.new
        self.docker.side_effect = command

        before=self.run_plan()
        self.assertEqual(before[1:],EXTRA+[self.hold_final])
        self.assertEqual(before,self.run_plan(built=True))
        self.assertEqual(self.refresh_review.call_count,2)
        self.assertTrue(all(self.app["environment"][k]=="true" for k in m.B00106_REFRESH_ON))
        self.assertEqual(self.app["environment"]["AI_DISPATCHER_ENABLED"],"false")
        self.assertEqual(self.app["environment"]["AI_DEV_SAFE_WORKERS_ENABLED"],"false")
        self.assertEqual(self.app["environment"]["AI_PRODUCTION_WORKERS_ALLOWED"],"false")
        self.assertEqual(self.app["environment"]["B00106_SUCCESSOR_OTP_HTTP_ENABLED"],"false")

    def test_hold_change_during_build_changes_fingerprint(self):
        self.setup_hold()
        a=self.run_plan()
        m.protected_hold.return_value=(21,22,23,24,25)
        self.assertNotEqual(a,self.run_plan(built=True))

    def test_hold_current_requires_exact_manifest_and_all_flags(self):
        self.setup_hold()
        self.old=self.new
        self.ct["Config"]["Image"]=self.app["image"]
        self.ct["Config"]["Env"]=["=".join(kv) for kv in self.app["environment"].items()]
        self.labels[m.CONFIG+"project.config_files"]=",".join(LOCAL+EXTRA+[self.hold_final])
        self.proc.side_effect=lambda *a:b"test-id" if a[1]=="ps" else TARGET.encode()
        def command(*a):
            if a[0]=="inspect": return [self.ct]
            if a[0]=="image": return [{"Id":self.ct["Image"],"Config":{"User":"node","Env":[]}}]
            self.assertEqual(list(a[4:-3:2]),BASE+EXTRA+[self.hold_final])
            return self.old
        self.docker.side_effect=command
        self.assertEqual(self.run_plan(),["CURRENT"])
        m.has_hold_manifest.return_value=False
        self.files.pop("release.json")
        with self.assertRaises((m.Hold,KeyError)): self.run_plan()


    def setup_vps_lane(self, active=False, disable=False):
        self.setup_hold()
        old=self.old["services"]["app"]
        old.update(image="ai-task-hub:dev-hold-"+PRIOR[:12])
        old["environment"].update({k:"false" for k in m.HOLD_OFF|m.JOB08_OFF})
        old["environment"].update({m.HOLD_MARKER:"true",m.B00106_SOURCE_MERGE:PRIOR,
             "SESSION_SECRET":"synthetic-only-"*3,"SUPABASE_URL_DEV":"https://"+m.VPS_PROJECT+".supabase.co"})
        spec={"kind":"CST_DEV_VPS_STORAGE_READONLY_V1","grantsDeletion":False,
              "credentialSha256":{k:"a"*64 for k in m.VPS_FILES}}
        prior_release=m.HOLD_ROOT/("release-"+PRIOR)/"release.json"
        old_overlay=str(prior_release.with_name("compose-hold.yml"))
        prior_doc={**self.manifest,"mergeSha":PRIOR,"candidateSha":HEAD,
                   "priorMergeSha":NEW,"priorImage":"ai-task-hub:dev-prior","ownerDecisionRef":"owner-vps-prior"}
        if active:
            prior_doc[m.VPS_FIELD]=spec
            old["environment"].update(m.VPS_ENV)
            old["volumes"].extend(copy.deepcopy(m.VPS_MOUNTS))
            self.ct["Mounts"].extend({"Type":"bind","Source":v["source"],"Destination":v["target"],"RW":False} for v in m.VPS_MOUNTS)
        self.ct["Config"]["Env"]=["=".join(kv) for kv in old["environment"].items()]
        self.ct["Config"]["Image"]=old["image"]
        self.labels[m.CONFIG+"project.config_files"]=",".join(LOCAL+EXTRA+[old_overlay])
        self.new=copy.deepcopy(self.old)
        self.app=self.new["services"]["app"]
        self.app["image"]="ai-task-hub:dev-hold-"+TARGET[:12]
        self.app["environment"][m.B00106_SOURCE_MERGE]=TARGET
        self.manifest["priorImage"]=old["image"]
        if disable:
            for k in m.VPS_ENV: self.app["environment"].pop(k,None)
            self.app["volumes"]=[v for v in self.app["volumes"] if not m.vps_related_mount(v)]
        else:
            self.manifest[m.VPS_FIELD]=copy.deepcopy(spec)
            if not active:
                self.app["environment"].update(m.VPS_ENV)
                self.app["volumes"].extend(copy.deepcopy(m.VPS_MOUNTS))
        target_release=m.HOLD_ROOT/("release-"+TARGET)/"release.json"
        def read_bytes(path):
            if path==prior_release: return json.dumps(prior_doc).encode()
            if path==target_release: return json.dumps(self.manifest).encode()
            return self.files[path.name]
        m.Path.read_bytes.side_effect=read_bytes
        self.storage_custody=self.mock(m,"vps_custody",return_value=("directories","credentials"))
        def command(*a):
            if a[0]=="inspect": return [self.ct]
            if a[0]=="image":
                ident=("sha256:"+"2"*64) if a[-1]==self.app["image"] else self.rollback_id
                return [{"Id":ident,"Config":{"User":"node","Env":[]}}]
            req=list(a[4:-3:2])
            if req==BASE+EXTRA+[old_overlay]: return self.old
            self.assertEqual(req,BASE+EXTRA+[self.hold_final])
            return self.new
        self.docker.side_effect=command

    def test_vps_only_reviewed_readonly_mount_and_file_env(self):
        self.setup_vps_lane()
        a=self.run_plan()
        self.assertEqual(a,self.run_plan(built=True))
        self.assertEqual(a[1:],EXTRA+[self.hold_final])
        self.assertEqual(self.hold_review.call_count,2)
        self.assertEqual(self.storage_custody.call_count,4)
        self.assertTrue(all(self.app["environment"][k]=="false" for k in m.HOLD_OFF|m.JOB08_OFF))
        self.assertTrue(all(self.manifest[k] is False for k in ("grantsClaim","grantsExecution","grantsAck")))

    def test_vps_reject_raw_secret_extra_flag_arbitrary_path_and_privilege(self):
        self.setup_vps_lane()
        for k,v in [("VPS_STORAGE_IDENTITY_READER_URL_DEV","never"),
                    ("VPS_STORAGE_TRUSTED_GOOGLE_AUTH_USER_IDS","synthetic"),
                    ("VPS_STORAGE_INVENTORY_PATH","/etc/passwd"),
                    ("VPS_STORAGE_CREDENTIAL_MODE","legacy"),
                    ("VPS_STORAGE_DELETE_ENABLED","true"),
                    ("SUPABASE_URL_DEV","https://wrong.invalid"),
                    ("SESSION_SECRET","fallback-secret-change-in-production"),
                    ("AI_DISPATCHER_ENABLED","true"),("QA_VARIABLE","changed")]:
            with self.subTest(k=k),patch.dict(self.app["environment"],{k:v}),self.assertRaises(m.Hold):
                self.run_plan()
        self.hold_review.assert_not_called()

    def test_vps_reject_mount_drift_and_unapproved_manifest(self):
        self.setup_vps_lane()
        original=copy.deepcopy(self.app["volumes"])
        for patching in ({"source":"/etc"},{"target":"/run/credentials"},{"read_only":False},
                         {"bind":{"create_host_path":True}}):
            self.app["volumes"]=copy.deepcopy(original)
            self.app["volumes"][-1].update(patching)
            with self.subTest(patching=patching),self.assertRaises(m.Hold): self.run_plan()
        self.app["volumes"]=original
        self.manifest[m.VPS_FIELD]["grantsDeletion"]=True
        with self.assertRaisesRegex(m.Hold,"VPS_MANIFEST"): self.run_plan()
        self.manifest.pop(m.VPS_FIELD)
        with self.assertRaises(m.Hold): self.run_plan()

    def test_vps_requires_prior_hold_and_independent_review(self):
        self.setup_vps_lane()
        self.hold_review.side_effect=m.Hold("HOLD_REVIEW_UNAVAILABLE_OR_INVALID")
        with self.assertRaisesRegex(m.Hold,"HOLD_REVIEW"): self.run_plan()
        self.ct["Config"]["Env"]=[v for v in self.ct["Config"]["Env"] if not v.startswith(m.HOLD_MARKER+"=")]
        self.old["services"]["app"]["environment"].pop(m.HOLD_MARKER)
        with self.assertRaises(m.Hold): self.run_plan()

    def test_vps_credential_change_or_manifest_conflict_fails(self):
        self.setup_vps_lane()
        self.storage_custody.side_effect=[("one",),("two",)]
        with self.assertRaisesRegex(m.Hold,"HOLD_EVIDENCE_CHANGED"): self.run_plan()
        self.storage_custody.side_effect=None
        self.manifest["job08Activation"]={}
        with self.assertRaisesRegex(m.Hold,"HOLD_MANIFEST_BINDING"): self.run_plan()

    def test_vps_owner_approval_adds_only_trust_ro_and_receipt_rw_mounts(self):
        self.setup_vps_lane(active=True)
        owner_spec={"kind":"CST_DEV_VPS_STORAGE_OWNER_APPROVAL_V1",
            "keyId":m.VPS_OWNER_KEY_ID,"fingerprintSha256":m.VPS_OWNER_FINGERPRINT,
            "trustConfigSha256":"c"*64,"grantsDeletion":False}
        self.manifest[m.VPS_OWNER_FIELD]=copy.deepcopy(owner_spec)
        self.app["environment"].update(m.VPS_OWNER_ENV)
        self.app["volumes"].extend(copy.deepcopy(m.VPS_OWNER_MOUNTS))
        self.mock(m,"vps_owner_custody",return_value=(("trust-dir",),("receipt-dir",),("trust-file",)))
        result=self.run_plan()
        self.assertEqual(result[1:],EXTRA+[self.hold_final])
        self.assertEqual(self.app["environment"]["VPS_STORAGE_OWNER_APPROVAL_ENABLED"],"true")
        self.assertEqual(self.app["environment"]["VPS_STORAGE_OWNER_KEY_ID"],m.VPS_OWNER_KEY_ID)
        self.assertEqual(self.app["volumes"][-2:],m.VPS_OWNER_MOUNTS)
        self.assertTrue(self.app["volumes"][-2]["read_only"])
        self.assertFalse(self.app["volumes"][-1].get("read_only",False))
        self.assertTrue(all(self.manifest[k] is False for k in ("grantsClaim","grantsExecution","grantsAck")))
        self.assertFalse(self.manifest[m.VPS_OWNER_FIELD]["grantsDeletion"])

    def test_vps_owner_scope_accepts_compose_normalized_mounts_exactly(self):
        settings={**m.VPS_OWNER_ENV,"NODE_ENV":"development","APP_ENV":"development",m.HOLD_MARKER:"true"}
        # This is the exact shape emitted by `docker compose config --format json`.
        app={"volumes":[
            {"type":"bind","source":m.VPS_OWNER_TRUST_DIR,"target":m.VPS_OWNER_TRUST_DEST,"read_only":True,"bind":{}},
            {"type":"bind","source":m.VPS_OWNER_RECEIPTS,"target":m.VPS_OWNER_RECEIPT_DEST,"bind":{}},
        ]}
        m.vps_owner_scope(settings,app,{"grantsDeletion":False})
        app["volumes"][1]["read_only"]=True
        with self.assertRaisesRegex(m.Hold,"VPS_OWNER_EXACT_ENV_OR_MOUNT"):
            m.vps_owner_scope(settings,app,{"grantsDeletion":False})
        app["volumes"][1].pop("read_only")
        app["volumes"][0]["read_only"]=False
        with self.assertRaisesRegex(m.Hold,"VPS_OWNER_EXACT_ENV_OR_MOUNT"):
            m.vps_owner_scope(settings,app,{"grantsDeletion":False})
        app["volumes"][0]["read_only"]=True
        app["volumes"].append({"type":"bind","source":"/unexpected","target":m.VPS_OWNER_TRUST_DEST,"read_only":True})
        with self.assertRaisesRegex(m.Hold,"VPS_OWNER_EXACT_ENV_OR_MOUNT"):
            m.vps_owner_scope(settings,app,{"grantsDeletion":False})

    def test_vps_owner_custody_pins_public_key_and_api_owned_receipt_directory(self):
        pem="-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAVHY1fq6RwdYE00KHCCzykAMjvHfmpM3/5ItbdKUy3mE=\n-----END PUBLIC KEY-----\n"
        raw=json.dumps({"version":1,"environment":"CST-DEV","keys":[{
            "keyId":m.VPS_OWNER_KEY_ID,"algorithm":"Ed25519","publicKeyPem":pem,
            "fingerprintSha256":m.VPS_OWNER_FINGERPRINT}]}).encode()
        spec={"kind":"CST_DEV_VPS_STORAGE_OWNER_APPROVAL_V1","keyId":m.VPS_OWNER_KEY_ID,
            "fingerprintSha256":m.VPS_OWNER_FINGERPRINT,"trustConfigSha256":m.digest(raw),"grantsDeletion":False}
        stamps={str(m.Path(m.VPS_OWNER_TRUST_DIR)):("trust-dir",),str(m.Path(m.VPS_OWNER_RECEIPTS)):("receipt-dir",)}
        def fixture_iterdir(path):
            if str(path)==m.VPS_OWNER_TRUST_DIR:
                return iter([m.Path(m.VPS_OWNER_TRUST_SOURCE)])
            if str(path)==m.VPS_OWNER_RECEIPTS:
                return iter([])
            raise AssertionError("unexpected directory enumeration: "+str(path))
        with patch.object(m,"vps_owner_directory",side_effect=lambda p,expected:stamps[str(p)]), \
             patch.object(m,"vps_read_owner_trust",return_value=(raw,("trust-file",))), \
             patch.object(m.Path,"iterdir",autospec=True,side_effect=fixture_iterdir):
            result=m.vps_owner_custody(spec)
            self.assertEqual(result,(("trust-dir",),("receipt-dir",),("trust-file",)))
        spec["trustConfigSha256"]="0"*64
        with patch.object(m,"vps_owner_directory",side_effect=lambda p,expected:stamps[str(p)]), \
             patch.object(m,"vps_read_owner_trust",return_value=(raw,("trust-file",))), \
             patch.object(m.Path,"iterdir",autospec=True,side_effect=fixture_iterdir):
            with self.assertRaisesRegex(m.Hold,"VPS_OWNER_TRUST_DIGEST"): m.vps_owner_custody(spec)

    def test_vps_owner_release_pins_build_context_to_exact_checkout(self):
        old={"build":{"context":"/root/apps/ai-task/development","dockerfile":"Dockerfile","args":{"AI_TASK_DEV_BUILD_SHA":"old"}}}
        expected_root=str(m.Path(m.__file__).resolve().parents[2])
        new={"build":{"context":expected_root,"dockerfile":"Dockerfile","args":{"AI_TASK_DEV_BUILD_SHA":"old"}}}
        self.assertTrue(m.vps_owner_build_context_transition(old,new,{"grantsDeletion":False}))
        wrong={"build":{"context":"/tmp/unreviewed-source","dockerfile":"Dockerfile","args":{"AI_TASK_DEV_BUILD_SHA":"old"}}}
        with self.assertRaisesRegex(m.Hold,"VPS_OWNER_BUILD_CONTEXT"):
            m.vps_owner_build_context_transition(old,wrong,{"grantsDeletion":False})
        changed={"build":{"context":expected_root,"dockerfile":"Other.Dockerfile","args":{"AI_TASK_DEV_BUILD_SHA":"old"}}}
        with self.assertRaisesRegex(m.Hold,"VPS_OWNER_BUILD_CONTEXT"):
            m.vps_owner_build_context_transition(old,changed,{"grantsDeletion":False})
        with self.assertRaisesRegex(m.Hold,"VPS_OWNER_BUILD_CONTEXT"):
            m.vps_owner_build_context_transition(old,new,None)

    def test_vps_owner_scope_rejects_unpinned_flag_mount_or_trust(self):
        self.setup_vps_lane(active=True)
        owner_spec={"kind":"CST_DEV_VPS_STORAGE_OWNER_APPROVAL_V1",
            "keyId":m.VPS_OWNER_KEY_ID,"fingerprintSha256":m.VPS_OWNER_FINGERPRINT,
            "trustConfigSha256":"c"*64,"grantsDeletion":False}
        self.manifest[m.VPS_OWNER_FIELD]=copy.deepcopy(owner_spec)
        self.app["environment"].update(m.VPS_OWNER_ENV)
        self.app["volumes"].extend(copy.deepcopy(m.VPS_OWNER_MOUNTS))
        self.mock(m,"vps_owner_custody",return_value=(("trust-dir",),("receipt-dir",),("trust-file",)))
        self.app["environment"]["VPS_STORAGE_OWNER_APPROVAL_ENABLED"]="false"
        with self.assertRaisesRegex(m.Hold,"VPS_OWNER_EXACT_ENV_OR_MOUNT"): self.run_plan()
        self.app["environment"].update(m.VPS_OWNER_ENV)
        self.app["volumes"][-1]["read_only"]=True
        with self.assertRaisesRegex(m.Hold,"MOUNTS"): self.run_plan()
        self.app["volumes"][-1]["read_only"]=False
        self.manifest[m.VPS_OWNER_FIELD]["grantsDeletion"]=True
        with self.assertRaisesRegex(m.Hold,"VPS_OWNER_MANIFEST"): self.run_plan()

    def test_vps_forward_release_keeps_exact_prior_scope(self):
        self.setup_vps_lane(active=True)
        self.run_plan()
        self.manifest[m.VPS_FIELD]["credentialSha256"]["reader.dsn"]="b"*64
        with self.assertRaisesRegex(m.Hold,"VPS_CREDENTIAL_CHANGE"): self.run_plan()

    def test_vps_forward_disable_removes_only_those_mounts_and_flags(self):
        self.setup_vps_lane(active=True,disable=True)
        self.run_plan()
        self.storage_custody.assert_not_called()
        self.assertFalse(any(k.startswith("VPS_STORAGE_") for k in self.app["environment"]))

    def test_vps_custody_binds_digest_reader_role_and_protected_fresh_inventory(self):
        now=m.datetime.now(m.timezone.utc).isoformat()
        files={"reader.dsn": b"postgresql://ai_task_vps_identity_reader_dev." + m.VPS_PROJECT.encode()
               + b":synthetic-password-only-123456789@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
               "reader-ca.pem":b"-----BEGIN CERTIFICATE-----\nsynthetic\n-----END CERTIFICATE-----",
               "google-uids":b"aabbbbbb-2222-4333-8444-555555555555",
               "inventory.json":json.dumps({"readOnly":True,"generatedAt":now,
                       "categories":[{"items":[{"protected":True}]}]}).encode()}
        spec={"kind":"CST_DEV_VPS_STORAGE_READONLY_V1","grantsDeletion":False,
              "credentialSha256":{k:m.digest(files[k]) for k in m.VPS_FILES}}
        with patch.object(m,"vps_directory",return_value=("directory",)),patch.object(m.Path,"iterdir",return_value=[Path(k) for k in m.VPS_FILES]),patch.object(m,"vps_read_file",side_effect=lambda p,limit:(files[p.name],("stamp",))):
            m.vps_custody(spec)
            files["inventory.json"]=json.dumps({"readOnly":True,"generatedAt":now,"categories":[{"items":[{"protected":False}]}]}).encode()
            with self.assertRaisesRegex(m.Hold,"VPS_INVENTORY_PROTECTION"): m.vps_custody(spec)
            files["reader.dsn"]=files["reader.dsn"].replace(b"ai_task_vps_identity_reader_dev.",b"postgres.")
            with self.assertRaisesRegex(m.Hold,"VPS_CREDENTIAL_DIGEST"): m.vps_custody(spec)
            spec["credentialSha256"]["reader.dsn"]=m.digest(files["reader.dsn"])
            with self.assertRaisesRegex(m.Hold,"VPS_SCOPED_READER"): m.vps_custody(spec)

    def test_hold_global_worker_gate_and_core_identity(self):
        self.setup_hold()
        self.core.side_effect=m.Hold("HOLD_GLOBAL_WORKERS_NOT_OFF")
        with self.assertRaisesRegex(m.Hold,"HOLD_GLOBAL_WORKERS_NOT_OFF"): self.run_plan()
        self.hold_review.assert_not_called()
        self.core.side_effect=["core-a","core-b"]
        with self.assertRaisesRegex(m.Hold,"HOLD_EVIDENCE_CHANGED"): self.run_plan()

    def test_hold_next_release_replaces_only_hold_overlay(self):
        self.setup_hold()
        prior_hold=self.hold_final
        prev=json.loads(self.files["release.json"])
        old=self.new
        self.old=old
        self.ct["Config"]["Image"]=self.app["image"]
        self.ct["Config"]["Env"]=["=".join(kv) for kv in self.app["environment"].items()]
        self.labels[m.CONFIG+"project.config_files"]=",".join(LOCAL+EXTRA+[prior_hold])
        self.ct["Image"]=self.rollback_id="sha256:"+"2"*64
        self.proc.side_effect=lambda *a:b"test-id" if a[1]=="ps" else TARGET.encode()
        following="e"*40
        self.new=copy.deepcopy(old)
        self.app=self.new["services"]["app"]
        self.app["image"]="ai-task-hub:dev-hold-"+following[:12]
        self.app["environment"][m.B00106_SOURCE_MERGE]=following
        new_manifest={**prev,"mergeSha":following,"candidateSha":"f"*40,"prNumber":556,
                      "priorMergeSha":TARGET,"priorImage":old["services"]["app"]["image"],
                      "priorImageId":self.ct["Image"]}
        self.hold_final=str(m.HOLD_ROOT/("release-"+following)/"compose-hold.yml")
        m.Path.read_bytes.side_effect=lambda p: (json.dumps(prev if p.parent.name=="release-"+TARGET else new_manifest).encode()
                                                if p.name=="release.json" else self.files[p.name])
        def command(*a):
            if a[0]=="inspect": return [self.ct]
            if a[0]=="image":
                return [{"Id":"sha256:"+"3"*64 if a[-1]==self.app["image"] else self.rollback_id,
                         "Config":{"User":"node","Env":[]}}]
            req=list(a[4:-3:2])
            if req==BASE+EXTRA+[prior_hold]:return self.old
            self.assertEqual(req,BASE+EXTRA+[self.hold_final])
            return self.new
        self.docker.side_effect=command
        a=self.run_plan(following)
        self.assertEqual(a[1:],EXTRA+[self.hold_final])
        self.assertNotIn(prior_hold,a)
        self.assertEqual(a,self.run_plan(following,built=True))



    def test_job08_forward_activation_integrates_official_hold_planner(self):
        self.setup_hold()
        prior_hold=self.hold_final
        prev=json.loads(self.files["release.json"])
        self.old=self.new
        self.ct["Config"]["Image"]=self.app["image"]
        self.ct["Config"]["Env"]=["=".join(kv) for kv in self.app["environment"].items()]
        self.labels[m.CONFIG+"project.config_files"]=",".join(LOCAL+EXTRA+[prior_hold])
        self.ct["Image"]=self.rollback_id="sha256:"+"2"*64
        self.proc.side_effect=lambda *a:b"test-id" if a[1]=="ps" else TARGET.encode()
        following="e"*40
        self.new=copy.deepcopy(self.old)
        self.app=self.new["services"]["app"]
        self.app["image"]="ai-task-hub:dev-hold-"+following[:12]
        self.app["environment"][m.B00106_SOURCE_MERGE]=following
        spec={"jobId":"12345678-1234-4234-9234-123456789abc","coreReleaseSha":"9"*40,
              "deadline":"2026-12-21T09:00:00Z"}
        new_manifest={**prev,"mergeSha":following,"candidateSha":"f"*40,"prNumber":556,
                      "priorMergeSha":TARGET,"priorImage":self.old["services"]["app"]["image"],
                      "priorImageId":self.ct["Image"],"job08Activation":spec}
        self.app["environment"].update({k:"synthetic" for k in m.JOB08_KEYS})
        self.app["environment"].update({k:"false" for k in m.JOB08_OFF})
        self.app["environment"].update(JOB08_DEV_ENABLED="true",JOB08_DEV_JOB_ID=spec["jobId"],
            JOB08_DEV_RELEASE_SHA=following,JOB08_DEV_CORE_RELEASE_SHA=spec["coreReleaseSha"],
            JOB08_DEV_ACTIVATION_DEADLINE=spec["deadline"])
        self.hold_final=str(m.HOLD_ROOT/("release-"+following)/"compose-hold.yml")
        m.Path.read_bytes.side_effect=lambda p: (json.dumps(prev if p.parent.name=="release-"+TARGET else new_manifest).encode()
                                                if p.name=="release.json" else self.files[p.name])
        def command(*a):
            if a[0]=="inspect": return [self.ct]
            if a[0]=="image":
                return [{"Id":"sha256:"+"3"*64 if a[-1]==self.app["image"] else self.rollback_id,
                         "Config":{"User":"node","Env":[]}}]
            req=list(a[4:-3:2])
            if req==BASE+EXTRA+[prior_hold]:return self.old
            self.assertEqual(req,BASE+EXTRA+[self.hold_final])
            return self.new
        self.docker.side_effect=command
        with patch.object(m,"validate_job08_credentials") as credentials, patch.object(m,"check_core_job08") as core:
            before=self.run_plan(following)
            self.assertEqual(before[1:],EXTRA+[self.hold_final])
            self.assertEqual(before,self.run_plan(following,built=True))
            self.assertEqual(credentials.call_count,2)
            self.assertEqual(core.call_count,2)
            del new_manifest["job08Activation"]
            with self.assertRaisesRegex(m.Hold,"JOB08_UNAPPROVED_ENV"):
                self.run_plan(following)


class Job08Activation(unittest.TestCase):
    def setUp(self):
        self.spec = {"jobId":"12345678-1234-4234-9234-123456789abc",
                     "coreReleaseSha":"e"*40,"deadline":"2026-12-21T09:00:00Z"}
        self.before = {"QA_VARIABLE":"unchanged"}
        self.target = {**self.before, **{k:"synthetic" for k in m.JOB08_KEYS},
                       **{k:"false" for k in m.JOB08_OFF}}
        self.target.update(JOB08_DEV_ENABLED="true",JOB08_DEV_JOB_ID=self.spec["jobId"],
                           JOB08_DEV_RELEASE_SHA=TARGET,JOB08_DEV_CORE_RELEASE_SHA=self.spec["coreReleaseSha"],
                           JOB08_DEV_ACTIVATION_DEADLINE=self.spec["deadline"])

    def test_only_exact_activation_delta_is_allowed(self):
        with patch.object(m,"validate_job08_credentials") as creds, patch.object(m,"check_core_job08") as core:
            delta=m.job08_transition(self.before,self.target,None,self.spec,PRIOR,TARGET,"core")
            self.assertEqual(delta,m.JOB08_KEYS|m.JOB08_OFF)
            creds.assert_called_once_with(self.target,TARGET)
            core.assert_called_once_with("core",self.spec)

    def test_unknown_job_key_and_unapproved_overlay_denied(self):
        for proposed,spec in (({**self.target,"JOB08_UNRELATED":"true"},self.spec),(self.target,None)):
            with self.assertRaises(m.Hold):
                m.job08_transition(self.before,proposed,None,spec,PRIOR,TARGET,"core")

    def test_identity_and_global_flags_bound(self):
        for patch_values in ({"JOB08_DEV_JOB_ID":"bad"},{"JOB08_DEV_RELEASE_SHA":PRIOR},
                             {"JOB08_DEV_CORE_RELEASE_SHA":NEW},{"JOB08_DEV_ACTIVATION_DEADLINE":"bad"},
                             {"AI_DISPATCHER_ENABLED":"true"},{"AI_DEV_SAFE_WORKERS_ENABLED":"true"},
                             {"AI_PRODUCTION_WORKERS_ALLOWED":"true"}):
            with self.subTest(patch=patch_values), self.assertRaises(m.Hold):
                m.job08_transition(self.before,{**self.target,**patch_values},None,self.spec,PRIOR,TARGET,"core")

    def test_manifest_no_arbitrary_authority(self):
        for patch_values in ({"grantsExecution":True},{"jobId":"old"},{"coreReleaseSha":"bad"},{"deadline":"tomorrow"}):
            with self.assertRaises(m.Hold):
                m.validate_job08_manifest({**self.spec,**patch_values})

    def test_no_replacement_and_complete_removal_only(self):
        after={**self.target,"JOB08_DEV_RELEASE_SHA":NEW}
        with self.assertRaisesRegex(m.Hold,"JOB08_NO_REACTIVATION"):
            m.job08_transition(self.target,after,self.spec,self.spec,TARGET,NEW,"core")
        delta=m.job08_transition(self.target,self.before,self.spec,None,TARGET,NEW,"core")
        self.assertEqual(delta,m.JOB08_KEYS|m.JOB08_OFF)
        with self.assertRaises(m.Hold):
            m.job08_transition(self.target,{**self.before,"JOB08_DEV_ENABLED":"false"},self.spec,None,TARGET,NEW,"core")

    def test_reject_credentials_or_wrong_core(self):
        with patch.object(m,"validate_job08_credentials",side_effect=m.Hold("INVALID")):
            with self.assertRaises(m.Hold):
                m.job08_transition(self.before,self.target,None,self.spec,PRIOR,TARGET,"core")
        with patch.object(m,"validate_job08_credentials"), patch.object(m,"check_core_job08",side_effect=m.Hold("INVALID")):
            with self.assertRaises(m.Hold):
                m.job08_transition(self.before,self.target,None,self.spec,PRIOR,TARGET,"core")


class AuthCustody(unittest.TestCase):
    def test_host_and_runtime_key_must_match_and_not_alias(self):
        for values in [(((1,2),"a"),((1,2),"a")),(((1,2),"a"),((3,4),"b"))]:
            with patch.object(m,"key_identity",side_effect=values),self.assertRaisesRegex(m.Hold,"AUTH_KEY_MISMATCH"):
                m.auth_custody()
        with patch.object(m,"key_identity",side_effect=[((1,2),"a"),((3,4),"a")]) as read:
            m.auth_custody()
            self.assertEqual(read.call_args_list[0].args,(m.AUTH_SOURCE,1000))
            self.assertEqual(read.call_args_list[1].args,(m.AUTH_ROOT_DIR+"/"+Path(m.AUTH_TARGET).name,0))

    def test_review_subprocess_uses_fixed_credential_path_never_inherited(self):
        settings=environment(NEW,TARGET,555)
        with patch.dict(os.environ,{"B00106_GITHUB_APP_ID":"wrong","CREDENTIALS_DIRECTORY":"/tmp/bad"}),patch.object(m.subprocess,"check_output") as call:
            m.verify_review(settings,TARGET)
            clean=call.call_args.kwargs["env"]
            self.assertNotIn("B00106_GITHUB_APP_ID",clean)
            self.assertNotIn("CREDENTIALS_DIRECTORY",clean)
            settings.update(m.AUTH_ENV)
            m.verify_review(settings,TARGET)
            clean=call.call_args.kwargs["env"]
            self.assertEqual(clean["CREDENTIALS_DIRECTORY"],m.AUTH_ROOT_DIR)
            for k,v in m.AUTH_ENV.items(): self.assertEqual(clean[k],v)
            self.assertEqual(clean["APP_ENV"],"development")
            self.assertEqual(clean["NODE_ENV"],"development")


    def test_core_off_reads_only_fixed_effective_profile(self):
        c={"Name":"/core-ai-dev","Id":"dev-id","State":{"Running":True}}
        with patch.object(m,"docker",return_value=[c]) as d,patch.object(m,"output",return_value=b'["development","false","false","false","false"]') as o:
            self.assertEqual(m.check_core_off(),"dev-id")
            d.assert_called_once_with("inspect","--type","container","core-ai-dev")
            self.assertEqual(o.call_args.args[:5],("docker","exec","dev-id","node","-e"))
            o.return_value=b'["development","true","false","false","false"]'
            with self.assertRaisesRegex(m.Hold,"HOLD_GLOBAL_WORKERS_NOT_OFF"):m.check_core_off()
            c["Name"]="/ai-core-prod-api"
            with self.assertRaisesRegex(m.Hold,"HOLD_CORE_DEV_REQUIRED"):m.check_core_off()



class B00106RefreshActivation(unittest.TestCase):
    def setUp(self):
        self.statement = {
            **m.B00106_REFRESH_FIXED,
            "deployedSha": PRIOR,
            "consentBaseSha": NEW,
            "candidateSha": HEAD,
            "mergeSha": PRIOR,
            "manifestSha256": "1"*64,
            "exclusionSha256": "2"*64,
            "reviewEvidenceSha256": "3"*64,
            "parentHistorySha256": "4"*64,
            "archiveHistorySha256": "5"*64,
            "predecessorAcceptanceSha256": "6"*64,
            "deadline": "2026-12-21T16:30:00Z",
        }
        self.spec = {"consentPrNumber":509,"approvalHead":"f"*40,"statement":self.statement}
        self.before = {k:"false" for k in m.HOLD_OFF}
        self.before.update({"NODE_ENV":"development","APP_ENV":"development",
            "PUBLIC_APP_BASE_URL":"https://dev-ai-task.cstlogistic.co.id",
            "RUN_STARTUP_MIGRATIONS":"false",m.HOLD_MARKER:"true",
            "AI_DISPATCHER_ENABLED":"false","AI_DEV_SAFE_WORKERS_ENABLED":"false",
            "AI_PRODUCTION_WORKERS_ALLOWED":"false",m.SOURCE:HEAD,m.REVIEW+"MERGE":PRIOR,
            m.REVIEW+"PR":"484",m.REVIEW+"HEAD":HEAD})
        self.target = {**self.before,**m.B00106_REFRESH_ON,
            m.B00106_SOURCE_MERGE:TARGET,
            m.B00106_REFRESH_CONSENT_PR:"509",
            m.B00106_REFRESH_CONSENT_HEAD:"f"*40,
            m.B00106_REFRESH_DEADLINE:self.statement["deadline"],
            m.B00106_REFRESH_DEPLOYED_SHA:PRIOR,
            m.B00106_REFRESH_CONSENT_BASE_SHA:NEW}

    def test_new_v2_click_flag_requires_exact_manifest_domain(self):
        spec={**self.spec,"statement":{**self.statement,"kind":m.B00106_CLICK_KIND}}
        target={**self.target,m.B00106_CLICK_FLAG:"true"}
        delta=m.b00106_refresh_transition(self.before,target,None,spec,PRIOR,TARGET)
        self.assertIn(m.B00106_CLICK_FLAG,delta)
        m.validate_hold_env(self.before,target,frozenset(),delta,TARGET,PRIOR)
        with self.assertRaises(m.Hold):
            m.b00106_refresh_transition(self.before,self.target,None,spec,PRIOR,TARGET)
        with self.assertRaises(m.Hold):
            m.b00106_refresh_transition(self.before,target,None,self.spec,PRIOR,TARGET)
        with self.assertRaises(m.Hold):
            m.validate_hold_env(self.before,target,frozenset(),m.B00106_REFRESH_KEYS,TARGET,PRIOR)

    def test_new_v2_planner_uses_click_reader_domain(self):
        spec={**self.spec,"statement":{**self.statement,"kind":m.B00106_CLICK_KIND}}
        with patch.object(m.subprocess,"run") as run:
            m.verify_b00106_refresh_review({"priorMergeSha":PRIOR,"b00106RefreshActivation":spec},TARGET)
        call=run.call_args
        self.assertEqual(call.kwargs["env"][m.B00106_CLICK_FLAG],"true")
        self.assertIn("readRuntimeRefreshReview",call.args[0][3])
        self.assertEqual(json.loads(call.kwargs["input"]),spec)

    def test_new_v2_disable_only_turns_off_all_nine_exact_flags(self):
        keys=sorted(m.B00106_DISABLE_ONLY_KEYS | {m.B00106_CLICK_FLAG})
        release={"priorMergeSha":PRIOR,"mergeSha":TARGET,"priorImageId":"sha256:"+"a"*64,
                 "ownerDecisionRef":"reviewed-v2-disable-only"}
        spec={"kind":"CST_DEV_B00106_DISABLE_ONLY_V2","priorMergeSha":PRIOR,
              "priorImageId":release["priorImageId"],"keys":keys,"priorTrueKeys":keys,
              "ownerConsentRef":release["ownerDecisionRef"]}
        before={**self.before,**m.B00106_REFRESH_ON,m.B00106_CLICK_FLAG:"true"}
        after={**self.before,m.B00106_CLICK_FLAG:"false",m.B00106_SOURCE_MERGE:TARGET}
        self.assertEqual(m.b00106_disable_only_transition(before,after,spec,release,PRIOR,TARGET),set(keys))
        with self.assertRaises(m.Hold):
            m.b00106_disable_only_transition(before,{**after,m.B00106_CLICK_FLAG:"true"},spec,release,PRIOR,TARGET)
        with self.assertRaises(m.Hold):
            m.b00106_disable_only_transition(before,after,{**spec,"keys":keys[:-1]},release,PRIOR,TARGET)

    def test_exact_one_time_refresh_activation_is_scoped(self):
        delta=m.b00106_refresh_transition(self.before,self.target,None,self.spec,PRIOR,TARGET)
        self.assertEqual(delta,m.B00106_REFRESH_KEYS)
        self.assertTrue(all(self.target[k]=="false" for k in m.JOB08_OFF))
        self.assertFalse(self.target["B00106_SUCCESSOR_OTP_HTTP_ENABLED"]=="true")
        m.validate_hold_env(self.before,self.target,frozenset(),delta,TARGET,PRIOR)

    def test_same_sha_reconciliation_preserves_exact_existing_refresh_activation(self):
        delta=m.b00106_refresh_transition(self.target,self.target,self.spec,self.spec,TARGET,TARGET,PRIOR)
        self.assertEqual(delta,m.B00106_REFRESH_KEYS)

    def test_rejects_wrong_deployed_candidate_or_operational_checkpoint_sha(self):
        for field,value in (("deployedSha",TARGET),("candidateSha",NEW),("mergeSha",HEAD)):
            with self.subTest(field=field):
                statement={**self.statement,field:value}
                spec={**self.spec,"statement":statement}
                with self.assertRaises(m.Hold):
                    m.b00106_refresh_transition(self.before,self.target,None,spec,PRIOR,TARGET)

    def test_rejects_wrong_scope_or_worker_or_otp_activation(self):
        for patch_values in (
            {"maxReservations":2},
            {"globalWorkers":True},
            {"productionChanges":True},
            {"authorizationScope":"UNBOUNDED"},
        ):
            with self.subTest(patch=patch_values):
                spec={**self.spec,"statement":{**self.statement,**patch_values}}
                with self.assertRaises(m.Hold):
                    m.b00106_refresh_transition(self.before,self.target,None,spec,PRIOR,TARGET)
        for patch_values in ({"AI_DISPATCHER_ENABLED":"true"},
                             {"AI_DEV_SAFE_WORKERS_ENABLED":"true"},
                             {"AI_PRODUCTION_WORKERS_ALLOWED":"true"},
                             {"B00106_SUCCESSOR_OTP_HTTP_ENABLED":"true"},
                             {"AI_TASK_DEV_B00106_EXECUTE":"false"}):
            with self.subTest(patch=patch_values), self.assertRaises(m.Hold):
                m.b00106_refresh_transition(self.before,{**self.target,**patch_values},None,self.spec,PRIOR,TARGET)

    def test_no_consent_means_no_refresh_flags(self):
        with self.assertRaises(m.Hold):
            m.b00106_refresh_transition(self.before,{**self.target,"B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED":"false"},None,None,PRIOR,TARGET)

    def test_host_review_uses_exact_consent_statement_and_read_only_app_credential(self):
        with patch.object(m.subprocess,"run") as run:
            m.verify_b00106_refresh_review({"priorMergeSha":PRIOR,"b00106RefreshActivation":self.spec},TARGET)
        call=run.call_args
        self.assertEqual(call.kwargs["env"]["B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED"],"true")
        self.assertEqual(call.kwargs["env"]["CREDENTIALS_DIRECTORY"],m.AUTH_ROOT_DIR)
        self.assertEqual(json.loads(call.kwargs["input"]),self.spec)



class VpsOwnerVerifierPlanner(unittest.TestCase):
    def setUp(self):
        self.owner_spec = {
            "kind": "CST_DEV_VPS_STORAGE_OWNER_APPROVAL_V1",
            "keyId": m.VPS_OWNER_KEY_ID,
            "fingerprintSha256": m.VPS_OWNER_FINGERPRINT,
            "trustConfigSha256": "a" * 64,
            "grantsDeletion": False,
        }
        self.verifier_spec = {
            "kind": "CST_DEV_VPS_STORAGE_OWNER_HOST_VERIFIER_V1",
            "sourceSha256": {
                "inventory.py": m.VPS_OWNER_VERIFIER_FILES["/usr/local/lib/cst-dev-vps-storage/inventory.py"],
                "owner-host-verifier.py": m.VPS_OWNER_VERIFIER_FILES["/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py"],
                "owner-host-verifier-server.py": m.VPS_OWNER_VERIFIER_FILES["/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py"],
                "owner-host-executor.py": m.VPS_OWNER_VERIFIER_FILES["/usr/local/lib/cst-dev-vps-storage/owner-host-executor.py"],
                "systemd-service": m.VPS_OWNER_VERIFIER_FILES["/etc/systemd/system/cst-dev-vps-storage-owner-verifier.service"],
            },
            "grantsDeletion": False,
        }
        self.executor_spec = {
            "kind": "CST_DEV_VPS_STORAGE_OWNER_WORKTREE_EXECUTOR_V1",
            "target": m.VPS_OWNER_EXECUTOR_TARGET,
            "operation": "git-worktree-remove-no-force",
            "branch": m.VPS_OWNER_EXECUTOR_BRANCH,
            "head": m.VPS_OWNER_EXECUTOR_HEAD,
            "mergeCommit": m.VPS_OWNER_EXECUTOR_MERGE,
            "maxOperations": 1,
            "requiresGoogleOwnerConfirmation": True,
            "grantsBatchDeletion": False,
        }
        self.settings = {"NODE_ENV":"development","APP_ENV":"development",m.HOLD_MARKER:"true",**m.VPS_OWNER_ENV}
        self.app = {"volumes":[*copy.deepcopy(m.VPS_OWNER_MOUNTS),copy.deepcopy(m.VPS_OWNER_VERIFIER_MOUNT)]}

    def test_verifier_manifest_is_exact_and_no_deletion_grant(self):
        m.validate_vps_owner_verifier_manifest(self.verifier_spec)
        legacy = {
            "kind": "CST_DEV_VPS_STORAGE_OWNER_HOST_VERIFIER_V1",
            "sourceSha256": {
                "inventory.py": m.VPS_OWNER_VERIFIER_LEGACY_FILES["/usr/local/lib/cst-dev-vps-storage/inventory.py"],
                "owner-host-verifier.py": m.VPS_OWNER_VERIFIER_LEGACY_FILES["/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py"],
                "owner-host-verifier-server.py": m.VPS_OWNER_VERIFIER_LEGACY_FILES["/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py"],
                "systemd-service": m.VPS_OWNER_VERIFIER_LEGACY_FILES["/etc/systemd/system/cst-dev-vps-storage-owner-verifier.service"],
            },
            "grantsDeletion": False,
        }
        m.validate_vps_owner_verifier_manifest(legacy)
        m.vps_owner_scope(self.settings,self.app,self.owner_spec,legacy)
        for bad in (
            {**self.verifier_spec,"grantsDeletion":True},
            {**self.verifier_spec,"extra":True},
            {**self.verifier_spec,"sourceSha256":{**self.verifier_spec["sourceSha256"],"owner-host-verifier.py":"0"*64}},
        ):
            with self.subTest(bad=bad), self.assertRaises(m.Hold):
                m.validate_vps_owner_verifier_manifest(bad)

    def test_owner_scope_accepts_only_exact_readonly_verifier_mount(self):
        m.vps_owner_scope(self.settings,self.app,self.owner_spec,self.verifier_spec)
        missing=copy.deepcopy(self.app)
        missing["volumes"].pop()
        with self.assertRaises(m.Hold):
            m.vps_owner_scope(self.settings,missing,self.owner_spec,self.verifier_spec)
        writable=copy.deepcopy(self.app)
        writable["volumes"][-1]["read_only"]=False
        with self.assertRaises(m.Hold):
            m.vps_owner_scope(self.settings,writable,self.owner_spec,self.verifier_spec)

    def test_worktree_executor_manifest_requires_exact_target_and_separate_flag(self):
        m.validate_vps_owner_executor_manifest(self.executor_spec)
        for bad in (
            {**self.executor_spec,"target":"/etc/passwd"},
            {**self.executor_spec,"maxOperations":2},
            {**self.executor_spec,"grantsBatchDeletion":True},
            {**self.executor_spec,"operation":"rm-rf"},
            {**self.executor_spec,"extra":True},
        ):
            with self.subTest(bad=bad), self.assertRaises(m.Hold):
                m.validate_vps_owner_executor_manifest(bad)
        enabled={**self.settings,**m.VPS_OWNER_EXECUTOR_ENV}
        m.vps_owner_scope(enabled,self.app,self.owner_spec,self.verifier_spec,self.executor_spec)
        with self.assertRaises(m.Hold):
            m.vps_owner_scope(self.settings,self.app,self.owner_spec,self.verifier_spec,self.executor_spec)
        disabled={**enabled,"VPS_STORAGE_OWNER_WORKTREE_EXECUTOR_ENABLED":"false"}
        with self.assertRaises(m.Hold):
            m.vps_owner_scope(disabled,self.app,self.owner_spec,self.verifier_spec,self.executor_spec)

    def test_host_verifier_mount_is_only_allowed_planner_delta(self):
        base={"type":"bind","source":"/qa","target":"/inside","read_only":True}
        app={"volumes":[base,copy.deepcopy(m.VPS_OWNER_VERIFIER_MOUNT)],
             "networks":["default"],"ports":[{"target":8080,"protocol":"tcp","host_ip":"127.0.0.1","published":"8021"}],
             "restart":"unless-stopped","healthcheck":{"test":["CMD","test"]}}
        live={"Mounts":[{"Type":"bind","Source":"/qa","Destination":"/inside","RW":False}],
              "NetworkSettings":{"Networks":{"private":{}}},
              "HostConfig":{"PortBindings":{"8080/tcp":[{"HostIp":"127.0.0.1","HostPort":"8021"}]},
                            "RestartPolicy":{"Name":"unless-stopped"}},
              "Config":{"Healthcheck":{"Test":["CMD","test"]}}}
        cfg={"networks":{"default":{"name":"private"}}}
        m.check_shape(live,cfg,app,vps_owner_verifier_delta=1)
        with self.assertRaises(m.Hold):
            m.check_shape(live,cfg,app,vps_owner_verifier_delta=0)


class DeployScript(unittest.TestCase):
    """Exercise the real DEV shell with a simulated planner, Git and Docker."""
    def deploy(self, result):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/".git").mkdir()
            (root/"app.env").touch()
            (root/"compose.env").write_text("APP_ENV_FILE=app.env\nHOST_PORT=8021\nCONTAINER_NAME=ai-task-development\n")
            log = root/"calls"
            log.touch()
            def fake(name, code):
                f = root/name
                f.write_text("#!/bin/bash\nset -eu\n"+code)
                f.chmod(0o700)
            fake("git", 'if [[ "$1" == rev-parse ]]; then echo "$AI_TASK_DEV_EXPECTED_SHA"; fi')
            fake("python3", """[[ $3 == scripts/dev/hostinger-dev-compose.py ]]
echo "plan $4" >> calls
[[ $CASE != denied ]] || exit 2
if [[ $CASE == changed && $4 == after ]]; then echo BASE; exit 0; fi
if [[ $CASE == current ]]; then echo CURRENT; exit 0; fi
if [[ $CASE == standard ]]; then echo BASE; exit 0; fi
echo 'PRESERVE fixture ai-task-hub:dev-bbbbbbbb'
printf '%s\\n' /qa/one.yml /qa/two.yml
""")
            fake("docker", """echo "$*" >> calls
if [[ $1 == inspect ]]; then echo healthy; fi
if [[ $1 == network ]]; then exit 1; fi
if [[ $CASE == broken && "$*" == *" build "* ]]; then exit 1; fi
""")
            script = Path(__file__).resolve().parents[2]/"deploy/hostinger/deploy.sh"
            run = subprocess.run(["bash",str(script),"development"], cwd=root,
                env={"PATH":tmp+":/usr/bin:/bin","HOME":tmp,"CASE":result,"AI_TASK_APP_ROOT":tmp,
                     "AI_TASK_COMPOSE_ENV":str(root/"compose.env"),"AI_TASK_DEV_EXPECTED_SHA":TARGET},
                text=True, capture_output=True, timeout=10)
            return run.returncode,log.read_text()

    def test_no_build_or_replacement_when_denied(self):
        status, calls = self.deploy("denied")
        self.assertNotEqual(status,0)
        self.assertEqual(calls,"plan before\n")

    def test_recheck_or_build_failure_stops_before_up(self):
        for kind in ("changed","broken"):
            with self.subTest(kind=kind):
                status,calls=self.deploy(kind)
                self.assertNotEqual(status,0)
                self.assertIn(" build ",calls)
                self.assertNotIn(" up ",calls)

    def test_same_files_used_for_build_and_up(self):
        status,calls=self.deploy("preserve")
        self.assertEqual(status,0)
        self.assertLess(calls.index(" build "),calls.index("plan after"))
        self.assertLess(calls.index("plan after"),calls.index(" up "))
        self.assertIn(" up -d --no-build --pull never app",calls)
        self.assertNotIn("--remove-orphans",calls)
        for line in calls.splitlines():
            if " build " in line or " up " in line:
                self.assertIn("-f /qa/one.yml -f /qa/two.yml",line)

    def test_current_stops_without_replacement(self):
        status,calls = self.deploy("current")
        self.assertEqual(status,0)
        self.assertIn("plan before",calls)
        self.assertIn("DEV_RUNTIME_SHA_MISMATCH",calls)
        self.assertNotIn(" build ",calls)
        self.assertNotIn(" up ",calls)
        self.assertNotIn("network connect",calls)

    def test_existing_standard_path(self):
        status,calls=self.deploy("standard")
        self.assertEqual(status,0)
        self.assertIn(" up -d --remove-orphans",calls)


if __name__ == "__main__":
    unittest.main()
