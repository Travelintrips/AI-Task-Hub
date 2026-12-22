"""Narrow offline transition tests, no Docker, socket, DB or GitHub."""
import importlib.util,pathlib,unittest,copy
s=importlib.util.spec_from_file_location('planner',pathlib.Path(__file__).with_name('hostinger-dev-compose.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class R11(unittest.TestCase):
 def setUp(self):
  self.target='a'*40
  st={**m.B00106_REFRESH_FIXED,'kind':m.B00106_CLICK_KIND, 'deployedSha':m.R11_OLD_DEPLOYED,'consentBaseSha':m.R11_PRIOR_RELEASE,
    'candidateSha':'48bc5c8ed817c1b44bf28226c0f99fedd574a093','mergeSha':'e73a7fbf70b2665aec46e914910b1cb88390a26f',
    'manifestSha256':'12dc8638b7e586793480a0f1a595bdd33fb15ae7ad83db009995d50f7441c513',
    'exclusionSha256':'34653c8fa9a8d723069474e88592082a6caff8504bbd562ac592d5ce8141369d',
    'reviewEvidenceSha256':'b'*64,'parentHistorySha256':'c'*64,'archiveHistorySha256':'d'*64,
    'predecessorAcceptanceSha256':'e'*64,'deadline':'2026-12-22T14:47:21.806Z'}
  self.spec={'consentPrNumber':549,'approvalHead':m.R11_HEAD,'statement':st}
  self.data={'b00106ConsumedContinuation':dict(m.R11_CONSUMED),'priorMergeSha':m.R11_PRIOR_RELEASE,'mergeSha':self.target,'b00106RefreshActivation':self.spec}
  self.before={**m.B00106_REFRESH_ON,**{k:'false' for k in m.JOB08_OFF},m.B00106_CLICK_FLAG:'true',m.B00106_SOURCE_MERGE:m.R11_PRIOR_RELEASE,
   m.B00106_REFRESH_CONSENT_PR:'549',m.B00106_REFRESH_CONSENT_HEAD:m.R11_HEAD,m.B00106_REFRESH_DEADLINE:st['deadline'],
   m.B00106_REFRESH_DEPLOYED_SHA:st['deployedSha'],m.B00106_REFRESH_CONSENT_BASE_SHA:st['consentBaseSha'],
   m.SOURCE:st['candidateSha'],m.REVIEW+'MERGE':st['mergeSha'],'B00106_SUCCESSOR_OTP_HTTP_ENABLED':'false'}
  self.after={**self.before,m.B00106_SOURCE_MERGE:self.target}
 def transition(self,before,after,old,cont):
  return m.b00106_refresh_transition(before,after,old,self.spec,m.R11_PRIOR_RELEASE,self.target,m.R11_PRIOR_RELEASE,continuation=cont)
 def test_exact_consumed_only(self):
  self.assertEqual(m.validate_r11_continuation(self.data),self.spec)
  self.assertIn(m.B00106_SOURCE_MERGE,self.transition(self.before,self.after,self.spec,m.R11_CONSUMED))
 def test_no_activation_after_off_no_changed_consent(self):
  for before,after,old,cont in [(self.before,self.after,None,m.R11_CONSUMED),({**self.before,'AI_TASK_DEV_B00106_EXECUTE':'false'},self.after,self.spec,m.R11_CONSUMED),
    (self.before,{**self.after,m.B00106_REFRESH_CONSENT_PR:'550'},self.spec,m.R11_CONSUMED),(self.before,self.after,self.spec,None)]:
   with self.assertRaises(m.Hold):self.transition(before,after,old,cont)
 def test_wrong_receipt_and_consent_rejected(self):
  for key in ['reservationReceiptId','reservationSha256','refreshProofSha256','journalSha256']:
   d=copy.deepcopy(self.data);d['b00106ConsumedContinuation'][key]='bad'
   with self.assertRaises(m.Hold):m.validate_r11_continuation(d)
  d=copy.deepcopy(self.data);d['b00106RefreshActivation']['consentPrNumber']=550
  with self.assertRaises(m.Hold):m.validate_r11_continuation(d)
 def test_reconciled_continuation_exact_prior_only(self):
  d=copy.deepcopy(self.data);d['b00106ConsumedContinuation']=dict(m.R11_RECONCILED);d['priorMergeSha']=m.R11_RECONCILED_RELEASE
  self.assertEqual(m.validate_r11_continuation(d),self.spec)
  before={**self.before,m.B00106_SOURCE_MERGE:m.R11_RECONCILED_RELEASE}
  self.assertIn(m.B00106_SOURCE_MERGE,m.b00106_refresh_transition(before,self.after,self.spec,self.spec,m.R11_RECONCILED_RELEASE,self.target,m.R11_RECONCILED_RELEASE,continuation=m.R11_RECONCILED))
  for change in [{'priorMergeSha':m.R11_PRIOR_RELEASE},{'b00106ConsumedContinuation':{**m.R11_RECONCILED,'journalSha256':m.R11_CONSUMED['journalSha256']}}]:
   with self.assertRaises(m.Hold):m.validate_r11_continuation({**d,**change})
  with self.assertRaises(m.Hold):m.b00106_refresh_transition({**before,'AI_TASK_DEV_B00106_EXECUTE':'false'},self.after,self.spec,self.spec,m.R11_RECONCILED_RELEASE,self.target,m.R11_RECONCILED_RELEASE,continuation=m.R11_RECONCILED)
if __name__=='__main__':unittest.main()
