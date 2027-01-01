import importlib.util,pathlib,unittest,socket,os,io,json,struct,tempfile,types,subprocess
from unittest import mock
p=pathlib.Path(__file__).with_name("rpc-server.py");s=importlib.util.spec_from_file_location("rpc",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class T(unittest.TestCase):
 def test_process_does_not_dump_even_if_swap_checkpoint_denies(self):
  code="""import ctypes,importlib.util,sys
p=sys.argv[1]
s=importlib.util.spec_from_file_location('rpc_guard_test',p)
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
try: m.assert_process_containment()
except (ValueError,OSError): pass
assert ctypes.CDLL(None).prctl(3,0,0,0,0)==0
"""
  result=subprocess.run([os.sys.executable,"-B","-c",code,str(p)],capture_output=True)
  self.assertEqual(result.returncode,0,result.stderr)
 def test_process_containment_denies_swap_or_bad_cgroup(self):
  for cg,swap,current in [("0::/system.slice/test.service\n","max\n","0\n"),
                          ("0::/system.slice/test.service\n","0\n","1\n"),
                          ("0::/../escape\n","0\n","0\n")]:
   # Mock metadata only; the real process test above verifies the kernel call.
   with mock.patch.object(m.ctypes,"CDLL") as lib,mock.patch("builtins.open",side_effect=[io.StringIO(cg),io.StringIO(swap),io.StringIO(current)]):
    lib.return_value.prctl.return_value=0
    with self.assertRaises(ValueError): m.assert_process_containment()
 def test_role_operations(self):
  for role,op,payload in [("writer","record",[1,2,3,4,5]),("owner","sign",{"claims":{}}),("issuer","sign",{"envelope":{}}),("grant","issue",{"envelope":{}})]:
   self.assertEqual(m.validate(role,{"operation":op,"payload":payload})["operation"],op)
 def test_cross_role_denied(self):
  for role in m.ROLES:
   with self.assertRaises(ValueError):m.validate(role,{"operation":"sql","payload":[]})
 def test_extra_fields_denied(self):
  with self.assertRaises(ValueError):m.validate("writer",{"operation":"record","payload":[1,2,3,4,5],"sql":"select"})
 def test_stalled_frame_and_next_frame(self):
  a,b=socket.socketpair()
  with a,b:
   b.sendall(b"{")
   with self.assertRaises(TimeoutError):m.read_frame(a,.05)
  a,b=socket.socketpair()
  with a,b:
   b.sendall(b"{}\n")
   self.assertEqual(m.read_frame(a,.2),b"{}\n")
 def policy(self):
  return {"uids":[os.getuid() or 1000],"gid":os.getgid() or 1000,"cgroup":"/system.slice/docker-"+"a"*64+".scope"}
 def test_policy_exact_and_fail_closed(self):
  p=self.policy()
  self.assertEqual(m.validate_policy(p),p)
  for bad in [{"uids":[1000]},dict(p,uids=[0]),dict(p,uids=[True]),dict(p,uids=[1000,1001]),dict(p,gid=0),dict(p,cgroup="/"),dict(p,cgroup=p["cgroup"]+"/child"),dict(p,cgroup="REPLACE_WITH_VERIFIED_EXACT_DOCKER_SCOPE")]:
   with self.subTest(bad=bad),self.assertRaises(ValueError):m.validate_policy(bad)
 def test_duplicate_policy_key(self):
  with self.assertRaises(ValueError):json.loads('{"uids":[1000],"uids":[1001]}',object_pairs_hook=m.unique_object)
 def test_symlink_policy_denied(self):
  with tempfile.TemporaryDirectory() as root:
   p=pathlib.Path(root)/"policy";p.write_text(json.dumps(self.policy()))
   link=p.with_name("link");link.symlink_to(p)
   with self.assertRaises(OSError):m.load_policy(link)
 def test_group_mismatch_denied_before_pidfd(self):
  c=mock.Mock()
  c.getsockopt.return_value=struct.pack("3i",123,1000,1001)
  p=dict(self.policy(),uids=[1000],gid=1000)
  with self.assertRaisesRegex(ValueError,"PEER_CREDENTIAL"):m.authenticate_peer(c,p)
  self.assertEqual(c.getsockopt.call_count,1)
 def test_unsupported_pidfd_fail_closed(self):
  c=mock.Mock()
  c.getsockopt.side_effect=[struct.pack("3i",123,1000,1000),OSError("ENOPROTOOPT")]
  with self.assertRaises(OSError):m.authenticate_peer(c,dict(self.policy(),uids=[1000],gid=1000))
 def test_cgroup_exact_with_stable_pidfd(self):
  p=self.policy()
  with mock.patch.object(m,"peer_pid_live") as live,mock.patch("builtins.open",return_value=io.StringIO("0::"+p["cgroup"]+"\n")):
   m.verify_peer(42,123,p)
   self.assertEqual(live.call_count,2)
  for cg in [p["cgroup"]+"/child",p["cgroup"]+"-suffix","/system.slice/host.service"]:
   with mock.patch.object(m,"peer_pid_live"),mock.patch("builtins.open",return_value=io.StringIO("0::"+cg+"\n")),self.assertRaisesRegex(ValueError,"PEER_CGROUP"):
    m.verify_peer(42,123,p)
 def test_pidfd_closed_on_failure(self):
  c=mock.Mock();c.getsockopt.side_effect=[struct.pack("3i",123,1000,1000),42]
  with mock.patch.object(m,"verify_peer",side_effect=PermissionError),mock.patch.object(m.os,"close") as close,self.assertRaises(PermissionError):
   m.authenticate_peer(c,dict(self.policy(),uids=[1000],gid=1000))
  close.assert_called_once_with(42)
 def test_real_same_uid_socket_denied_before_service(self):
  a,b=socket.socketpair()
  with a,b,mock.patch.object(m.subprocess,"run") as child:
   b.sendall(b'{"operation":"record","payload":[1,2,3,4,5]}\n')
   m.handle_connection(a,self.policy(),types.SimpleNamespace(role="writer",node="unused",entry="unused"))
   self.assertEqual(b.recv(1024),b'{"error":"DENIED_OR_UNKNOWN_NO_RETRY"}\n')
   child.assert_not_called()
 def test_peer_exit_or_mismatched_pidfd(self):
  if not hasattr(os,"pidfd_open"):self.skipTest("pidfd_open unavailable")
  fd=os.pidfd_open(os.getpid())
  try:
   m.peer_pid_live(fd,os.getpid())
   with self.assertRaisesRegex(ValueError,"PEER_PIDFD_IDENTITY"):m.peer_pid_live(fd,os.getpid()+1)
  finally:os.close(fd)
  child=subprocess.Popen(["/bin/true"])
  try:
   fd=os.pidfd_open(child.pid)
   try:
    child.wait()
    with self.assertRaisesRegex(ValueError,"PEER_EXITED"):m.peer_pid_live(fd,child.pid)
   finally:os.close(fd)
  finally:child.wait()
 def test_child_uses_fixed_jitless_flag_under_memory_execute_protection(self):
  a,b=socket.socketpair()
  fd=os.open("/dev/null",os.O_RDONLY)
  with a,b,mock.patch.object(m,"authenticate_peer",return_value=(fd,123)),mock.patch.object(m,"verify_peer"),mock.patch.object(m.subprocess,"run",return_value=types.SimpleNamespace(returncode=0,stdout=b'{"ok":true}\n')) as child:
   b.sendall(b'{"operation":"record","payload":[1,2,3,4,5]}\n')
   m.handle_connection(a,self.policy(),types.SimpleNamespace(role="writer",node="/usr/bin/node",entry="/reviewed/service-cli.mjs"))
   self.assertEqual(b.recv(1024),b'{"ok":true}\n')
   self.assertEqual(child.call_args.args[0],["/usr/bin/node","--jitless","/reviewed/service-cli.mjs","writer"])
   self.assertEqual(child.call_args.kwargs["timeout"],8)
 def test_recheck_before_child(self):
  a,b=socket.socketpair()
  fd=os.open("/dev/null",os.O_RDONLY)
  with a,b,mock.patch.object(m,"authenticate_peer",return_value=(fd,123)),mock.patch.object(m,"verify_peer",side_effect=ValueError("PEER_EXITED")),mock.patch.object(m.subprocess,"run") as child:
   b.sendall(b'{"operation":"record","payload":[1,2,3,4,5]}\n')
   m.handle_connection(a,self.policy(),types.SimpleNamespace(role="writer",node="unused",entry="unused"))
   self.assertEqual(b.recv(1024),b'{"error":"DENIED_OR_UNKNOWN_NO_RETRY"}\n')
   child.assert_not_called()
   with self.assertRaises(OSError):os.fstat(fd)
if __name__=="__main__":unittest.main()
