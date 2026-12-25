import importlib.util, pathlib, tempfile, shutil, unittest, sys
BASE=pathlib.Path(__file__).parent
spec=importlib.util.spec_from_file_location('checkpoint_store',BASE/'checkpoint_store.py')
storemod=importlib.util.module_from_spec(spec); sys.modules[spec.name]=storemod; spec.loader.exec_module(storemod)
spec2=importlib.util.spec_from_file_location('human_notification',BASE/'human_notification.py')
notify=importlib.util.module_from_spec(spec2); sys.modules[spec2.name]=notify; spec2.loader.exec_module(notify)
class TestHumanNotificationOutbox(unittest.TestCase):
 def setUp(self): self.root=tempfile.mkdtemp(prefix='ds_pchp004_stage7_'); self.store=storemod.CheckpointStore(self.root)
 def tearDown(self): shutil.rmtree(self.root,ignore_errors=True)
 def queue(self,**kw):
  args=dict(event_id='evt-001',job_id='SYN-JOB-001',failure_code='EXECUTOR_UNAVAILABLE',summary='Local executor unavailable',next_action='Human checks Ollama and resumes after approval',created_at_ts=1000.0)
  args.update(kw); return notify.queue_human_alert(self.store,**args)
 def test_failure_queues_human_review(self):
  r=self.queue(); self.assertEqual(r.payload['delivery_status'],'PENDING_HUMAN_REVIEW'); self.assertFalse(r.payload['delivery_performed']); self.assertEqual(r.payload['recipient_group'],'HUMAN_OPERATOR')
 def test_duplicate_event_is_idempotent(self):
  a=self.queue(); b=self.queue(); self.assertEqual(a.record_hash,b.record_hash); self.assertEqual(len(self.store.load_records('human-alert-evt-001')),1)
 def test_changed_duplicate_event_rejected(self):
  self.queue()
  with self.assertRaises(storemod.CheckpointDuplicate): self.queue(summary='different failure summary')
 def test_unallowlisted_failure_rejected(self):
  with self.assertRaises(storemod.CheckpointCorrupt): self.queue(failure_code='UNKNOWN')
 def test_empty_next_action_rejected(self):
  with self.assertRaises(storemod.CheckpointCorrupt): self.queue(next_action=' ')
 def test_secret_fields_not_persisted(self):
  r=self.queue(summary='Executor failed; token=[REDACTED]'); self.assertEqual(set(r.payload),{'event_id','source_job_id','failure_code','summary','next_action','recipient_group','delivery_status','delivery_performed'})
 def test_no_delivery_side_effect(self):
  self.queue(); self.assertFalse(any(k in self.store.inspect_checkpoint('human-alert-evt-001').payload for k in ('sent_at','provider_message_id')))
 def test_secret_like_content_rejected(self):
  with self.assertRaises(storemod.CheckpointCorrupt): self.queue(summary='api_key=abcd1234secretvalue')
if __name__=='__main__': unittest.main()
