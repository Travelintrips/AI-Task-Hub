#!/usr/bin/python3
"""Focused real-kernel negatives for the owned coordinator; no keys/accounts/DB."""
import importlib.util, json, os, pathlib, pwd, grp, select, shutil, socket, sys, tempfile, time

OPTIN = "DISPOSABLE_LOCAL_OS_BOUNDARY_ONLY"
def need(ok, why):
    if not ok: raise AssertionError(why)

def load_core():
    path = pathlib.Path(__file__).with_name("b00106-linux-os-oneshot.py")
    spec = importlib.util.spec_from_file_location("bound_core_test", path)
    core = importlib.util.module_from_spec(spec); spec.loader.exec_module(core)
    return core

def unused():
    taken = {p.pw_uid for p in pwd.getpwall()} | {p.pw_gid for p in pwd.getpwall()} | {g.gr_gid for g in grp.getgrall()}
    for path in pathlib.Path("/proc").glob("[0-9]*/status"):
        try:
            for line in path.read_text().splitlines():
                if line.startswith(("Uid:", "Gid:")): taken.update(map(int, line.split()[1:]))
        except (FileNotFoundError, ProcessLookupError): pass
    ids = [x for x in range(62000, 63000) if x not in taken][:2]
    need(len(ids) == 2, "unused fixture ids")
    return ids

def peer_case(core, name, ids):
    root = pathlib.Path(tempfile.mkdtemp(prefix="b00106-linux-bound-peer-", dir="/tmp"))
    os.chmod(root, 0o711)
    (root / "public").mkdir(mode=0o755)
    (root / "socket").mkdir(mode=0o711); os.chown(root / "socket", ids[1], ids[1])
    gates = [os.pipe(), os.pipe()]; ready = os.pipe(); result = os.pipe()
    fds = [fd for pair in gates + [ready, result] for fd in pair]
    inherited = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) if name == "inherited_root_socket" else None
    children = []
    try:
        for index in (0, 1):
            pid = os.fork()
            if pid == 0:
                try:
                    uid = ids[index]
                    if index == 0 and name == "shared_uid": uid = ids[1]
                    if index == 0 and name == "root_uid": uid = 0
                    if uid != 0: core.drop(uid)
                    keep = {gates[index][0]}
                    if index: keep.update((ready[1], result[1]))
                    if inherited is not None: keep.add(inherited.fileno())
                    core.close_fds_except(keep)
                    need(os.read(gates[index][0], 1) == b"G", "gate")
                    if index:
                        def forbidden(*args, **kwargs): raise AssertionError("crypto must not run on rejected peer")
                        core.node_call = forbidden
                        try:
                            core.verifier(pathlib.Path("/never-executed"), root, True, ready[1])
                            out = {"accepted": True}
                        except BaseException as error:
                            out = {"accepted": False, "reason": core.safe_reason(error), "errorClass": type(error).__name__}
                        os.write(result[1], core.canonical(out)); os._exit(0)
                    channel = inherited or socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                    if inherited is None: channel.connect(str(root / "socket/channel.sock"))
                    channel.settimeout(5)
                    try:
                        challenge = core.read_line(channel)
                        if name == "timeout":
                            time.sleep(4)
                        elif name == "oversized":
                            channel.sendall(b"x" * (core.MAX + 1) + b"\n")
                        elif name == "extra_message":
                            channel.sendall(b"{}\n{}\n")
                        elif name == "early_eof":
                            pass
                        else:
                            response = {"claimedPid": os.getpid(), "claimedUid": os.getuid(), "claimedGid": os.getgid()}
                            if name == "forged_uid": response["claimedUid"] += 1
                            if name == "forged_pid": response["claimedPid"] += 1
                            channel.sendall(core.canonical(response) + b"\n")
                    except (OSError, core.Rejected): pass
                    channel.close(); os._exit(0)
                except BaseException: os._exit(2)
            children.append(pid)
        cfg = {"verifier": {"pid": children[1], "uid": ids[1], "gid": ids[1]},
               "custodian": {"pid": children[0], "uid": ids[1] if name == "shared_uid" else ids[0],
                             "gid": ids[1] if name == "shared_uid" else ids[0]},
               "requestSha256": "a" * 64}
        if name == "expected_wrong_uid": cfg["custodian"]["uid"] += 5
        if name == "expected_wrong_pid": cfg["custodian"]["pid"] += 1000000
        core.write_public(root / "public/config.json", core.canonical(cfg))
        for pair in gates: os.close(pair[0]); fds.remove(pair[0])
        for pair in (ready, result): os.close(pair[1]); fds.remove(pair[1])
        os.write(gates[1][1], b"G")
        need(select.select([ready[0]], [], [], 3)[0] and os.read(ready[0], 1) == b"R", "listener ready")
        if inherited is not None: inherited.connect(str(root / "socket/channel.sock"))
        os.write(gates[0][1], b"G")
        need(select.select([result[0]], [], [], 7)[0], "bounded rejection")
        data = os.read(result[0], 8192); out = json.loads(data)
        need(not out["accepted"] and out["errorClass"] != "AssertionError", "reject before crypto")
        expected = {"forged_uid": "CLAIMED_PEER_MISMATCH", "forged_pid": "CLAIMED_PEER_MISMATCH",
                    "oversized": "MESSAGE_TOO_LARGE", "extra_message": "EXTRA_MESSAGE", "early_eof": "EARLY_EOF"}
        if name == "timeout": need(out["errorClass"] == "TimeoutError", "socket timeout")
        else: need(out["reason"].endswith(expected.get(name, "SO_PEERCRED_MISMATCH")), out["reason"])
        return {"name": name, "pass": True, "rejection": out}
    finally:
        core.reap(children)
        for fd in fds:
            try: os.close(fd)
            except OSError: pass
        if inherited is not None: inherited.close()
        shutil.rmtree(root)

