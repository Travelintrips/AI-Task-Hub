import importlib.util, pathlib, unittest
p=pathlib.Path(__file__).with_name("hostinger-dev-compose.py")
s=importlib.util.spec_from_file_location("planner",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Proof(unittest.TestCase):
 def test_exact_optional_proof(self):
  spec={"jobId":"fd68867a-42c3-4e77-acc1-88ee5a684c36","coreReleaseSha":"b"*40,"deadline":"2026-12-21T10:30:00Z","githubOwnerProofSha256":"d"*64}
  e={k:"unused" for k in m.JOB08_KEYS}
  e.update(JOB08_DEV_ENABLED="true",JOB08_DEV_JOB_ID=spec["jobId"],JOB08_DEV_RELEASE_SHA="a"*40,JOB08_DEV_CORE_RELEASE_SHA=spec["coreReleaseSha"],JOB08_DEV_ACTIVATION_DEADLINE=spec["deadline"],JOB08_DEV_GITHUB_OWNER_PROOF_SHA256=spec["githubOwnerProofSha256"])
  e.update({k:"false" for k in m.JOB08_OFF})
  m.job08_env_binding(e,spec,"a"*40)
  for patch in ({m.JOB08_GITHUB_KEY:"e"*64},{"JOB08_UNKNOWN":"true"}):
   with self.assertRaises(m.Hold):m.job08_env_binding({**e,**patch},spec,"a"*40)
  with self.assertRaises(m.Hold):m.job08_env_binding(e,{k:v for k,v in spec.items() if k!="githubOwnerProofSha256"},"a"*40)
  with self.assertRaises(m.Hold):m.job08_env_binding(e,None,"a"*40)
if __name__=="__main__":unittest.main()
