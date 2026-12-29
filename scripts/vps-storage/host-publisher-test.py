import importlib.util
import json
import os
import stat
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("publisher", Path(__file__).with_name("host-publisher.py"))
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
NOW=datetime(2026,12,26,12,tzinfo=timezone.utc)
PATH="/opt/sc-sixflow-dev-releases/release-a"

def audit():
    return {"mode":"audit-only","time":NOW.isoformat(),"rows":[
        {"path":PATH,"commit":"a"*40,"decision":"HOLD_UNVERIFIED","delete_authorized":False}]}

class PublisherTest(unittest.TestCase):
    def tdir(self):
        d=tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        p=Path(d.name);p.chmod(0o750)
        return p
    def write(self,p,data,name="inventory.json"):
        mod.atomic_json(p,name,data,owner=os.getuid(),group=os.getgid(),dir_mode=0o750,file_mode=0o640)
    def test_atomic_inode_refresh_for_directory_mount(self):
        p=self.tdir()
        self.write(p,{"revision":1})
        fd=os.open(p/"inventory.json",os.O_RDONLY)
        try:
            self.write(p,{"revision":2})
            self.assertEqual(json.loads((p/"inventory.json").read_text()),{"revision":2})
            self.assertEqual(json.loads(os.read(fd,4096)),{"revision":1})
            self.assertEqual(stat.S_IMODE((p/"inventory.json").stat().st_mode),0o640)
        finally: os.close(fd)
        self.assertEqual([f.name for f in p.iterdir()],["inventory.json"])
    def test_refuse_existing_symlink_and_bad_dir(self):
        p=self.tdir()
        outside=p/"outside";outside.write_text("untouched")
        (p/"inventory.json").symlink_to(outside)
        with self.assertRaises(ValueError):self.write(p,{"revision":2})
        self.assertEqual(outside.read_text(),"untouched")
        q=self.tdir();q.chmod(0o777)
        with self.assertRaises(ValueError):self.write(q,{"revision":2})
        self.assertFalse((q/"inventory.json").exists())
    def test_refuse_oversize_or_arbitrary_output(self):
        p=self.tdir();self.write(p,{"revision":1})
        for name,data in [("../outside",{}),("inventory.json","x"*2_000_001)]:
            with self.assertRaises(ValueError):self.write(p,data,name)
        self.assertEqual(json.loads((p/"inventory.json").read_text()),{"revision":1})
    def test_absent_approval_never_calls_docker_and_all_protected(self):
        def read(path,limit):
            if path==mod.inventory.AUDIT:return audit()
            raise FileNotFoundError(path)
        result=mod.snapshot(NOW,read,lambda p:"1 GiB",lambda:self.fail("Docker called without approval"))
        self.assertTrue(result["readOnly"])
        self.assertEqual(len(result["categories"][0]["items"]),0)
        self.assertTrue(result["categories"][1]["items"][0]["protected"])
    def test_unsafe_audit_and_invalid_approval_fail_closed(self):
        def unsafe(path,lim):
            a=audit();a["rows"][0]["delete_authorized"]=True
            if path==mod.inventory.AUDIT:return a
            raise FileNotFoundError(path)
        with self.assertRaises(ValueError):
            mod.snapshot(NOW,unsafe,lambda p:self.fail("Unsafe measured"))
        def malformed(path,lim):
            if path==mod.inventory.AUDIT:return audit()
            if path==mod.inventory.IMAGE_ALLOWLIST:return {"approvedImages":[{"id":"bad","reference":"prod:x"}]}
            raise FileNotFoundError(path)
        with self.assertRaises(ValueError):
            mod.snapshot(NOW,malformed,lambda p:"1 GiB",lambda:self.fail("Invalid approval queried"))
    def test_no_ambient_auth_and_only_fixed_read_endpoints(self):
        dummy="fixture"
        lp=mod.isolated_lookup(dummy,"/tmp/isolated")
        with patch.dict(os.environ,{"GH_TOKEN":"never-use","GITHUB_TOKEN":"never-use","HTTPS_PROXY":"never-use"}):
            with patch.object(mod.subprocess,"check_output",return_value='[{"number":1}][{"number":2}]') as run:
                endpoint="repos/"+mod.inventory.METADATA_REPO+"/commits/"+"a"*40+"/pulls?per_page=100"
                self.assertEqual(lp(endpoint,True),[[{"number":1}],[{"number":2}]])
                args,kw=run.call_args
                self.assertEqual(args[0][:7],["/usr/bin/gh","api","--hostname","github.com","--method","GET","--paginate"])
                self.assertEqual(kw["env"]["GH_TOKEN"],dummy)
                self.assertNotIn("GITHUB_TOKEN",kw["env"]);self.assertNotIn("HTTPS_PROXY",kw["env"])
                before=run.call_count
                for invalid in ["repos/other/repo/commits/"+"a"*40, "repos/"+mod.inventory.METADATA_REPO+"/issues"]:
                    with self.assertRaises(ValueError):lp(invalid)
                self.assertEqual(run.call_count,before)
    def test_missing_dedicated_credential_no_lookup(self):
        with patch.object(mod.subprocess,"check_output",side_effect=AssertionError("unexpected API call")):
            with self.assertRaises(ValueError):mod.dedicated_token(None)
    def test_stale_audit_fails_before_measurement(self):
        def read(path,limit):
            if path==mod.inventory.AUDIT:return audit()
            raise FileNotFoundError(path)
        with self.assertRaises(ValueError):mod.snapshot(NOW+timedelta(hours=4),read,lambda p:self.fail("stale measured"))

if __name__=="__main__":unittest.main(verbosity=2)
