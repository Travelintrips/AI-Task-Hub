import importlib.util, pathlib, tempfile, shutil, json, unittest, sys
BASE=pathlib.Path(__file__).parent
spec=importlib.util.spec_from_file_location('checkpoint_store',BASE/'checkpoint_store.py'); sm=importlib.util.module_from_spec(spec); sys.modules[spec.name]=sm; spec.loader.exec_module(sm)
spec=importlib.util.spec_from_file_location('human_notification',BASE/'human_notification.py'); hm=importlib.util.module_from_spec(spec); sys.modules[spec.name]=hm; spec.loader.exec_module(hm)
spec=importlib.util.spec_from_file_location('monitor_alert_bridge',BASE/'monitor_alert_bridge.py'); br=importlib.util.module_from_spec(spec); sys.modules[spec.name]=br; spec.loader.exec_module(br)
spec=importlib.util.spec_from_file_location('monitor_alert_runner',BASE/'monitor_alert_runner.py'); runner=importlib.util.module_from_spec(spec); sys.modules[spec.name]=runner; spec.loader.exec_module(runner)
class TestMonitorAlertRunner(unittest.TestCase):
 def setUp(self): self.root=tempfile.mkdtemp(prefix='ds_pchp004_runner_'); self.snap=pathlib.Path(self.root)/'snapshot.json'; self.out=pathlib.Path(self.root)/'outbox'
 def tearDown(self): shutil.rmtree(self.root,ignore_errors=True)
 def write(self,x): self.snap.write_text(json.dumps(x),encoding='utf-8')
 def test_healthy_snapshot_no_alert(self):
  self.write({'time':'2026-12-25T16:20:00+07:00','gateway':True,'ollama':True,'deepseek':'AUTHENTICATED','browserSession':'AUTHENTICATED'}); self.assertEqual(runner.process_snapshot(str(self.snap),str(self.out)),'NO_ALERT')
 def test_browser_session_loss_persisted(self):
  self.write({'time':'2026-12-25T16:20:01+07:00','gateway':True,'ollama':True,'deepseek':'AUTHENTICATED','browserSession':'SESSION_LOST'}); result=runner.process_snapshot(str(self.snap),str(self.out)); self.assertTrue(result.startswith('ALERT_QUEUED:')); rec=sm.CheckpointStore(str(self.out)).inspect_checkpoint('human-alert-monitor-'+__import__('hashlib').sha256(json.dumps({'time':'2026-12-25T16:20:01+07:00','observed':['DeepSeek browser login/session explicitly unavailable']},sort_keys=True).encode()).hexdigest()[:24]); self.assertEqual(rec.payload['delivery_status'],'PENDING_HUMAN_REVIEW')
 def test_duplicate_snapshot_idempotent(self):
  x={'time':'2026-12-25T16:20:02+07:00','gateway':False,'ollama':True,'deepseek':'AUTHENTICATED'}; self.write(x); a=runner.process_snapshot(str(self.snap),str(self.out)); b=runner.process_snapshot(str(self.snap),str(self.out)); self.assertEqual(a,b)
 def test_not_checked_no_false_alert(self):
  self.write({'time':'2026-12-25T16:20:03+07:00','gateway':True,'ollama':True,'deepseek':'NOT_CHECKED','browserSession':'NOT_CHECKED'}); self.assertEqual(runner.process_snapshot(str(self.snap),str(self.out)),'NO_ALERT')
if __name__=='__main__': unittest.main()
