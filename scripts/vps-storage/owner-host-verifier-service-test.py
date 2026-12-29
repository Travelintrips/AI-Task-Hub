import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
UNIT = ROOT / "deploy/hostinger/vps-storage-owner-verifier.service.candidate"
COMPOSE = ROOT / "deploy/hostinger/docker-compose.development.vps-storage-owner-verifier.yml"


class OwnerVerifierServiceCandidateTests(unittest.TestCase):
    def test_unit_is_root_owned_and_write_scope_is_exactly_one_worktree_and_receipts(self):
        text = UNIT.read_text()
        self.assertIn("User=root", text)
        self.assertNotIn("RuntimeDirectoryGroup=", text)
        self.assertIn("Group=githubrunner", text)
        self.assertIn("NoNewPrivileges=true", text)
        self.assertIn("ProtectSystem=strict", text)
        self.assertIn("RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6", text)
        self.assertIn("CapabilityBoundingSet=CAP_CHOWN", text)
        self.assertIn("StateDirectory=cst-dev-vps-storage-execution", text)
        self.assertIn("StateDirectoryMode=0700", text)
        self.assertIn("ReadWritePaths=/run/cst-dev-vps-storage-owner-verifier /var/lib/cst-dev-vps-storage-execution /opt/sc-sixflow-dev-releases /opt/sc-pr905-dev-sparse-20261208/.git/worktrees", text)
        self.assertIn("executor accepts only the pinned target path", text)
        self.assertIn("ReadWritePaths=/opt/sc-sixflow-dev-releases", text)
        self.assertIn("owner-host-executor.py", text)
        self.assertNotIn("Docker", text)
        self.assertIn("ProtectSystem=strict", text)
        self.assertNotIn("ExecStartPre=", text)
        self.assertNotIn("ExecStartPost=", text)

    def test_compose_mount_is_readonly_and_only_verifier_socket_directory(self):
        text = COMPOSE.read_text()
        self.assertIn("/run/cst-dev-vps-storage-owner-verifier", text)
        self.assertIn("read_only: true", text)
        self.assertNotIn("/var/run/docker.sock", text)
        self.assertNotIn("/opt/sc-sixflow-dev-releases", text)


if __name__ == "__main__":
    unittest.main(verbosity=2)
