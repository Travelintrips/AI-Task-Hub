#!/usr/bin/python3
"""Fixed B00106 one-shot OS coordinator. Dormant source; no service or DB client."""
import base64, ctypes, grp, hashlib, json, os, pathlib, pwd, re, select, secrets
import shutil, signal, socket, stat, struct, subprocess, sys, time

HOST = "srv1792369"
KEY_ROOT = pathlib.Path("/var/lib/cst-b00106-linux-custody-pending")
RUN_ROOT = pathlib.Path("/run/ai-task-b00106")
ROLE_ENTRY = pathlib.Path("scripts/dev/b00106-linux-os-role-contract.mjs")
COORDINATOR = pathlib.Path("scripts/dev/b00106-linux-os-oneshot.py")
FIXTURE_ENTRY = pathlib.Path("scripts/dev/b00106-linux-os-bound-fixture.py")
MAX = 131072
OPTIN = "DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY"

class Rejected(Exception):
    pass

def reject(code):
    raise Rejected("B00106_LINUX_OS_BOUND_" + code)

def need(condition, code):
    if not condition: reject(code)

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()

def sha(data):
    return hashlib.sha256(data).hexdigest()

def stamp():
    now = time.time_ns()
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(now // 1000000000)) + (".%03dZ" % (now // 1000000 % 1000))

def install_deadline():
    def stop(signum, frame): reject("PROCESS_DEADLINE")
    signal.signal(signal.SIGTERM, stop); signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGALRM, stop); signal.alarm(25)


def safe_reason(error):
    value = str(error)
    return value if re.fullmatch(r"B00106_[A-Z0-9_]+", value) else "B00106_LINUX_OS_BOUND_REJECTED"

def protected(path, directory=False):
    path = pathlib.Path(path)
    need(path.is_absolute() and str(path.resolve(strict=True)) == str(path), "UNSAFE_PATH")
    for current in (path, *path.parents):
        s = current.lstat()
        sticky = str(current) in ("/tmp", "/var/tmp") and s.st_mode & stat.S_ISVTX
        need(s.st_uid == s.st_gid == 0 and not stat.S_ISLNK(s.st_mode), "NON_ROOT_PATH")
        need(stat.S_ISDIR(s.st_mode) if current != path or directory else stat.S_ISREG(s.st_mode), "PATH_TYPE")
        need(not s.st_mode & 0o022 or sticky, "WRITABLE_ANCESTOR")
    if not directory: need(path.stat().st_nlink == 1, "HARDLINK_SOURCE")

def public_bytes(path, maximum=MAX):
    protected(path)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
    try:
        before = os.fstat(fd)
        need(before.st_size > 0 and before.st_size <= maximum and before.st_nlink == 1, "FILE_SIZE")
        data = os.read(fd, maximum + 1)
        after = os.fstat(fd)
        need(len(data) == before.st_size == after.st_size and before.st_ino == after.st_ino and
             before.st_dev == after.st_dev, "FILE_CHANGED")
        return data
    finally: os.close(fd)

def environment(fixture):
    env = {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8", "APP_ENV": "development"}
    if fixture:
        env.update(NODE_ENV="test", NODE_TEST_CONTEXT="child-v8", B00106_LINUX_FIXED_DB_FIXTURE_ENABLED=OPTIN)
    else:
        env.update(NODE_ENV="development", B00106_LINUX_OS_ADMISSION_ENABLED="true")
    return env

def command(args, fixture, data=None, timeout=10):
    p = subprocess.run([str(x) for x in args], input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                       env=environment(fixture), timeout=timeout, check=False)
    need(len(p.stdout) <= 262144 and len(p.stderr) <= MAX, "SUBPROCESS_OVERSIZE")
    if p.returncode: raise Rejected(safe_reason(p.stderr.decode("utf8", "replace").strip()))
    return p.stdout

def node_call(node, root, mode, fixture, value=None):
    out = command([node, root / "source" / ROLE_ENTRY, mode, root], fixture,
                  data=None if value is None else canonical(value) + b"\n")
    return json.loads(out)

def write_public(path, data):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o444)
    try:
        os.fchmod(fd, 0o444)
        with os.fdopen(fd, "wb", closefd=False) as f:
            f.write(data); f.flush(); os.fsync(fd)
    finally: os.close(fd)

