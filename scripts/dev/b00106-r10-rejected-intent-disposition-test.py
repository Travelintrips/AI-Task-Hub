import datetime, importlib.util, json, pathlib, unittest
spec=importlib.util.spec_from_file_location('disposition',pathlib.Path(__file__).with_name('b00106-r10-rejected-intent-disposition.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class R10RejectedIntent(unittest.TestCase):
    def test_exact_rejected_bytes_and_no_fabricated_result(self):
        x={'version':1,'planHash':m.PLAN_HASH,'steps':{'reserve':{'intent':True,'inputHash':m.INPUT_HASH,'requestedAt':'2026-12-22T10:17:16.786Z','error':'B00106_SUCCESSOR_COORDINATOR_HTTP_409'}}}
        raw=(json.dumps(x,sort_keys=True,separators=(',',':'))+'\n').encode()
        self.assertEqual(m.validate_journal(raw),x)
        for bad in [raw+b' ',raw.replace(b'HTTP_409',b'HTTP_503'),raw.replace(b'HTTP_409',b'HTTP_201')]:
            with self.assertRaisesRegex(RuntimeError,'JOURNAL_HASH'):m.validate_journal(bad)
    def test_old_consent_must_be_exact_closed_and_unmerged(self):
        p={'number':546,'state':'closed','merged':False,'draft':False,'head':{'sha':m.OLD_HEAD,'repo':{'full_name':'Travelintrips/AI-Task-Hub'}},'base':{'ref':'develop','repo':{'full_name':'Travelintrips/AI-Task-Hub'}}}
        m.validate_closed(p)
        for change in [{'state':'open'},{'merged':True},{'number':547}]:
            with self.assertRaisesRegex(RuntimeError,'CONSENT_NOT_RETIRED'):m.validate_closed({**p,**change})
    def test_fresh_independent_absence_only(self):
        now=datetime.datetime.now(datetime.timezone.utc)
        p={'kind':'B00106_REPLACEMENT_BLOCKED_RESERVATION_CHECKPOINT_V1','environment':'CST-DEV','successorId':m.ID,'candidateSha':'48bc5c8ed817c1b44bf28226c0f99fedd574a093','manifestSha256':'d8b5f7dd7effd52a3fb58ea6fd21cd6f9965d38f8cf952ca715737a700e1cad7','dbObservedAt':now.isoformat()}
        p.update({k:True for k in ['rootCustodyVerified','historicalExclusionVerified','reviewVerified','independentDbAuthenticated','scopePolicyVerified','databaseFenceVerified','replacementAbsenceVerified']})
        p.update({k:False for k in ['grantsClaim','grantsExecution','grantsAck']})
        m.validate_absence(p,now)
        for change in [{'reservation':{}},{'replacementAbsenceVerified':False},{'grantsClaim':True},{'environment':'PROD'},{'manifestSha256':'a'*64}]:
            with self.assertRaisesRegex(RuntimeError,'ABSENCE'):m.validate_absence({**p,**change},now)
        with self.assertRaisesRegex(RuntimeError,'FRESHNESS'):m.validate_absence(p,now+datetime.timedelta(seconds=31))
if __name__=='__main__':unittest.main()
