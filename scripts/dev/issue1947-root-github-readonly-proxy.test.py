#!/usr/bin/env python3
"""CST Issue1947 fixed-route root GitHub proxy QA — all subprocesses mocked."""
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace
import unittest

ROOT = Path(__file__).resolve().parent
FILE = ROOT / "issue1947-root-github-readonly-proxy.py"
spec=importlib.util.spec_from_file_location("cst1947_root_proxy",FILE)
proxy=importlib.util.module_from_spec(spec)
spec.loader.exec_module(proxy)

def envelope(body,link=None,status=200):
    headers="HTTP/2.0 "+str(status)+" OK\ncontent-type: application/json\n"
    if link:headers+="link: "+link+"\n"
    return headers+"\n"+json.dumps(body)

class TestReadOnlyPinnedGithubProxy(unittest.TestCase):
    def test_only_fixed_get_paths_are_allowed(self):
        allow=[
            "/v1/pulls/1972",
            "/v1/rulesets/28858616",
            "/v1/pulls/1972/reviews?per_page=100",
            "/v1/commits/"+proxy.CORE_SHA+"/check-runs?per_page=100",
            "/v1/pulls/1972/files?per_page=10&page=1",
            "/v1/pulls/1972/files?per_page=10&page=10",
        ]
        for p in allow:
            with self.subTest(path=p):self.assertTrue(proxy.allowed(p))
        for p in [
            "/v1/pulls/1973","/v1/rulesets/28858617",
            "/v1/pulls/1972/files?per_page=10&page=11",
            "/v1/pulls/1972/files?per_page=100&page=1",
            "/v1/pulls/1972/files?per_page=10&page=1&secret=true",
            "/v1/../../user",
            "/v1/repos/other/owner",
            "/v1/pulls/1972?token=secret",
        ]:
            with self.subTest(path=p):self.assertFalse(proxy.allowed(p))

    def test_authenticated_root_ruleset_bypass_list_must_exist_and_be_empty(self):
        body,link=proxy.parse_github_response("/v1/rulesets/28858616",
            envelope({"id":28858616,"bypass_actors":[]}))
        self.assertIsNone(link)
        self.assertEqual(json.loads(body)["bypass_actors"],[])
        for bad in [
            {"id":28858616},
            {"id":28858617,"bypass_actors":[]},
            {"id":28858616,"bypass_actors":[{"actor_type":"User","actor_id":1}]},
        ]:
            with self.assertRaises(ValueError):
                proxy.parse_github_response("/v1/rulesets/28858616",envelope(bad))

    def test_pagination_link_is_forwarded_without_trusting_its_destination(self):
        h='<https://api.github.com/repos/Travelintrips/Core-AI-Foundation/pulls/1972/files?per_page=10&page=2>; rel="next"'
        body,link=proxy.parse_github_response(
            "/v1/pulls/1972/files?per_page=10&page=1",
            envelope([{"filename":"a"}],link=h)
        )
        self.assertEqual(link,h)
        self.assertIsInstance(json.loads(body),list)

    def test_root_gh_executes_only_fixed_api_get_without_shell_or_user_input(self):
        seen=[]
        def fake_runner(args,**kw):
            seen.append((args,kw))
            return SimpleNamespace(returncode=0,stdout=envelope(
                {"id":28858616,"bypass_actors":[]}),stderr="")
        body,link=proxy.fixed_read("/v1/rulesets/28858616",runner=fake_runner)
        self.assertEqual(json.loads(body)["id"],28858616)
        self.assertEqual(len(seen),1)
        args,kw=seen[0]
        self.assertEqual(args,[
            "gh","api","-i","repos/Travelintrips/Core-AI-Foundation/rulesets/28858616"
        ])
        self.assertNotIn("shell",kw)
        self.assertEqual(kw["timeout"],12)
        self.assertTrue(kw["capture_output"])
        with self.assertRaises(ValueError):
            proxy.fixed_read("/v1/repos/other",runner=fake_runner)
        self.assertEqual(len(seen),1)

    def test_fail_closed_on_non_200_invalid_json_and_missing_headers(self):
        for output in [
            envelope({},status=403),
            "HTTP/2.0 200 OK\ncontent-type: text/plain\n\n{}",
            "HTTP/2.0 200 OK\ncontent-type: application/json\n\nnot-json",
            "{}",
        ]:
            with self.assertRaises(ValueError):
                proxy.parse_github_response("/v1/pulls/1972",output)

    def test_root_process_never_returns_host_token_or_shell_control(self):
        script=FILE.read_text()
        self.assertIn('socket.SO_PEERCRED',script)
        self.assertIn('uid not in (0, 1000)',script)
        self.assertIn('self.error(405)',script)
        self.assertNotIn('shell=True',script)
        self.assertNotIn('GH_TOKEN=',script)
        self.assertNotIn('Authorization',script)

if __name__=="__main__":
    unittest.main()