def source_closure(repo, fixture):
    pending = [ROLE_ENTRY]
    found = {}
    while pending:
        relative = pending.pop()
        name = relative.as_posix()
        if name in found: continue
        path = repo / relative
        data = public_bytes(path)
        found[name] = data
        for spec in re.findall(r"(?:from\s+|import\s*)['\"]([^'\"]+)['\"]", data.decode()):
            if spec.startswith("node:"): continue
            need(spec.startswith("."), "UNEXPECTED_SOURCE_IMPORT")
            dependency = (path.parent / spec).resolve(strict=True)
            need(repo in dependency.parents and dependency.suffix == ".mjs", "SOURCE_OUTSIDE_PACKAGE")
            pending.append(dependency.relative_to(repo))
    for relative in ([COORDINATOR, FIXTURE_ENTRY] if fixture else [COORDINATOR]):
        found[relative.as_posix()] = public_bytes(repo / relative)
    return found

def install_public_source(root, found):
    for name, data in found.items():
        dest = root / "source" / name
        dest.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
        write_public(dest, data)
    for current, dirs, files in os.walk(root / "source", topdown=False): os.chmod(current, 0o555)
    return sha(canonical({name: sha(data) for name, data in found.items()}))

def account(name, uid):
    p, g = pwd.getpwnam(name), grp.getgrgid(uid)
    need((p.pw_uid, p.pw_gid, p.pw_dir, p.pw_shell) ==
         (uid, uid, "/home/" + name, "/usr/sbin/nologin"), "FIXED_ACCOUNT_REQUIRED")
    need(g.gr_name == name and not g.gr_mem and
         [x.gr_name for x in grp.getgrall() if x.gr_gid == uid] == [name] and
         [x.pw_name for x in pwd.getpwall() if x.pw_uid == uid or x.pw_gid == uid] == [name] and
         not [x for x in grp.getgrall() if name in x.gr_mem], "SHARED_OR_ALIASED_ACCOUNT")
    need(not os.path.lexists(p.pw_dir), "UNEXPECTED_HOME")
    protected("/usr/bin/passwd")
    locked = command(["/usr/bin/passwd", "-S", name], False).decode().split()
    need(locked[:2] == [name, "L"], "LOCKED_ACCOUNT_REQUIRED")

def no_existing_roles(uids):
    for path in pathlib.Path("/proc").glob("[0-9]*/status"):
        try:
            for line in path.read_text().splitlines():
                if line.startswith(("Uid:", "Gid:")):
                    need(not set(map(int, line.split()[1:])).intersection(uids), "ROLE_ALREADY_ACTIVE")
        except (FileNotFoundError, ProcessLookupError): pass

def private_metadata(base, role, uid):
    protected(base, True)
    d = base / role; path = d / "private-key.pem"
    s, k = d.lstat(), path.lstat()
    need(stat.S_ISDIR(s.st_mode) and not stat.S_ISLNK(s.st_mode) and d.resolve() == d and
         s.st_uid == s.st_gid == uid and stat.S_IMODE(s.st_mode) == 0o700, "PRIVATE_DIRECTORY")
    need(stat.S_ISREG(k.st_mode) and not stat.S_ISLNK(k.st_mode) and k.st_nlink == 1 and
         k.st_uid == k.st_gid == uid and stat.S_IMODE(k.st_mode) == 0o600 and 0 < k.st_size < 4096,
         "PRIVATE_METADATA")
    return (k.st_dev, k.st_ino, k.st_uid, k.st_gid, k.st_size, k.st_mtime_ns, k.st_ctime_ns)

