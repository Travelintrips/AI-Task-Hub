import importlib.util
import json
import os
import subprocess
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).parent
SPEC = importlib.util.spec_from_file_location("owner_host_executor", HERE / "owner-host-executor.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class OwnerHostExecutorTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.target = self.root / "audit-pr912-635fc985"
        self.target.mkdir()
        self.state = self.root / "state"
        self.state.mkdir(mode=0o700)
        os.chmod(self.state, 0o700)
        self.permit = str(uuid.uuid4())
        self.nonce = str(uuid.uuid4())
        self.request = {
            "environment": "CST-DEV",
            "category": "dev-artifacts",
            "resourceId": str(self.target),
            "resourceFingerprint": "a" * 64,
            "inventoryGeneratedAt": "2026-12-29T00:00:00+00:00",
            "previewDigest": "b" * 64,
            "permitId": self.permit,
            "nonce": self.nonce,
            "identityCompany": "@NULL@",
        }
        self.verified = {
            "status": "verified-noop-only",
            "resourceId": str(self.target),
            "sourcePR": MODULE.PR,
            "sourceCommit": MODULE.HEAD,
            "owner": "owner@example.com",
            "resourceOperations": 0,
            "deletionEnabled": False,
        }
        self.verify_calls = []

        def verify(request, connect):
            self.verify_calls.append(request)
            return self.verified

        self.verify = verify

    def tearDown(self):
        self.tmp.cleanup()

    def call(self, runner=None, verify=None):
        return MODULE.execute_owner_worktree_removal(
            self.request,
            verify or self.verify,
            lambda *_: None,
            state_dir=self.state,
            runner=runner or (lambda *args, **kwargs: None),
            expected_uid=os.getuid(),
            expected_gid=os.getgid(),
        )

    def test_wrong_resource_is_rejected_before_owner_or_git(self):
        self.request["resourceId"] = "/etc/passwd"
        with patch.object(MODULE, "_preflight") as preflight:
            with self.assertRaises(MODULE.ExecutionRejected):
                self.call()
            preflight.assert_not_called()
        self.assertEqual(self.verify_calls, [])

    def test_failed_owner_verification_creates_no_execution_marker(self):
        def reject(*_):
            raise ValueError("owner mismatch")
        with patch.object(MODULE, "TARGET", self.target):
            with self.assertRaisesRegex(ValueError, "owner mismatch"):
                self.call(verify=reject)
        self.assertEqual(list(self.state.iterdir()), [])

    def test_replayed_permit_is_rejected_before_git_preflight(self):
        (self.state / (self.permit + ".used")).write_text("{}")
        with patch.object(MODULE, "TARGET", self.target), patch.object(MODULE, "_preflight") as preflight:
            with self.assertRaisesRegex(MODULE.ExecutionRejected, "already been used"):
                self.call()
            preflight.assert_not_called()

    def test_success_removes_only_worktree_and_preserves_branch(self):
        with patch.object(MODULE, "TARGET", self.target), \
             patch.object(MODULE, "COMMON_REPO", self.root / "common"), \
             patch.object(MODULE, "_preflight", return_value={
                 "target": str(self.target), "device": 1, "inode": 2,
                 "head": MODULE.HEAD, "branch": MODULE.BRANCH,
                 "merge": MODULE.MERGE, "pr": MODULE.PR,
             }), \
             patch.object(MODULE, "_run_git") as git:
            def fake_git(args, **kwargs):
                if args[:2] == ["worktree", "remove"]:
                    self.target.rmdir()
                    return ""
                if args[:2] == ["worktree", "list"]:
                    return "worktree /some/other/worktree"
                if args[:2] == ["rev-parse", "refs/heads/" + MODULE.BRANCH]:
                    return MODULE.HEAD
                raise AssertionError(args)
            git.side_effect = fake_git
            result = self.call()
        self.assertEqual(result["status"], "owner-confirmed-worktree-removed")
        self.assertEqual(result["resourceOperations"], 1)
        self.assertTrue(result["deletionEnabled"])
        self.assertFalse(self.target.exists())
        self.assertEqual(git.call_count, 3)
        self.assertTrue((self.state / (self.permit + ".used")).exists())
        self.assertTrue((self.state / (self.permit + ".intent.json")).exists())
        complete = json.loads((self.state / (self.permit + ".complete.json")).read_text())
        self.assertEqual(complete["result"], "GIT_WORKTREE_REMOVED_BRANCH_PRESERVED")
        self.assertEqual(complete["branchPreserved"], MODULE.BRANCH)

    def test_git_failure_keeps_target_and_writes_failure_receipt(self):
        with patch.object(MODULE, "TARGET", self.target), \
             patch.object(MODULE, "COMMON_REPO", self.root / "common"), \
             patch.object(MODULE, "_preflight", return_value={
                 "target": str(self.target), "device": 1, "inode": 2,
                 "head": MODULE.HEAD, "branch": MODULE.BRANCH,
                 "merge": MODULE.MERGE, "pr": MODULE.PR,
             }), \
             patch.object(MODULE, "_run_git", side_effect=MODULE.ExecutionRejected("git denied")):
            with self.assertRaises(MODULE.ExecutionRejected):
                self.call()
        self.assertTrue(self.target.exists())
        failure = json.loads((self.state / (self.permit + ".failed.json")).read_text())
        self.assertEqual(failure["resourceOperations"], 0)
        self.assertEqual(failure["result"], "EXECUTION_FAILED_REQUIRES_MANUAL_RECONCILIATION")
        self.assertFalse((self.state / (self.permit + ".complete.json")).exists())

    def test_external_worktree_symlink_reference_blocks_removal(self):
        root = self.root / "artifacts"
        root.mkdir()
        sibling = root / "sibling"
        sibling.mkdir()
        (sibling / "linked-target").symlink_to(self.target / "child")
        with self.assertRaisesRegex(MODULE.ExecutionRejected, "another worktree references target"):
            MODULE._assert_no_external_symlink_references(self.target, roots=(root,))

    def test_external_symlink_scan_passes_when_no_other_worktree_references_target(self):
        root = self.root / "artifacts"
        root.mkdir()
        sibling = root / "sibling"
        sibling.mkdir()
        MODULE._assert_no_external_symlink_references(self.target, roots=(root,))

    def test_git_worktree_remove_without_force_preserves_branch_in_disposable_repo(self):
        repo = self.root / "git-main"
        target = self.root / "git-pilot-worktree"
        repo.mkdir()
        def git(*args):
            return subprocess.run(
                ["git", "-C", str(repo), *args],
                check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                env={**os.environ, "GIT_CONFIG_NOSYSTEM":"1", "GIT_CONFIG_GLOBAL":"/dev/null"},
            ).stdout.strip()
        git("init", "-b", "main")
        git("config", "user.name", "VPS Storage Test")
        git("config", "user.email", "vps-storage-test@example.invalid")
        (repo / "README.md").write_text("disposable worktree fixture\n")
        git("add", "README.md")
        git("commit", "-m", "fixture")
        git("worktree", "add", "-b", "pilot", str(target), "main")
        head = subprocess.run(["git","-C",str(target),"rev-parse","HEAD"],check=True,
                              stdout=subprocess.PIPE,text=True).stdout.strip()
        subprocess.run(["git","-C",str(repo),"worktree","remove","--",str(target)],
                       check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        self.assertFalse(target.exists())
        branch = subprocess.run(["git","-C",str(repo),"rev-parse","refs/heads/pilot"],
                                check=True,stdout=subprocess.PIPE,text=True).stdout.strip()
        self.assertEqual(branch, head)
        listing = subprocess.run(["git","-C",str(repo),"worktree","list","--porcelain"],
                                 check=True,stdout=subprocess.PIPE,text=True).stdout
        self.assertNotIn("worktree " + str(target), listing)

    def test_owner_verifier_must_not_claim_prior_mutation_or_delete_authority(self):
        unsafe = dict(self.verified, resourceOperations=1, deletionEnabled=True)
        with self.assertRaises(MODULE.ExecutionRejected):
            self.call(verify=lambda *_: unsafe)
        self.assertEqual(list(self.state.iterdir()), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
