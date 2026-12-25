import importlib.util, pathlib, tempfile, shutil, unittest, sys
BASE=pathlib.Path(__file__).parent
spec=importlib.util.spec_from_file_location('checkpoint_store',BASE/'checkpoint_store.py'); sm=importlib.util.module_from_spec(spec); sys.modules[spec.name]=sm; spec.loader.exec_module(sm)
spec=importlib.util.spec_from_file_location('human_notification',BASE/'human_notification.py'); hm=importlib.util.module_from_spec(spec); sys.modules[spec.name]=hm; spec.loader.exec_module(hm)
spec=importlib.util.spec_from_file_location('monitor_alert_bridge',BASE/'monitor_alert_bridge.py'); bridge=importlib.util.module_from_spec(spec); sys.modules[spec.name]=bridge; spec.loader.exec_module(bridge)
class TestMonitorAlertBridge(unittest.TestCase):
 def setUp(self): self.root=tempfile.mkdtemp(prefix='ds_pchp004_bridge_'); self.store=sm.CheckpointStore(self.root)
 def tearDown(self): shutil.rmtree(self.root,ignore_errors=True)
 def test_healthy_snapshot_no_alert(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:00:00+07:00','gateway':True,'ollama':True,'deepseek':'ONLINE'}); self.assertIsNone(r)
 def test_unknown_deepseek_not_checked_no_alert(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:00:00+07:00','gateway':True,'ollama':True,'deepseek':'NOT_CHECKED'}); self.assertIsNone(r)
 def test_gateway_failure_queues_human(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:00:00+07:00','gateway':False,'ollama':True,'deepseek':'NOT_CHECKED'}); self.assertEqual(r.payload['delivery_status'],'PENDING_HUMAN_REVIEW')
 def test_ollama_failure_queues_human(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:00:00+07:00','gateway':True,'ollama':False,'deepseek':'ONLINE'}); self.assertEqual(r.payload['failure_code'],'EXECUTOR_UNAVAILABLE')
 def test_deepseek_session_loss_queues_human(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:00:00+07:00','gateway':True,'ollama':True,'deepseek':'SESSION_LOST'}); self.assertEqual(r.payload['failure_code'],'BROWSER_SESSION_LOST')
 def test_deepseek_probe_hold_queues_human(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:00:00+07:00','gateway':True,'ollama':True,'deepseek':'PROBE_HOLD'}); self.assertEqual(r.payload['failure_code'],'EXECUTOR_UNAVAILABLE')
 def test_deepseek_low_ram_hold_queues_human(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:00:00+07:00','gateway':True,'ollama':True,'deepseek':'LOW_RAM_HOLD'}); self.assertEqual(r.payload['delivery_status'],'PENDING_HUMAN_REVIEW')
 def test_deepseek_probe_error_queues_human(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:00:00+07:00','gateway':True,'ollama':True,'deepseek':'PROBE_ERROR_HOLD'}); self.assertEqual(r.payload['delivery_status'],'PENDING_HUMAN_REVIEW')
 def test_browser_session_lost_queues_human(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:20:00+07:00','gateway':True,'ollama':True,'deepseek':'AUTHENTICATED','browserSession':'SESSION_LOST'}); self.assertEqual(r.payload['failure_code'],'BROWSER_SESSION_LOST')
 def test_browser_control_unavailable_queues_human(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:20:01+07:00','gateway':True,'ollama':True,'deepseek':'AUTHENTICATED','browserSession':'CONTROL_UNAVAILABLE'}); self.assertEqual(r.payload['failure_code'],'EXECUTOR_UNAVAILABLE')
 def test_browser_authenticated_no_alert(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:20:02+07:00','gateway':True,'ollama':True,'deepseek':'AUTHENTICATED','browserSession':'AUTHENTICATED'}); self.assertIsNone(r)
 def test_live_monitor_snapshot_no_false_alert(self):
  from pathlib import Path; import json
  snap=json.loads((Path.home()/'AppData'/'Local'/'CST'/'DeepSeek-Ollama-DEV'/'monitor-v1'/'latest.json').read_text(encoding='utf-8'))
  r=bridge.evaluate_monitor_snapshot(self.store,snap)
  if snap.get('gateway') is True and snap.get('ollama') is True and snap.get('deepseek')=='AUTHENTICATED' and snap.get('browserSession')=='AUTHENTICATED': self.assertIsNone(r)
  else: self.assertIsNotNone(r)
 def test_browser_login_lost_status_alerts(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:20:10+07:00','gateway':True,'ollama':True,'deepseek':'AUTHENTICATED','browserSession':'SESSION_LOST'}); self.assertEqual(r.payload['failure_code'],'BROWSER_SESSION_LOST')
 def test_browser_control_unavailable_alerts(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:20:11+07:00','gateway':True,'ollama':True,'deepseek':'AUTHENTICATED','browserSession':'CONTROL_UNAVAILABLE'}); self.assertEqual(r.payload['failure_code'],'EXECUTOR_UNAVAILABLE')
 def test_bad_snapshot_rejected(self):
  with self.assertRaises(sm.CheckpointCorrupt): bridge.evaluate_monitor_snapshot(self.store,[])
 def test_no_external_delivery(self):
  r=bridge.evaluate_monitor_snapshot(self.store,{'time':'2026-12-25T16:00:00+07:00','gateway':False,'ollama':True}); self.assertFalse(r.payload['delivery_performed'])
if __name__=='__main__': unittest.main()
