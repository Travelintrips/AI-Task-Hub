import importlib.util
import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("preview",Path(__file__).with_name("eligibility-preview.py"))
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
NOW=datetime(2026,12,27,12,tzinfo=timezone.utc)

def fixtures():
    inventory={"readOnly":True,"generatedAt":NOW.isoformat(),"categories":[
      {"id":"docker-images","items":[{"id":"sha256:"+"a"*64,"name":"dev:v1","reason":"HOLD: rollback","resourceFingerprint":"c"*64}]},
      {"id":"dev-artifacts","items":[{"id":"/opt/sc-sixflow-dev-releases/release-a","name":"release-a","reason":"HOLD","resourceFingerprint":"d"*64}]}]}
    audit={"mode":"audit-only","time":NOW.isoformat(),"rows":[{"path":"/opt/sc-sixflow-dev-releases/release-a","decision":"HOLD_UNVERIFIED","delete_authorized":False}]}
    return inventory,audit

class PreviewTests(unittest.TestCase):
    def test_all_rows_non_destructive_and_permit_blocked(self):
        inv,audit=fixtures()
        result=mod.build_preview(inv,audit,{},NOW,lambda category, ident: ("c" if category == "docker-images" else "d") * 64)
        self.assertEqual(result["eligibleCount"],0)
        self.assertEqual(result["destructiveOperations"],0)
        self.assertRegex(result["previewDigest"], r"^[a-f0-9]{64}$")
        self.assertEqual(len(result["items"]),2)
        self.assertTrue(all(len(x["resourceFingerprint"]) == 64 for x in result["items"]))
        self.assertTrue(all(x["protected"] and not x["eligibleForDeletion"] for x in result["items"]))
        self.assertTrue(all(any("permit" in b for b in x["blockers"]) for x in result["items"]))

    def test_missing_fingerprint_is_blocked(self):
        inv,audit=fixtures()
        del inv["categories"][0]["items"][0]["resourceFingerprint"]
        result=mod.build_preview(inv,audit,{},NOW,lambda category, ident: ("c" if category == "docker-images" else "d") * 64)
        self.assertTrue(any("fingerprint unavailable" in b for b in result["items"][0]["blockers"]))
        self.assertIsNone(result["items"][0]["resourceFingerprint"])

    def test_changed_resource_fingerprint_is_blocked(self):
        inv,audit=fixtures()
        result=mod.build_preview(inv,audit,{},NOW,lambda category, ident: "e" * 64)
        self.assertTrue(any("changed since inventory" in b for b in result["items"][0]["blockers"]))
        self.assertFalse(result["items"][0]["eligibleForDeletion"])

    def test_image_with_any_container_reference_is_blocked(self):
        inv,audit=fixtures(); ident=inv["categories"][0]["items"][0]["id"]
        result=mod.build_preview(inv,audit,{ident:[{"container":"old-stopped","state":"exited"}]},NOW,lambda category, ident: ("c" if category == "docker-images" else "d") * 64)
        self.assertTrue(any("old-stopped" in b for b in result["items"][0]["blockers"]))
        self.assertFalse(result["items"][0]["eligibleForDeletion"])

    def test_stale_image_and_unverified_artifact_remain_blocked(self):
        inv,audit=fixtures()
        inv["categories"][0]["items"][0]["reason"]="STALE: image absent"
        audit["rows"][0]["decision"]="HOLD_UNVERIFIED"
        result=mod.build_preview(inv,audit,{},NOW,lambda category, ident: ("c" if category == "docker-images" else "d") * 64)
        self.assertTrue(any("stale inventory" in b for b in result["items"][0]["blockers"]))
        self.assertTrue(any("Final ACK" in b for b in result["items"][1]["blockers"]))

    def test_stale_or_future_inventory_fails_closed(self):
        inv,audit=fixtures()
        inv["generatedAt"]=(NOW-timedelta(hours=4)).isoformat()
        with self.assertRaises(ValueError): mod.build_preview(inv,audit,{},NOW,lambda category, ident: ("c" if category == "docker-images" else "d") * 64)
        inv,audit=fixtures()
        audit["time"]=(NOW+timedelta(hours=1)).isoformat()
        with self.assertRaises(ValueError): mod.build_preview(inv,audit,{},NOW,lambda category, ident: ("c" if category == "docker-images" else "d") * 64)

    def test_no_destructive_docker_command_can_pass_allowlist(self):
        for cmd in (["docker","image","rm","sha256:"+"a"*64],["docker","system","prune","-af"],["docker","rmi","x"]):
            with self.assertRaises(ValueError): mod.run_readonly(cmd)

    def test_container_reference_probe_uses_only_read_commands(self):
        calls=[]
        def fake(argv,timeout=30):
            calls.append(argv)
            if argv[:4]==["docker","ps","-aq","--no-trunc"]: return "a"*64+"\n"
            return '[{"Image":"sha256:'+"a"*64+'","Name":"/stopped","State":{"Status":"exited"}}]'
        refs=mod.container_image_references(fake)
        self.assertEqual(refs["sha256:"+"a"*64][0]["container"],"stopped")
        self.assertEqual(calls[0],["docker","ps","-aq","--no-trunc"])
        self.assertEqual(calls[1][:2],["docker","inspect"])

if __name__=="__main__": unittest.main(verbosity=2)
