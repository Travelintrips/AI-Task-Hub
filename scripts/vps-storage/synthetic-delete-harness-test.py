import importlib.util
import tempfile
import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path

spec=importlib.util.spec_from_file_location("synthetic",Path(__file__).with_name("synthetic-delete-harness.py"))
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
NOW=datetime(2026,12,27,12,tzinfo=timezone.utc)
KEY=b"synthetic-test-only-signing-key-32-bytes"
ACTOR="requester-01"; APPROVER="independent-02"

class SyntheticDeleteTests(unittest.TestCase):
    def make_payload(self,category,identity,version):
        return {"environment":"CST-DEV","category":category,"identity":identity,
          "fingerprint":mod.fingerprint(category,identity,version),"actor":ACTOR,"approver":APPROVER,
          "previewDigest":"a"*64,"nonce":"b"*32,"issuedAt":NOW.isoformat(),
          "expiresAt":(NOW+timedelta(minutes=2)).isoformat(),"reason":"synthetic test cleanup"}

    def test_image_deletion_uses_in_memory_store_only(self):
        with tempfile.TemporaryDirectory() as d:
            store=mod.SyntheticStore.create(d); image=store.add_image("c"*64)
            payload=self.make_payload("docker-images",image,"present")
            executor=mod.SyntheticPermitExecutor(store,KEY,lambda:NOW)
            result=executor.execute(mod.build_envelope(payload,KEY),ACTOR,APPROVER)
            self.assertEqual(result["status"],"deleted-synthetic-only")
            self.assertNotIn(image,store.docker_images)
            self.assertEqual([x["phase"] for x in executor.receipts],["intent","complete"])

    def test_artifact_deletion_is_confined_to_temporary_root(self):
        with tempfile.TemporaryDirectory() as d:
            store=mod.SyntheticStore.create(d); path=store.add_artifact("synthetic-1234abcd.tmp",b"synthetic bytes")
            digest=store.artifacts[path]; payload=self.make_payload("dev-artifacts",path,digest)
            executor=mod.SyntheticPermitExecutor(store,KEY,lambda:NOW)
            executor.execute(mod.build_envelope(payload,KEY),ACTOR,APPROVER)
            self.assertFalse(Path(path).exists())

    def test_replay_is_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            store=mod.SyntheticStore.create(d); image=store.add_image("d"*64)
            envelope=mod.build_envelope(self.make_payload("docker-images",image,"present"),KEY)
            executor=mod.SyntheticPermitExecutor(store,KEY,lambda:NOW)
            executor.execute(envelope,ACTOR,APPROVER)
            with self.assertRaises(ValueError): executor.execute(envelope,ACTOR,APPROVER)

    def test_same_actor_and_approver_is_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            store=mod.SyntheticStore.create(d); image=store.add_image("e"*64)
            payload=self.make_payload("docker-images",image,"present")
            payload["approver"]=ACTOR
            executor=mod.SyntheticPermitExecutor(store,KEY,lambda:NOW)
            with self.assertRaises(ValueError): executor.execute(mod.build_envelope(payload,KEY),ACTOR,ACTOR)
            self.assertIn(image,store.docker_images)

    def test_expired_or_tampered_permit_is_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            store=mod.SyntheticStore.create(d); image=store.add_image("f"*64)
            payload=self.make_payload("docker-images",image,"present")
            expired=mod.SyntheticPermitExecutor(store,KEY,lambda:NOW+timedelta(minutes=4))
            with self.assertRaises(ValueError): expired.execute(mod.build_envelope(payload,KEY),ACTOR,APPROVER)
            tampered=dict(payload);tampered["reason"]="tampered"
            valid=mod.SyntheticPermitExecutor(store,KEY,lambda:NOW)
            with self.assertRaises(ValueError): valid.execute({"payload":tampered,"signature":mod.sign_test_permit(payload,KEY)},ACTOR,APPROVER)
            self.assertIn(image,store.docker_images)

    def test_resource_fingerprint_change_stops_action(self):
        with tempfile.TemporaryDirectory() as d:
            store=mod.SyntheticStore.create(d); path=store.add_artifact("synthetic-8765abcd.tmp",b"before")
            payload=self.make_payload("dev-artifacts",path,store.artifacts[path])
            Path(path).write_bytes(b"changed")
            executor=mod.SyntheticPermitExecutor(store,KEY,lambda:NOW)
            with self.assertRaises(ValueError): executor.execute(mod.build_envelope(payload,KEY),ACTOR,APPROVER)
            self.assertTrue(Path(path).exists())

    def test_real_paths_and_unsupported_category_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            store=mod.SyntheticStore.create(d)
            payload=self.make_payload("dev-artifacts","/etc/passwd","missing")
            executor=mod.SyntheticPermitExecutor(store,KEY,lambda:NOW)
            with self.assertRaises(ValueError): executor.execute(mod.build_envelope(payload,KEY),ACTOR,APPROVER)

if __name__=="__main__": unittest.main(verbosity=2)
