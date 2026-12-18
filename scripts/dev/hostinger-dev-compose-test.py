"""Offline fixtures. Never invoke a real deployment, Docker daemon or GitHub."""
import contextlib
import copy
import os
from importlib.util import module_from_spec, spec_from_file_location
from io import StringIO
import json
from pathlib import Path
import subprocess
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
