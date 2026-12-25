#!/usr/bin/env python3
"""Default-off systemd socket-activated Task200 RPC gate."""
import argparse,json,os,socket,struct,subprocess,sys,time
ROLES={"writer":("writer.sock",{"record"}),"owner":("owner.sock",{"sign"}),"issuer":("issuer.sock",{"sign"}),"grant":("grant.sock",{"issue"})}
def deny(code): raise ValueError(code)
def validate(role,v):
 if not isinstance(v,dict) or set(v)!={"operation","payload"}: deny("SCHEMA")
 op,p=v["operation"],v["payload"]
 if op not in ROLES[role][1]: deny("OPERATION")
 if role=="writer":
  if not isinstance(p,list) or len(p)!=5: deny("WRITER_PAYLOAD")
 elif role=="owner":
  if not isinstance(p,dict) or set(p)!={"claims"}: deny("OWNER_PAYLOAD")
 else:
  if not isinstance(p,dict) or set(p)!={"envelope"}: deny("ENVELOPE_PAYLOAD")
 return v
def read_frame(c,timeout=2):
 deadline=time.monotonic()+timeout
 raw=b""
 while b"\n" not in raw:
  remaining=deadline-time.monotonic()
  if remaining<=0: deny("FRAME_TIMEOUT")
  c.settimeout(remaining)
  z=c.recv(2048)
  if not z: break
  raw+=z
  if len(raw)>8192: deny("SIZE")
 if not raw.endswith(b"\n") or raw.count(b"\n")!=1: deny("FRAMING")
 return raw
def main():
 a=argparse.ArgumentParser();a.add_argument("--role",choices=ROLES,required=True);a.add_argument("--node",required=True);a.add_argument("--entry",required=True);a.add_argument("--peer-policy",required=True);x=a.parse_args()
 if os.environ.get("GPT02_PREPARE_OPERATIONAL_ENABLED")!="true" or os.environ.get("LISTEN_PID")!=str(os.getpid()) or os.environ.get("LISTEN_FDS")!="1": deny("DEFAULT_OFF_OR_SOCKET")
 st=os.stat(x.peer_policy,follow_symlinks=False)
 if st.st_uid!=0 or not os.path.isfile(x.peer_policy) or st.st_mode&0o022: deny("PEER_POLICY_FILE")
 with open(x.peer_policy,encoding="utf-8") as f: policy=json.load(f)
 if set(policy)!={"uids"} or not isinstance(policy["uids"],list) or not policy["uids"] or any(type(u)!=int or u<1 for u in policy["uids"]): deny("PEER_POLICY_SCHEMA")
 srv=socket.fromfd(3,socket.AF_UNIX,socket.SOCK_STREAM)
 if srv.getsockname()!="/run/gpt02-prepare/"+ROLES[x.role][0]: deny("SOCKET_PATH")
 while True:
  c,_=srv.accept()
  try:
   pid,uid,gid=struct.unpack("3i",c.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
   if pid<=1 or uid not in policy["uids"]: deny("PEER_UID")
   raw=read_frame(c)
   req=validate(x.role,json.loads(raw.decode()))
   child=subprocess.run([x.node,x.entry,x.role],input=(json.dumps(req["payload"],separators=(",",":"))+"\n").encode(),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=8,check=False,env=os.environ.copy())
   if child.returncode or len(child.stdout)>8192 or not child.stdout.endswith(b"\n"): deny("SERVICE")
   c.settimeout(2)
   c.sendall(child.stdout)
  except Exception:
   try:
    c.settimeout(2)
    c.sendall(b'{"error":"DENIED_OR_UNKNOWN_NO_RETRY"}\n')
   except OSError:pass
  finally:c.close()
if __name__=="__main__":
 try:main()
 except Exception:print("GPT02_RPC_START_DENIED",file=sys.stderr);sys.exit(78)
