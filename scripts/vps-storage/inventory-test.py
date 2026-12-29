import copy
import importlib.util
import unittest
from unittest.mock import patch
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

spec = importlib.util.spec_from_file_location("inventory", Path(__file__).with_name("inventory.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
NOW = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)
A = "sha256:" + "a" * 64
B = "sha256:" + "b" * 64


def audit():
    return {"mode": "audit-only", "time": NOW.isoformat(), "rows": [
        {"path": "/opt/sc-sixflow-dev-releases/release-a", "decision": "HOLD_UNVERIFIED", "delete_authorized": False},
        {"path": "/opt/sc-corporate-ops-dev-releases/release-b", "decision": "HOLD_UNVERIFIED", "delete_authorized": False},
    ]}


class InventoryTest(unittest.TestCase):
    def build(self, snap=None, approval=None, docker=None, measure=lambda path: "1.0 GiB"):
        return mod.build_inventory(audit() if snap is None else snap,
            {"approvedImages": []} if approval is None else approval, NOW, measure,
            docker or (lambda: self.fail("Unexpected Docker call")), fingerprint=lambda category, ident: "f" * 64)

    def test_audit_contract_no_implicit_docker_call(self):
        out = self.build()
        self.assertTrue(out["readOnly"])
        self.assertEqual(out["generatedAt"], NOW.isoformat())
        self.assertEqual(out["categories"][0]["items"], [])
        self.assertEqual(len(out["categories"][1]["items"]), 2)
        self.assertTrue(all(i["protected"] and i["sizeDisplay"] == "1.0 GiB" for i in out["categories"][1]["items"]))
        self.assertTrue(all(i["resourceFingerprint"] == "f" * 64 for i in out["categories"][1]["items"]))

    def test_only_exact_approved_dev_image_and_all_protected(self):
        approval = {"approvedImages": [{"id": A, "reference": "dev/repo:v1"}]}
        docker = lambda: [
            {"ID": A, "Repository": "prod/repo", "Tag": "v1"},
            {"ID": B, "Repository": "other", "Tag": "v1"},
            {"ID": A, "Repository": "dev/repo", "Tag": "v1", "Size": "1GB"},
        ]
        images = self.build(approval=approval, docker=docker)["categories"][0]["items"]
        self.assertEqual(len(images), 1)
        self.assertEqual(images[0]["name"], "dev/repo:v1")
        self.assertTrue(images[0]["protected"])
        self.assertEqual(images[0]["sizeDisplay"], "1GB")
        self.assertEqual(images[0]["resourceFingerprint"], "f" * 64)

    def test_bad_audit_rejected_before_any_measurement(self):
        cases = []
        for key, value in [("mode", "apply"), ("time", (NOW-timedelta(hours=4)).isoformat()), ("time", (NOW+timedelta(hours=1)).isoformat()), ("time", "2026-12-26T12:00:00")]:
            s = audit(); s[key] = value; cases.append(s)
        for key, value in [("delete_authorized", True), ("delete_authorized", 0), ("decision", "PASS"), ("path", "/opt/prod/test"), ("path", "/opt/sc-sixflow-dev-releases/../prod"), ("path", "/opt/sc-sixflow-dev-releases/.hidden"), ("path", "/opt/sc-sixflow-dev-releases/" + "x" * 150)]:
            s = audit(); s["rows"][0][key] = value; cases.append(s)
        s = audit(); s["rows"].append(copy.deepcopy(s["rows"][0])); cases.append(s)
        for s in cases:
            with self.subTest(s=s):
                with self.assertRaises(ValueError):
                    self.build(snap=s, measure=lambda path: self.fail("Invalid audit measured"))

    def test_missing_or_changed_approved_image_is_reported_stale_and_protected(self):
        approval = {"approvedImages": [{"id": A, "reference": "dev/repo:v1"}]}
        images = self.build(approval=approval, docker=lambda: [
            {"ID": B, "Repository": "other", "Tag": "v1"},
            {"ID": A, "Repository": "dev/repo", "Tag": "v2"},
        ])["categories"][0]["items"]
        self.assertEqual(len(images), 1)
        self.assertEqual(images[0]["id"], A)
        self.assertEqual(images[0]["sizeDisplay"], "Not present")
        self.assertTrue(images[0]["protected"])
        self.assertIn("STALE:", images[0]["reason"])
        self.assertIn("no deletion authorization", images[0]["reason"])

    def test_malformed_approval_still_fails_closed(self):
        for approval in [
            {"approvedImages":[{"id":"short", "reference":"dev:v1"}]},
            {"approvedImages":[{"id": A,"reference":"dev:v1"},{"id": A,"reference":"dev:v2"}]},
        ]:
            with self.assertRaises(ValueError):
                self.build(approval=approval, docker=lambda: [])

    def metadata(self, snap, pr=958):
        return {"version": 1, "source": "github-api", "repository": mod.METADATA_REPO,
                "retrievedAt": NOW.isoformat(), "rows": [{
                    "path": snap["rows"][0]["path"], "commit": "a" * 40,
                    "committedAt": NOW.isoformat(), "subject": "Test commit", "pr": pr}]}

    def test_pr_metadata_never_authorizes_cleanup(self):
        snap = audit()
        snap["rows"][0]["commit"] = "a" * 40
        for mapping, expected in [(self.metadata(snap), "PR #958"),
                                  (self.metadata(snap, True), "PR unknown"),
                                  ({}, "PR unknown"), (None, "PR unknown")]:
            with patch.object(mod.subprocess, "check_output", side_effect=AssertionError("No artifact Git execution")):
                out = mod.build_inventory(snap, {"approvedImages": []}, NOW, lambda p: "1 GiB", metadata=mapping)
            items = out["categories"][1]["items"]
            self.assertIn(expected, items[0]["reason"])
            self.assertIn("PR unknown", items[1]["reason"])
            self.assertTrue(all(i["protected"] for i in items))
        good = mod.build_inventory(snap, {"approvedImages": []}, NOW, lambda p: "1 GiB", metadata=self.metadata(snap))
        self.assertIn("GitHub match:", good["categories"][1]["items"][0]["reason"])
        self.assertIn("Commit:", good["categories"][1]["items"][0]["created"])

    def test_exact_path_sha_source_and_freshness(self):
        snap = audit()
        snap["rows"][0]["commit"] = "a" * 40
        snap["rows"][1]["commit"] = "a" * 40
        cases = []
        for key, value in [("repository", "other/repo"), ("source", "local-git"), ("version", True),
                           ("retrievedAt", (NOW-timedelta(hours=25)).isoformat()),
                           ("retrievedAt", (NOW+timedelta(hours=1)).isoformat())]:
            m = self.metadata(snap); m[key] = value; cases.append(m)
        for key, value in [("path", "/opt/prod/test"), ("commit", "b" * 40),
                           ("committedAt", "no date"), ("subject", "evil\\x00subject")]:
            if key == "subject": value = "evil" + chr(0) + "subject"
            m = self.metadata(snap); m["rows"][0][key] = value; cases.append(m)
        m = self.metadata(snap); m["rows"].append(copy.deepcopy(m["rows"][0])); cases.append(m)
        for mapping in cases:
            items = mod.build_inventory(snap, {"approvedImages": []}, NOW, lambda p: "1 GiB", metadata=mapping)["categories"][1]["items"]
            self.assertTrue(all("PR unknown" in i["reason"] and i["protected"] for i in items))
        items = mod.build_inventory(snap, {"approvedImages": []}, NOW, lambda p: "1 GiB", metadata=self.metadata(snap))["categories"][1]["items"]
        self.assertIn("PR #958", items[0]["reason"])
        self.assertIn("PR unknown", items[1]["reason"])

    def test_resource_fingerprint_tracks_artifact_tree_metadata(self):
        with TemporaryDirectory() as temp:
            base = Path(temp)
            root = base / "release-a"
            root.mkdir()
            child = root / "payload.txt"
            child.write_text("first")
            with patch.object(mod, "ROOTS", (base,)):
                first = mod.resource_fingerprint("dev-artifacts", str(root))
                second = mod.resource_fingerprint("dev-artifacts", str(root))
                self.assertEqual(first, second)
                child.write_text("second-content")
                third = mod.resource_fingerprint("dev-artifacts", str(root))
                self.assertNotEqual(first, third)

    def test_resource_fingerprint_records_symlink_without_following_it(self):
        with TemporaryDirectory() as temp:
            base = Path(temp)
            root = base / "release-a"
            root.mkdir()
            target = base / "target"
            target.write_text("x")
            link = root / "link"
            link.symlink_to(target)
            with patch.object(mod, "ROOTS", (base,)):
                first = mod.resource_fingerprint("dev-artifacts", str(root))
                link.unlink()
                link.symlink_to(base / "other-target")
                second = mod.resource_fingerprint("dev-artifacts", str(root))
                self.assertNotEqual(first, second)
            with self.assertRaises(ValueError):
                mod.resource_fingerprint("unknown", "x")

    def test_producer_exact_sha_unique_pr_and_no_git(self):
        spec = importlib.util.spec_from_file_location("github_metadata", Path(__file__).with_name("github-metadata.py"))
        producer = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(producer)
        snap = audit()
        snap["rows"][0]["commit"] = "a" * 40
        snap["rows"][1]["commit"] = "a" * 40
        for nums, expected in [([958], 958), ([958, 959], None), ([], None)]:
            calls = []
            def lookup(endpoint, paginate=False):
                calls.append(endpoint)
                if paginate:
                    return [[{"number": n, "base": {"repo": {"full_name": mod.METADATA_REPO}}} for n in nums]]
                return {"sha": "a" * 40, "commit": {"committer": {"date": NOW.isoformat()}, "message": "Test commit\\nBody"}}
            with patch.object(mod.subprocess, "check_output", side_effect=AssertionError("No external process")):
                value = producer.build_metadata(snap, NOW, lookup)
            self.assertEqual(len(calls), 2)
            self.assertEqual(len(value["rows"]), 2)
            self.assertTrue(all(r["pr"] == expected for r in value["rows"]))
        value = producer.build_metadata(snap, NOW, lambda endpoint, **kw: {"sha": "b" * 40})
        self.assertEqual(value["rows"], [])
        bad = copy.deepcopy(snap); bad["rows"][0]["delete_authorized"] = True
        with self.assertRaises(ValueError):
            producer.build_metadata(bad, NOW, lambda *args, **kwargs: self.fail("Invalid audit queried"))

    def test_unmeasured_artifact_still_protected(self):
        self.assertTrue(all(item["protected"] for item in self.build(measure=lambda path: "Not measured")["categories"][1]["items"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