def kernel_case(core, ids):
    ready = os.pipe(); done = os.pipe(); pid = os.fork()
    if pid == 0:
        try:
            os.close(ready[0]); os.close(done[1]); core.drop(ids[0])
            os.write(ready[1], b"R"); os.read(done[0], 1); os._exit(0)
        except BaseException: os._exit(2)
    os.close(ready[1]); os.close(done[0])
    try:
        need(select.select([ready[0]], [], [], 3)[0] and os.read(ready[0], 1) == b"R", "kernel child ready")
        actual = core.kernel(pid, ids[0], ids[0])
        try: core.kernel(pid, ids[0] + 1, ids[0])
        except core.Rejected: pass
        else: raise AssertionError("forged UID accepted")
        return {"name": "actual_kernel_drop_and_wrong_uid_rejection", "pass": True, "actual": actual}
    finally:
        os.write(done[1], b"G"); core.reap([pid]); os.close(ready[0]); os.close(done[1])

def main():
    need(sys.argv[1:] == ["--run", OPTIN] and os.getuid() == 0 and sys.platform == "linux",
         "explicit disposable Linux root test")
    core = load_core(); ids = unused(); started = core.stamp()
    results = [kernel_case(core, ids)]
    for name in ("root_uid", "shared_uid", "expected_wrong_uid", "expected_wrong_pid", "inherited_root_socket",
                 "forged_uid", "forged_pid", "oversized", "extra_message", "early_eof", "timeout"):
        results.append(peer_case(core, name, ids))
    print(json.dumps({"kind": "B00106_OS_BOUND_KERNEL_SOCKET_QA", "startedAtUtc": started,
                      "finishedAtUtc": core.stamp(), "fixtureUids": ids, "testCount": len(results),
                      "results": results, "privateKeysRead": False, "accountsCreated": 0, "databaseWrites": 0,
                      "liveRuntimeInvoked": False, "fixtureDirectoriesRemoved": True}, sort_keys=True))

if __name__ == "__main__": main()
