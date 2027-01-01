#!/usr/bin/env python3
"""Default-off systemd socket-activated Task200 RPC gate."""
import argparse,ctypes,json,os,re,select,socket,stat,struct,subprocess,sys,time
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
# Linux UAPI since 6.5; Python builds may not expose the constant.
SO_PEERPIDFD=getattr(socket,"SO_PEERPIDFD",77)
def unique_object(pairs):
 obj={}
 for key,value in pairs:
  if key in obj: deny("PEER_POLICY_DUPLICATE")
  obj[key]=value
 return obj
def validate_policy(policy):
 if not isinstance(policy,dict) or set(policy)!={"uids","gid","cgroup"}: deny("PEER_POLICY_SCHEMA")
 uids,gid,cgroup=policy["uids"],policy["gid"],policy["cgroup"]
 if not isinstance(uids,list) or len(uids)!=1 or type(uids[0])!=int or not 0<uids[0]<2**32-1: deny("PEER_POLICY_UID")
 if type(gid)!=int or not 0<gid<2**32-1: deny("PEER_POLICY_GID")
 if not isinstance(cgroup,str) or not re.fullmatch(r"/system[.]slice/docker-[0-9a-f]{64}[.]scope",cgroup): deny("PEER_POLICY_CGROUP")
 return policy
def load_policy(path):
 # Open first, then validate the same inode; no symlinks or special files.
 fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
 with os.fdopen(fd,"rb") as f:
  st=os.fstat(f.fileno())
  if st.st_uid!=0 or not stat.S_ISREG(st.st_mode) or st.st_mode&0o022: deny("PEER_POLICY_FILE")
  raw=f.read(4097)
  if len(raw)>4096: deny("PEER_POLICY_SIZE")
  return validate_policy(json.loads(raw,object_pairs_hook=unique_object))
def peer_pid_live(fd,pid):
 poll=select.poll()
 poll.register(fd,select.POLLIN)
 if poll.poll(0): deny("PEER_EXITED")
 with open(f"/proc/self/fdinfo/{fd}",encoding="ascii") as f:
  fields=[line.split(":",1)[1].strip() for line in f if line.startswith("Pid:")]
 if fields!=[str(pid)]: deny("PEER_PIDFD_IDENTITY")
 if poll.poll(0): deny("PEER_EXITED")
def verify_peer(fd,pid,policy):
 peer_pid_live(fd,pid)
 with open(f"/proc/{pid}/cgroup",encoding="ascii") as f:
  cg=f.read(4097)
 # Require cgroup v2 and the exact pinned Docker scope, not a prefix/suffix.
 if cg!="0::"+policy["cgroup"]+"\n": deny("PEER_CGROUP")
 peer_pid_live(fd,pid)
def authenticate_peer(c,policy):
 pid,uid,gid=struct.unpack("3i",c.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
 if pid<=1 or uid not in policy["uids"] or gid!=policy["gid"]: deny("PEER_CREDENTIAL")
 # A socket-bound pidfd identifies the original connecting process; pidfd_open
 # on the numeric SO_PEERCRED PID would introduce a PID reuse race.
 fd=c.getsockopt(socket.SOL_SOCKET,SO_PEERPIDFD)
 try:
  verify_peer(fd,pid,policy)
  return fd,pid
 except BaseException:
  os.close(fd)
  raise
def assert_process_containment():
 # Unlike a piped core handler's RLIMIT_CORE, dumpability is process-local.
 libc=ctypes.CDLL(None,use_errno=True)
 libc.prctl.argtypes=(ctypes.c_int,ctypes.c_ulong,ctypes.c_ulong,ctypes.c_ulong,ctypes.c_ulong)
 libc.prctl.restype=ctypes.c_int
 if libc.prctl(4,0,0,0,0)!=0 or libc.prctl(3,0,0,0,0)!=0: deny("PROCESS_DUMPABLE")
 with open("/proc/self/cgroup",encoding="ascii") as f: cg=f.read(4097)
 match=re.fullmatch(r"0::(/[^\n]*)\n",cg)
 if not match or any(x in (".","..") for x in match[1].split("/")): deny("PROCESS_CGROUP")
 path="/sys/fs/cgroup"+("" if match[1]=="/" else match[1])
 for name in ("memory.swap.max","memory.swap.current"):
  with open(path+"/"+name,encoding="ascii") as f:
   if f.read(33)!="0\n": deny("PROCESS_SWAP")
def main():
 a=argparse.ArgumentParser();a.add_argument("--role",choices=ROLES,required=True);a.add_argument("--node",required=True);a.add_argument("--entry",required=True);a.add_argument("--peer-policy",required=True);x=a.parse_args()
 if os.environ.get("GPT02_PREPARE_OPERATIONAL_ENABLED")!="true" or os.environ.get("LISTEN_PID")!=str(os.getpid()) or os.environ.get("LISTEN_FDS")!="1": deny("DEFAULT_OFF_OR_SOCKET")
 assert_process_containment()
 policy=load_policy(x.peer_policy)
 srv=socket.fromfd(3,socket.AF_UNIX,socket.SOCK_STREAM)
 if srv.getsockname()!="/run/gpt02-prepare/"+ROLES[x.role][0]: deny("SOCKET_PATH")
 while True:
  c,_=srv.accept()
  handle_connection(c,policy,x)
def handle_connection(c,policy,x):
 fd=None
 try:
  fd,pid=authenticate_peer(c,policy)
  raw=read_frame(c)
  req=validate(x.role,json.loads(raw.decode()))
  verify_peer(fd,pid,policy)
  # Keep MemoryDenyWriteExecute=yes; V8 must not allocate executable memory.
  child=subprocess.run([x.node,"--jitless",x.entry,x.role],input=(json.dumps(req["payload"],separators=(",",":"))+"\n").encode(),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=8,check=False,env=os.environ.copy())
  if child.returncode or len(child.stdout)>8192 or not child.stdout.endswith(b"\n"): deny("SERVICE")
  c.settimeout(2)
  c.sendall(child.stdout)
 except Exception:
  try:
   c.settimeout(2)
   c.sendall(b'{"error":"DENIED_OR_UNKNOWN_NO_RETRY"}\n')
  except OSError:pass
 finally:
  if fd is not None: os.close(fd)
  c.close()
if __name__=="__main__":
 try:main()
 except Exception:print("GPT02_RPC_START_DENIED",file=sys.stderr);sys.exit(78)