def host_identity():
    raw = public_bytes("/etc/machine-id", 128).decode().strip()
    need(re.fullmatch("[a-f0-9]{32}", raw), "MACHINE_ID")
    return sha(("CST_DEV_B00106_LINUX_PENDING_HOST_IDENTITY_V1\n" + socket.gethostname() + "\n" + raw + "\n").encode())

def kernel(pid, uid, gid):
    fields = {}
    for line in pathlib.Path("/proc/%d/status" % pid).read_text().splitlines():
        if ":" in line:
            k, v = line.split(":", 1); fields[k] = v.strip()
    need(fields.get("Uid", "").split() == [str(uid)] * 4 and
         fields.get("Gid", "").split() == [str(gid)] * 4, "KERNEL_IDENTITY_MISMATCH")
    need(fields.get("Groups") == "" and fields.get("NoNewPrivs") == "1" and
         all(int(fields.get(k, "1"), 16) == 0 for k in ("CapInh", "CapPrm", "CapEff", "CapAmb")),
         "KERNEL_CONFINEMENT_REQUIRED")
    return {"pid": pid, "uid": uid, "gid": gid}

def drop(uid):
    os.setgroups([]); os.setresgid(uid, uid, uid); os.setresuid(uid, uid, uid)
    need(ctypes.CDLL(None, use_errno=True).prctl(38, 1, 0, 0, 0) == 0, "NNP_FAILED")
    os.umask(0o077)
    kernel(os.getpid(), uid, uid)

def close_fds_except(keep):
    for entry in os.listdir("/proc/self/fd"):
        fd = int(entry)
        if fd > 2 and fd not in keep:
            try: os.close(fd)
            except OSError: pass

def read_line(channel):
    data = b""
    while True:
        part = channel.recv(4096)
        need(bool(part), "EARLY_EOF")
        data += part; need(len(data) <= MAX, "MESSAGE_TOO_LARGE")
        if b"\n" in data:
            line, rest = data.split(b"\n", 1)
            need(not rest, "EXTRA_MESSAGE")
            return json.loads(line)

