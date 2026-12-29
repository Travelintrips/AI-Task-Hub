import importlib.util
import json
import os
import socket
import tempfile
import threading
import unittest
from pathlib import Path

spec=importlib.util.spec_from_file_location("preflight",Path(__file__).with_name("host-socket-preflight.py"))
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)

class SocketPreflightTests(unittest.TestCase):
    def exchange(self, request, allowed=None, config=False):
        server,client=socket.socketpair()
        allowed=allowed if allowed is not None else {os.getuid()}
        def run():
            with server:
                peer=mod.peer_credentials(server)
                data=server.recv(mod.MAX_REQUEST+1)
                try: obj=json.loads(data.decode())
                except Exception: obj=None
                out=mod.response_for(obj,peer,allowed,config)
                server.sendall(json.dumps(out).encode())
        th=threading.Thread(target=run);th.start()
        client.sendall(request if isinstance(request,bytes) else json.dumps(request).encode())
        result=json.loads(client.recv(2048));client.close();th.join()
        return result

    def test_status_only_fails_closed_without_owner_authority(self):
        r=self.exchange({"op":"status","protocol":1})
        self.assertEqual(r["code"],"AUTHORITY_NOT_PROVISIONED")
        self.assertEqual(r["destructiveOperations"],0)

    def test_rejects_unapproved_peer_uid(self):
        r=self.exchange({"op":"status","protocol":1},allowed={999999})
        self.assertEqual(r["code"],"PEER_NOT_ALLOWED")

    def test_rejects_any_mutation_or_unknown_operation(self):
        for request in ({"op":"delete","protocol":1},{"op":"status","protocol":1,"path":"/etc/passwd"},{}):
            self.assertEqual(self.exchange(request)["code"],"INVALID_REQUEST")

    def test_rejects_malformed_json(self):
        self.assertEqual(self.exchange(b"{bad-json")["code"],"INVALID_REQUEST")

    def test_rejects_oversized_request(self):
        r=mod.response_for_bytes(b"x"*(mod.MAX_REQUEST+1),(1,os.getuid(),os.getgid()),{os.getuid()})
        self.assertEqual(r["code"],"REQUEST_TOO_LARGE")

    def test_no_key_config_means_no_verifier_or_execution(self):
        r=self.exchange({"op":"status","protocol":1},config=False)
        self.assertEqual(r["code"],"AUTHORITY_NOT_PROVISIONED")
        self.assertFalse(r["ok"])

if __name__=="__main__": unittest.main(verbosity=2)
