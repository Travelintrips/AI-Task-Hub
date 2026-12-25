import importlib.util,pathlib,unittest,socket
p=pathlib.Path(__file__).with_name("rpc-server.py");s=importlib.util.spec_from_file_location("rpc",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class T(unittest.TestCase):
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
if __name__=="__main__":unittest.main()
