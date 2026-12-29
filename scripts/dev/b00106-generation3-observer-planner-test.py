"""Focused new read-only G3 planner transitions, no Docker/network/DB."""
import importlib.util
from pathlib import Path
import unittest
spec = importlib.util.spec_from_file_location("planner", Path(__file__).with_name("hostinger-dev-compose.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
HEAD, MERGE, PRIOR = "a"*40, "b"*40, "c"*40
MANIFEST = {"prNumber": 555, "candidateSha": HEAD, "mergeSha": MERGE}
OBS = {"kind": "CST_DEV_B00106_GENERATION3_OBSERVE_ONLY_V1", "candidateSha": HEAD, "mergeSha": MERGE,
       **dict.fromkeys(("grantsReservation","grantsClaim","grantsExecution","grantsResult","grantsAck"), False)}
BASE = {**dict.fromkeys(m.HOLD_OFF | m.JOB08_OFF, "false"), m.B00106_CLICK_FLAG: "false",
        m.HOLD_MARKER: "true", "APP_ENV": "development", "NODE_ENV": "development",
        "PUBLIC_APP_BASE_URL": "https://dev-ai-task.cstlogistic.co.id", "RUN_STARTUP_MIGRATIONS": "false",
        m.REVIEW+"PR": "554", m.REVIEW+"HEAD": PRIOR, m.REVIEW+"MERGE": PRIOR}
OBS_ENV = {**BASE, **dict.fromkeys(m.G3_OBSERVER_OFF, "false"), m.G3_OBSERVER_FLAG: "true",
           "B00106_GENERATION3_REVIEW_PR": "555", "B00106_GENERATION3_REVIEW_HEAD": HEAD,
           "B00106_GENERATION3_REVIEW_MERGE": MERGE}
class TestG3Observer(unittest.TestCase):
    def test_exact_manifest_and_pin(self):
        m.validate_g3_observer_manifest(OBS, MANIFEST)
        for k,v in (("grantsReservation",True),("grantsAck",True),("candidateSha",PRIOR),
                    ("mergeSha",PRIOR),("kind","other"),("candidateSha",None)):
            with self.subTest(k=k,v=v), self.assertRaises(m.Hold):
                m.validate_g3_observer_manifest({**OBS,k:v},MANIFEST)
        with self.assertRaises(m.Hold):
            m.validate_g3_observer_manifest(OBS,{**MANIFEST,"prNumber":549})
    def test_forward_current_disable_only(self):
        delta=m.g3_observer_transition(BASE,OBS_ENV,None,OBS,PRIOR,MERGE)
        self.assertEqual(delta,m.G3_OBSERVER_KEYS)
        m.validate_hold_env(BASE,OBS_ENV,g3_delta=delta)
        self.assertEqual(m.g3_observer_transition(OBS_ENV,OBS_ENV,OBS,OBS,MERGE,MERGE),delta)
        self.assertEqual(m.g3_observer_transition(OBS_ENV,BASE,OBS,None,MERGE,PRIOR),delta)
        m.validate_hold_env(OBS_ENV,BASE,g3_delta=delta)
        with self.assertRaises(m.Hold):
            m.g3_observer_transition(BASE,OBS_ENV,None,OBS,MERGE,MERGE)
        with self.assertRaises(m.Hold):
            m.g3_observer_transition(OBS_ENV,OBS_ENV,OBS,OBS,PRIOR,MERGE)
    def test_unapproved_execution_and_legacy_drift(self):
        with self.assertRaises(m.Hold):
            m.g3_observer_transition(BASE,OBS_ENV,None,None,PRIOR,MERGE)
        with self.assertRaises(m.Hold):
            m.validate_hold_env(BASE,OBS_ENV)
        for k in ("B00106_GENERATION3_RUNTIME_ENABLED","B00106_R11_ADMIN_APPLY_ENABLED",
                  "AI_TASK_DEV_B00106_EXECUTE","AI_DISPATCHER_ENABLED",m.B00106_CLICK_FLAG):
            with self.subTest(k=k),self.assertRaises(m.Hold):
                m.g3_observer_transition(BASE,{**OBS_ENV,k:"true"},None,OBS,PRIOR,MERGE)
        delta=m.g3_observer_transition(BASE,OBS_ENV,None,OBS,PRIOR,MERGE)
        with self.assertRaises(m.Hold):
            m.validate_hold_env(BASE,{**OBS_ENV,m.REVIEW+"HEAD":HEAD},g3_delta=delta)
        with self.assertRaises(m.Hold):
            m.validate_hold_env(BASE,OBS_ENV,job08_delta={"JOB08_DEV_ENABLED"},g3_delta=delta)
if __name__ == "__main__":
    unittest.main(verbosity=2)
