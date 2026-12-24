"""New G3 runtime planner tests, pure synthetic; no Docker, GitHub or DB."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch
spec = importlib.util.spec_from_file_location("planner",Path(__file__).with_name("hostinger-dev-compose.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
HEAD,MERGE,PRIOR,CONSENT="a"*40,"b"*40,"c"*40,"d"*40
RELEASE={"prNumber":560,"candidateSha":HEAD,"mergeSha":MERGE,"priorMergeSha":PRIOR}
CONFIG={"releaseId":"g3-test","sourceCommit":HEAD,"provider":"openai","model":"qa-model","node":r"C:\qa\node.exe"}
MANIFEST={"kind":"B00106_GENERATION3_AUTHORIZATION_MANIFEST_V3","configSha256":m.canonical_digest(CONFIG),
          **dict.fromkeys(("globalWorkers","productionChanges","grantsReservation","grantsClaim","grantsExecution","grantsResult","grantsAck"),False)}
ST={"kind":"CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3","generation":3,"environment":"CST-DEV",
    "replacementJobId":"dd5bcc43-1613-4a6d-96af-26b0cd7c6f92","priorDispositionEventId":"00ee14a0-2cf8-46fa-bc70-41765e5e1708",
    "priorDispositionSha256":"dee83a2f568a9c8bec86fcaa7195afb9843fb38ba1d45b12836653256d88fd83",
    "priorR11LedgerSha256":"87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe",
    "candidateSha":HEAD,"mergeSha":MERGE,"deployedSha":PRIOR,"consentBaseSha":MERGE,"deadline":"2026-12-22T23:00:00.000Z",
    "manifestSha256":m.canonical_digest(MANIFEST),"globalWorkers":False,"productionChanges":False}
ACTIVE={"kind":"CST_DEV_B00106_GENERATION3_RUNTIME_V1","consentPrNumber":562,"approvalHead":CONSENT,
        "statement":ST,"manifest":MANIFEST,"config":CONFIG}
BASE={**dict.fromkeys(m.HOLD_OFF|m.JOB08_OFF,"false"),m.HOLD_MARKER:"true",m.B00106_CLICK_FLAG:"false",
      "APP_ENV":"development","NODE_ENV":"development","PUBLIC_APP_BASE_URL":"https://dev-ai-task.cstlogistic.co.id","RUN_STARTUP_MIGRATIONS":"false"}
PARAMS={"RUNTIME_REVIEW_PR":"560","RUNTIME_REVIEW_HEAD":HEAD,"RUNTIME_REVIEW_MERGE":MERGE,"CONSENT_PR":"562",
        "CONSENT_HEAD":CONSENT,"CONSENT_BASE_SHA":MERGE,"CONSENT_DEPLOYED_SHA":PRIOR,"CONSENT_DEADLINE":ST["deadline"],
        "RELEASE_ID":CONFIG["releaseId"],"OPENAI_MODEL":CONFIG["model"],"NODE_BIN":CONFIG["node"]}
TARGET={**BASE,**dict.fromkeys(m.G3_OBSERVER_OFF-m.G3_RUNTIME_ON,"false"),**dict.fromkeys(m.G3_RUNTIME_ON,"true"),m.G3_OBSERVER_FLAG:"false",
        **{"B00106_GENERATION3_"+k:v for k,v in PARAMS.items()}}
class RuntimePlanner(unittest.TestCase):
    def test_renewal_manifest_only_forward_exact_scope_and_no_reservation(self):
        prior=m.G3_REPAIR_PRIOR
        old_consent="12a1e2a2d831e912271347c1e8f37ae162505338"
        original_deadline="2026-12-23T12:59:24.771Z"
        cfg={**CONFIG,"sourceCommit":prior["candidateSha"]}
        historical={**ACTIVE,"consentPrNumber":570,"approvalHead":old_consent,"config":cfg,
          "statement":{**ST,"candidateSha":prior["candidateSha"],"mergeSha":prior["mergeSha"],
            "consentBaseSha":prior["mergeSha"],"deployedSha":prior["priorMergeSha"],"deadline":original_deadline}}
        release={"prNumber":575,"candidateSha":"a"*40,"mergeSha":"b"*40,
          "priorMergeSha":m.G3_CONTINUATION_PRIOR["mergeSha"],"b00106Generation3Runtime":historical}
        statement={"kind":"CST_DEV_B00106_G3_CONTINUATION_RENEWAL_V1","environment":"CST-DEV",
          "successorId":"dd5bcc43-1613-4a6d-96af-26b0cd7c6f92","reservationReceiptId":m.G3_REPAIR["reservationReceiptId"],
          "reservationSha256":m.G3_REPAIR["reservationSha256"],"originalConsentPr":570,"originalConsentHead":old_consent,
          "originalDeadline":original_deadline,"originalContinuationPr":574,"originalContinuationMerge":m.G3_CONTINUATION_PRIOR["mergeSha"],
          "originalContinuationScopeSha256":"6cc8ff002e5da1f10808eced0ccbc50de0dd671cbea7b7d91b00b2491df09773",
          "reviewedReleasePr":575,"reviewedReleaseHead":release["candidateSha"],"reviewedReleaseMerge":release["mergeSha"],
          "deadline":"2026-12-23T16:00:00.000Z","maxAdditionalReservations":0,"maxNoEffectContinuations":1,
          "globalWorkers":False,"productionChanges":False}
        renewal={"kind":"CST_DEV_B00106_G3_CONTINUATION_RENEWAL_MANIFEST_V1","consentPrNumber":576,
                 "approvalHead":"c"*40,"statement":statement}
        release[m.G3_RENEWAL_FIELD]=renewal
        # The historical manifest is verified by the existing prior validator.
        # Isolate this new contract without inventing historical authorization bytes.
        with patch.object(m,"validate_g3_repair_release",return_value=historical):
            self.assertEqual(m.validate_g3_renewal_release(release),historical)
            for k,v in (("maxAdditionalReservations",1),("globalWorkers",True),("productionChanges",True),
                        ("originalDeadline",statement["deadline"]),("reviewedReleaseMerge","f"*40)):
                with self.subTest(k=k),self.assertRaises(m.Hold):
                    m.validate_g3_renewal_release({**release,m.G3_RENEWAL_FIELD:{**renewal,"statement":{**statement,k:v}}})
            pins=m.g3_renewal_env_pins(release)
            target={**TARGET,**pins,m.G3_RESERVE_FLAG:"false",
              "B00106_GENERATION3_REPAIR_REVIEW_PR":"572",
              "B00106_GENERATION3_REPAIR_REVIEW_HEAD":m.G3_REVIEWED_REPAIR["candidateSha"],
              "B00106_GENERATION3_REPAIR_REVIEW_MERGE":m.G3_REVIEWED_REPAIR["mergeSha"],
              **{"B00106_GENERATION3_"+k:v for k,v in {
                "RUNTIME_REVIEW_PR":"569","RUNTIME_REVIEW_HEAD":prior["candidateSha"],"RUNTIME_REVIEW_MERGE":prior["mergeSha"],
                "CONSENT_PR":"570","CONSENT_HEAD":old_consent,"CONSENT_BASE_SHA":prior["mergeSha"],
                "CONSENT_DEPLOYED_SHA":prior["priorMergeSha"],"CONSENT_DEADLINE":original_deadline}.items()}}
            m.g3_runtime_env(target,historical,release)
            for k in pins:
                with self.subTest(k=k),self.assertRaises(m.Hold): m.g3_runtime_env({**target,k:"wrong"},historical,release)
            with self.assertRaises(m.Hold):m.g3_runtime_env({**target,m.G3_RESERVE_FLAG:"true"},historical,release)
            with self.assertRaises(m.Hold):m.g3_runtime_env({**target,m.G3_RENEWAL_PREFIX+"HANDOFF_SHA256":"a"*64},historical,release)
            old=m.G3_CONTINUATION_PRIOR
            delta=m.g3_lane_transition(BASE,target,None,None,None,historical,old,release,old["mergeSha"],release["mergeSha"])
            self.assertEqual(delta,m.G3_RENEWAL_KEYS)
            m.validate_hold_env(BASE,target,g3_delta=delta)
            with self.assertRaises(m.Hold): m.validate_hold_env(BASE,{**target,m.G3_RESERVE_FLAG:"true"},g3_delta=delta)
            with self.assertRaises(m.Hold):m.g3_lane_transition(BASE,target,None,None,None,historical,old,release,release["mergeSha"],release["mergeSha"])
            self.assertEqual(m.g3_lane_transition(target,BASE,None,None,historical,None,release,{},release["mergeSha"],"f"*40),delta)
            previous={**release,"candidateSha":"e7425dea8a04639eb309b60576b4da6b0001dba1","mergeSha":m.G3_TRANSPORT_RECOVERY_BASE,
                 m.G3_RENEWAL_FIELD:{**renewal,"approvalHead":"5e1857d429443054756a1f0af9260e0f3b4cf477",
                 "statement":{**statement,"reviewedReleaseHead":"e7425dea8a04639eb309b60576b4da6b0001dba1","reviewedReleaseMerge":m.G3_TRANSPORT_RECOVERY_BASE}}}
            previous_target={**target,**m.g3_renewal_env_pins(previous)}
            recovery={**release,"prNumber":577,"candidateSha":"d"*40,"mergeSha":"e"*40,"priorMergeSha":m.G3_TRANSPORT_RECOVERY_BASE}
            recovery[m.G3_RENEWAL_FIELD]={**renewal,"consentPrNumber":578,"statement":{**statement,"reviewedReleasePr":577,
                "reviewedReleaseHead":recovery["candidateSha"],"reviewedReleaseMerge":recovery["mergeSha"],
                "transportRecovery":m.G3_TRANSPORT_RECOVERY_SCOPE}}
            self.assertEqual(m.validate_g3_renewal_release(recovery),historical)
            def bound(number,head,merge,prior,consent,approval):
                return {**recovery,"prNumber":number,"candidateSha":head,"mergeSha":merge,"priorMergeSha":prior,
                    m.G3_RENEWAL_FIELD:{**renewal,"consentPrNumber":consent,"approvalHead":approval,
                    "statement":{**recovery[m.G3_RENEWAL_FIELD]["statement"],"reviewedReleasePr":number,
                    "reviewedReleaseHead":head,"reviewedReleaseMerge":merge,"deadline":"2026-12-24T09:26:00.000Z"}}}
            live=bound(577,m.G3_RUNNING_HEAD,m.G3_RUNNING_MERGE,m.G3_TRANSPORT_RECOVERY_BASE,579,m.G3_RUNNING_APPROVAL)
            nxt=bound(582,"d"*40,"e"*40,m.G3_RUNNING_MERGE,583,"c"*40)
            def transition(old,new):
                return m.g3_lane_transition({**target,**m.g3_renewal_env_pins(old)},{**target,**m.g3_renewal_env_pins(new)},
                    None,None,historical,historical,old,new,old["mergeSha"],new["mergeSha"])
            self.assertEqual(transition(live,nxt),m.G3_RENEWAL_KEYS)
            fixed=bound(584,"d"*40,"e"*40,m.G3_RUNNING_MERGE,585,"c"*40)
            self.assertEqual(transition(live,fixed),m.G3_RENEWAL_KEYS)
            with self.assertRaises(m.Hold):transition(live,{**fixed,"priorMergeSha":m.G3_FORWARD_BASES[584]})
            with self.assertRaises(m.Hold):transition(recovery,nxt)
            with self.assertRaises(m.Hold):transition(live,{**nxt,"priorMergeSha":m.G3_FORWARD_BASE})
            with self.assertRaises(m.Hold):transition(live,bound(582,"d"*40,"e"*40,m.G3_RUNNING_MERGE,583,m.G3_RUNNING_APPROVAL))
            actual=bound(586,"d"*40,"e"*40,m.G3_TRANSPORT_RECOVERY_BASE,587,"c"*40)
            self.assertEqual(transition(previous,actual),m.G3_RENEWAL_KEYS)
            with self.assertRaises(m.Hold):transition(live,actual)
            with self.assertRaises(m.Hold):transition(previous,{**actual,"priorMergeSha":m.G3_FORWARD_BASES[586]})
            with self.assertRaises(m.Hold):transition(previous,bound(586,"d"*40,"e"*40,m.G3_TRANSPORT_RECOVERY_BASE,585,"c"*40))
            recovery_target={**target,**m.g3_renewal_env_pins(recovery)}
            m.g3_runtime_env(recovery_target,historical,recovery)
            self.assertEqual(m.g3_lane_transition(previous_target,recovery_target,None,None,historical,historical,previous,recovery,
                  previous["mergeSha"],recovery["mergeSha"]),m.G3_RENEWAL_KEYS)
            for operation in (
                lambda: m.validate_g3_renewal_release({**recovery,m.G3_RENEWAL_FIELD:{**recovery[m.G3_RENEWAL_FIELD],"statement":statement}}),
                lambda: m.g3_lane_transition(previous_target,recovery_target,None,None,historical,historical,{**previous,"prNumber":574},recovery,previous["mergeSha"],recovery["mergeSha"]),
                lambda: m.g3_lane_transition(previous_target,recovery_target,None,None,None,historical,previous,recovery,previous["mergeSha"],recovery["mergeSha"])):
                with self.assertRaises(m.Hold): operation()
            # New renewal verifier, not the expired consent verifier.
            with patch.object(m,"verify_g3_renewal_review") as verify:
                m.verify_g3_runtime_review(release)
                verify.assert_called_once_with(release)
    def test_renewal_pins_never_inherit_old_runtime_or_hold_manifest(self):
        for suffix in ("RELEASE_PR","RELEASE_HEAD","RELEASE_MERGE","CONSENT_PR","CONSENT_HEAD","DEADLINE","HANDOFF_SHA256"):
            key=m.G3_RENEWAL_PREFIX+suffix
            with self.subTest(key=key):
                for settings,active in ((BASE,None),(TARGET,ACTIVE)):
                    with self.assertRaisesRegex(m.Hold,"G3_RENEWAL_MANIFEST_REQUIRED"):
                        m.g3_runtime_env({**settings,key:"synthetic"},active,RELEASE)
    def test_new_lane_forward_current_and_disable(self):
        def tr(before,after,old,new,running,expected):
            return m.g3_lane_transition(before,after,None,None,old,new,RELEASE,RELEASE,running,expected)
        delta=tr(BASE,TARGET,None,ACTIVE,PRIOR,MERGE)
        self.assertEqual(delta,m.G3_RUNTIME_KEYS)
        m.validate_hold_env(BASE,TARGET,g3_delta=delta)
        self.assertEqual(tr(TARGET,TARGET,ACTIVE,ACTIVE,MERGE,MERGE),delta)
        self.assertEqual(tr(TARGET,BASE,ACTIVE,None,MERGE,PRIOR),delta)
        m.validate_hold_env(TARGET,BASE,g3_delta=delta)
        with self.assertRaises(m.Hold):tr(BASE,TARGET,None,ACTIVE,MERGE,MERGE)
        with self.assertRaises(m.Hold):tr(TARGET,TARGET,ACTIVE,ACTIVE,PRIOR,MERGE)
    def test_unapproved_and_mixed_legacy_flags_deny(self):
        with self.assertRaises(m.Hold):m.g3_runtime_env(TARGET,None,RELEASE)
        for key in m.G3_RUNTIME_ON | m.G3_RUNTIME_PINS:
            with self.subTest(key=key),self.assertRaises(m.Hold):
                m.g3_runtime_env({**TARGET,key:"wrong"},ACTIVE,RELEASE)
        for key in ("AI_DISPATCHER_ENABLED","B00106_REPLACEMENT_RUNTIME_ENABLED",m.G3_OBSERVER_FLAG):
            with self.subTest(key=key),self.assertRaises(m.Hold):
                m.g3_runtime_env({**TARGET,key:"true"},ACTIVE,RELEASE)
        with self.assertRaises(m.Hold):m.validate_hold_env(BASE,TARGET)
        with self.assertRaises(m.Hold):m.validate_hold_env(BASE,TARGET,job08_delta={"JOB08_DEV_ENABLED"},g3_delta=m.G3_RUNTIME_KEYS)
    def test_r11_off_flags_required_and_legacy_retirement_only(self):
        flags=m.G3_OBSERVER_OFF-m.G3_RUNTIME_ON
        self.assertEqual(flags,{"B00106_R11_ADMIN_ENABLED","B00106_R11_ADMIN_APPLY_ENABLED"})
        for key in flags:
            missing={k:v for k,v in TARGET.items() if k!=key}
            with self.subTest(key=key,case="missing"),self.assertRaises(m.Hold):
                m.g3_runtime_env(missing,ACTIVE,RELEASE)
            with self.subTest(key=key,case="forward"),self.assertRaises(m.Hold):
                m.g3_lane_transition(BASE,missing,None,None,None,ACTIVE,RELEASE,RELEASE,PRIOR,MERGE)
            with self.subTest(key=key,case="current"),self.assertRaises(m.Hold):
                m.g3_lane_transition(missing,missing,None,None,ACTIVE,ACTIVE,RELEASE,RELEASE,MERGE,MERGE)
            for value in ("","true","False"):
                with self.subTest(key=key,value=value),self.assertRaises(m.Hold):
                    m.g3_runtime_env({**TARGET,key:value},ACTIVE,RELEASE)
            with self.subTest(key=key,case="active-retirement"),self.assertRaises(m.Hold):
                m.g3_lane_transition({**TARGET,key:"true"},BASE,None,None,ACTIVE,None,RELEASE,RELEASE,MERGE,PRIOR)
        legacy={k:v for k,v in TARGET.items() if k not in flags}
        self.assertEqual(m.g3_lane_transition(legacy,BASE,None,None,ACTIVE,None,RELEASE,RELEASE,MERGE,PRIOR),m.G3_RUNTIME_KEYS)
        m.validate_hold_env(legacy,BASE,g3_delta=m.G3_RUNTIME_KEYS)
        with self.assertRaises(m.Hold):
            m.g3_lane_transition(legacy,BASE,None,None,ACTIVE,None,RELEASE,RELEASE,MERGE,MERGE)
    def test_manifest_binding_rejects_mutated_scope(self):
        for k,v in (("replacementJobId","other"),("globalWorkers",True),("priorDispositionSha256","f"*64),("consentBaseSha",PRIOR),("manifestSha256","f"*64)):
            with self.subTest(key=k),self.assertRaises(m.Hold):
                m.validate_g3_runtime_manifest({**ACTIVE,"statement":{**ST,k:v}},RELEASE)
        with self.assertRaises(m.Hold):
            m.validate_g3_runtime_manifest({**ACTIVE,"config":{**CONFIG,"model":"other"}},RELEASE)
    def test_consumed_repair_is_exact_forward_only_and_never_new_activation(self):
        repair={**RELEASE,"prNumber":m.G3_REPAIR_PR,"candidateSha":"e"*40,"mergeSha":"f"*40,
                "priorMergeSha":m.G3_REPAIR_PRIOR["mergeSha"],"b00106Generation3ConsumedRepair":m.G3_REPAIR,
                "b00106Generation3Runtime":ACTIVE}
        for changed in ({**repair,"prNumber":571},{**repair,"priorMergeSha":PRIOR},
                        {**repair,"b00106Generation3ConsumedRepair":{**m.G3_REPAIR,"reservationSha256":"0"*64}}):
            with self.assertRaises(m.Hold):m.validate_g3_repair_release(changed)
        # Isolate the transition check from the already-tested exact manifest
        # validator. Synthetic spec is not an authenticated recovery receipt.
        with patch.object(m,"g3_runtime_env"),patch.object(m,"validate_g3_repair_release",return_value=ACTIVE):
            prior=m.G3_REPAIR_PRIOR["mergeSha"]
            self.assertEqual(m.g3_lane_transition(TARGET,TARGET,None,None,ACTIVE,ACTIVE,m.G3_REPAIR_PRIOR,repair,prior,repair["mergeSha"]),m.G3_RUNTIME_KEYS)
            for before,old,running in ((TARGET,None,prior),(TARGET,ACTIVE,PRIOR),({**TARGET,"B00106_GENERATION3_RUNTIME_ENABLED":"false"},ACTIVE,prior)):
                with self.assertRaises(m.Hold):m.g3_lane_transition(before,TARGET,None,None,old,ACTIVE,m.G3_REPAIR_PRIOR,repair,running,repair["mergeSha"])
    def test_followup_exact_two_reviewed_merge_parents(self):
        release={"mergeSha":"f"*40,"candidateSha":"e"*40}
        first=[m.G3_REPAIR_PRIOR["mergeSha"],m.G3_INITIAL_REPAIR["candidateSha"]]
        second=[m.G3_INITIAL_REPAIR["mergeSha"],release["candidateSha"]]
        for left,right,ok in ((first,second,True),(first,[m.G3_REPAIR_PRIOR["mergeSha"],release["candidateSha"]],False),
                              (first,second+["a"*40],False),([first[0],"a"*40],second,False)):
            with patch.object(m,"output",side_effect=[(" ".join(left)+"\n").encode(),(" ".join(right)+"\n").encode()]):
                if ok:m.verify_g3_repair_git_chain(release)
                else:
                    with self.assertRaises(m.Hold):m.verify_g3_repair_git_chain(release)
if __name__=="__main__":unittest.main(verbosity=2)