def verifier(node, root, fixture, ready_fd):
    cfg = json.loads((root / "public/config.json").read_bytes())
    me = cfg["verifier"]
    kernel(os.getpid(), me["uid"], me["gid"])
    need(os.getpid() == me["pid"], "VERIFIER_PID")
    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    channel = None
    try:
        listener.settimeout(3)
        target = root / "socket/channel.sock"
        listener.bind(str(target)); os.chmod(target, 0o622); listener.listen(1)
        os.write(ready_fd, b"R"); os.close(ready_fd)
        channel, _ = listener.accept(); channel.settimeout(3)
        pid, uid, gid = struct.unpack("3i", channel.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        need({"pid": pid, "uid": uid, "gid": gid} == cfg["custodian"] and uid not in (0, me["uid"]) and
             gid != me["gid"], "SO_PEERCRED_MISMATCH")
        peer = kernel(pid, uid, gid); observed = stamp()
        challenge = {"kind": "B00106_LINUX_OS_BOUND_CHALLENGE", "version": 1,
                     "requestSha256": cfg["requestSha256"],
                     "nonce": base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("="),
                     "observedAt": observed}
        channel.sendall(canonical(challenge) + b"\n")
        response = read_line(channel)
        need((response.get("claimedPid"), response.get("claimedUid"), response.get("claimedGid")) ==
             (pid, uid, gid), "CLAIMED_PEER_MISMATCH")
        bundle = node_call(node, root, "verify", fixture, {"challenge": challenge, "response": response,
                    "witness": {"custodian": peer, "verifier": me, "observedAt": observed}})
        return bundle
    finally:
        if channel: channel.close()
        listener.close()

def reap(children):
    # Children share the owned coordinator group, so outer emergency kill reaches all.
    # SIGTERM unwinds subprocess.run before a Python verifier exits.
    for pid in children:
        try: os.kill(pid, signal.SIGTERM)
        except ProcessLookupError: pass
    deadline = time.monotonic() + 1
    for pid in children:
        while time.monotonic() < deadline:
            if os.waitid(os.P_PID, pid, os.WEXITED | os.WNOHANG | os.WNOWAIT) is not None: break
            time.sleep(0.01)
        else:
            try: os.kill(pid, signal.SIGKILL)
            except ProcessLookupError: pass
        os.waitpid(pid, 0)

def collect(fd, children):
    data = b""; deadline = time.monotonic() + 20
    while True:
        remaining = deadline - time.monotonic()
        need(remaining > 0 and select.select([fd], [], [], remaining)[0], "PROCESS_TIMEOUT")
        chunk = os.read(fd, 16384)
        if not chunk: break
        data += chunk; need(len(data) <= 262144, "OUTPUT_TOO_LARGE")
    for pid in children:
        info = os.waitid(os.P_PID, pid, os.WEXITED | os.WNOWAIT)
        need(info.si_code == os.CLD_EXITED and info.si_status == 0, "CHILD_REJECTED")
    return json.loads(data)

def execute(request, raw, node, repo, root, uids, fixture=False):
    """No public mint API. Test entry supplies only disposable numeric identities."""
    need(os.getuid() == os.geteuid() == 0 and sys.platform == "linux", "LINUX_ROOT_REQUIRED")
    protected(node); protected(os.path.realpath(sys.executable)); protected(repo, True)
    need(re.fullmatch(rb"v24\.[0-9]+\.[0-9]+\s*", command([node, "--version"], fixture)), "NODE24_REQUIRED")
    closure = source_closure(repo, fixture)
    source_hash = install_public_source(root, closure)
    (root / "public").mkdir(mode=0o755)
    (root / "socket").mkdir(mode=0o711); os.chown(root / "socket", uids[1], uids[1])
    write_public(root / "public/request.json", raw)
    base = root / "private" if fixture else KEY_ROOT
    original = {r: private_metadata(base, r, u) for r, u in zip(("custodian", "verifier"), uids)}
    children = []; fds = []
    try:
        gates = [os.pipe(), os.pipe()]; result_read, result_write = os.pipe(); ready_read, ready_write = os.pipe()
        fds = [x for pair in gates for x in pair] + [result_read, result_write, ready_read, ready_write]
        for index, role in enumerate(("custodian", "verifier")):
            pid = os.fork()
            if pid == 0:
                try:
                    drop(uids[index])
                    keep = {gates[index][0], result_write if index else -1, ready_write if index else -1}
                    close_fds_except(keep)
                    need(os.read(gates[index][0], 1) == b"G", "START_GATE"); os.close(gates[index][0])
                    if index == 0:
                        null = os.open("/dev/null", os.O_RDWR)
                        for target in (0, 1, 2): os.dup2(null, target)
                        close_fds_except(set())
                        os.execve(str(node), [str(node), str(root / "source" / ROLE_ENTRY), "signer", str(root)],
                                  environment(fixture))
                    else:
                        bundle = verifier(node, root, fixture, ready_write)
                        data = canonical(bundle) + b"\n"
                        need(len(data) <= 262144, "VERIFIER_OVERSIZE")
                        while data:
                            n = os.write(result_write, data); data = data[n:]
                        os.close(result_write); os._exit(0)
                except BaseException:
                    os._exit(2)
            children.append(pid)
        for pair in gates: os.close(pair[0]); fds.remove(pair[0])
        os.close(result_write); fds.remove(result_write)
        os.close(ready_write); fds.remove(ready_write)
        cfg = {"kind": "B00106_LINUX_OS_BOUND_CONFIG", "version": 1, "fixtureOnly": fixture,
               "requestSha256": sha(raw), "contextSha256": sha(canonical(request["context"])),
               "snapshotSha256": sha(canonical(request["snapshot"])), "sourceManifestSha256": source_hash,
               "hostIdentitySha256": host_identity(),
               "eventNonce": base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("="),
               "custodian": {"pid": children[0], "uid": uids[0], "gid": uids[0]},
               "verifier": {"pid": children[1], "uid": uids[1], "gid": uids[1]}}
        write_public(root / "public/config.json", canonical(cfg) + b"\n")
        node_call(node, root, "prepare", fixture)
        os.write(gates[1][1], b"G")
        need(select.select([ready_read], [], [], 5)[0] and os.read(ready_read, 1) == b"R", "VERIFIER_NOT_READY")
        os.write(gates[0][1], b"G")
        bundle = collect(result_read, children)
        result = node_call(node, root, "final", fixture, bundle)
        need(result["fixtureOnly"] is fixture and result["requestSha256"] == sha(raw) and
             result["osEvidence"]["sourceManifestSha256"] == source_hash, "FINAL_BINDING")
        need({r: private_metadata(base, r, u) for r, u in zip(("custodian", "verifier"), uids)} ==
             original, "PRIVATE_METADATA_CHANGED")
        return result
    finally:
        reap(children)
        for fd in fds:
            try: os.close(fd)
            except OSError: pass

def read_request():
    raw = sys.stdin.buffer.read(MAX + 1)
    need(0 < len(raw) <= MAX, "INPUT_TOO_LARGE")
    def pairs(items):
        d = {}
        for k, v in items:
            need(k not in d, "DUPLICATE_JSON_KEY"); d[k] = v
        return d
    request = json.loads(raw, object_pairs_hook=pairs, parse_constant=lambda _: reject("NONFINITE_JSON"))
    need(isinstance(request, dict) and set(request) == {"kind", "version", "context", "snapshot"} and
         request["kind"] == "B00106_LINUX_OS_BOUND_REQUEST" and request["version"] == 1 and
         canonical(request) + b"\n" == raw, "EXACT_CANONICAL_REQUEST")
    need(isinstance(request["context"], dict) and isinstance(request["snapshot"], dict), "EXACT_REQUEST")
    return request, raw

def main():
    install_deadline()
    need(sys.argv[1:] == ["--run-one-event13"] and sys.flags.isolated and sys.flags.no_site and
         sys.platform == "linux" and os.getuid() == os.geteuid() == 0, "EXACT_ISOLATED_COMMAND")
    need(os.environ.get("APP_ENV") == "development" and
         os.environ.get("B00106_LINUX_OS_ADMISSION_ENABLED") == "true" and
         "NODE_TEST_CONTEXT" not in os.environ and os.environ.get("NODE_ENV") != "test" and
         "B00106_LINUX_FIXED_DB_FIXTURE_ENABLED" not in os.environ, "DEFAULT_OFF_OR_FIXTURE_FORBIDDEN")
    need(socket.gethostname() == HOST, "FIXED_HOST")
    node = pathlib.Path(os.environ.get("B00106_LINUX_OS_NODE_EXECUTABLE", ""))
    need(node.is_absolute() and str(node.resolve(strict=True)) == str(node), "FIXED_OWNED_NODE")
    repo = pathlib.Path(__file__).resolve().parents[2]
    protected(pathlib.Path(__file__).resolve()); protected(RUN_ROOT, True)
    for role, uid in (("custodian", 974), ("verifier", 973)): account("cst-b00106-" + role, uid)
    no_existing_roles({974, 973}); host_identity()
    request, raw = read_request()
    operation = request["context"].get("operationId")
    need(isinstance(operation, str) and re.fullmatch("[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}", operation),
         "OPERATION_UUID")
    root = RUN_ROOT / ("os-" + operation)
    os.mkdir(root, 0o711); os.chmod(root, 0o711)
    try:
        return execute(request, raw, node, repo, root, (974, 973))
    finally:
        # Only this invocation's create-exclusive ephemeral public/socket/source directory.
        if root.is_dir() and not root.is_symlink() and root.parent == RUN_ROOT:
            shutil.rmtree(root)

if __name__ == "__main__":
    try:
        result = main()
        sys.stdout.buffer.write(canonical(result) + b"\n")
    except BaseException as error:
        sys.stderr.write(safe_reason(error) + "\n"); sys.exit(2)
