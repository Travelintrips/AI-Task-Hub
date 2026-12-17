#!/usr/bin/env python3
"""Explicit disposable Linux OS proof. Never an installed signer or enrollment tool.

Two unused numeric identities exist only in child credentials; no accounts are
created. Keys, sockets, copied source, and request seals live below one mkdtemp.
All signing is delegated to the exact-scope Node adapter, not arbitrary bytes.
"""
import argparse
import base64
import ctypes
import grp
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import secrets
import select
import shutil
import signal
import socket
import stat
import struct
import subprocess
import sys
import tempfile
import time

OPTIN = "DISPOSABLE_LOCAL_LINUX_OS_ONLY"
PREFIX = "B00106_LINUX_OS_FIXTURE_"
NODE_ENTRY = Path("scripts/dev/b00106-linux-os-contract.mjs")
CASES = (
    "positive", "wrong_uid", "root_uid", "shared_uid", "forged_uid", "forged_pid",
    "inherited_root_socket", "changed_request", "changed_payload", "changed_domain", "changed_key", "oversized_message", "timeout",
)
EXPECTED = {
    "wrong_uid": "ACTUAL_ROLE_IDENTITY_REQUIRED",
    "root_uid": "ACTUAL_ROLE_IDENTITY_REQUIRED",
    "shared_uid": "DISTINCT_IDENTITIES_REQUIRED",
    "forged_uid": "CLAIMED_PEER_IDENTITY_MISMATCH",
    "forged_pid": "CLAIMED_PEER_IDENTITY_MISMATCH",
    "inherited_root_socket": "PEER_CREDENTIAL_MISMATCH",
    "changed_request": "ROOT_REQUEST_SEAL_MISMATCH",
    "changed_payload": "ED25519_SIGNATURE_INVALID",
    "changed_domain": "FRESH_POSSESSION_SIGNATURE_INVALID",
    "changed_key": "FRESH_POSSESSION_SIGNATURE_INVALID",
    "oversized_message": "MESSAGE_TOO_LARGE",
    "timeout": "SOCKET_TIMEOUT",
}
MAX_MESSAGE = 32768


class Rejected(Exception):
    pass


def reject(code):
    raise Rejected(PREFIX + code)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def stamp():
    now = time.time()
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(now)) + ".%03dZ" % int(now % 1 * 1000)


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def safe_reason(error):
    text = str(error).strip()
    return text if re.fullmatch(r"B00106_[A-Z0-9_]+", text) else PREFIX + type(error).__name__.upper()


def env():
    return {
        "PATH": "/usr/bin:/bin",
        "LANG": "C.UTF-8",
        "NODE_ENV": "test",
        "APP_ENV": "development",
        "NODE_TEST_CONTEXT": "child-v8",
        "B00106_LINUX_OS_FIXTURE_ENABLED": OPTIN,
    }


def command(args, *, data=None, timeout=12):
    try:
        p = subprocess.run(args, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                           env=env(), timeout=timeout, check=False)
    except subprocess.TimeoutExpired:
        reject("SUBPROCESS_TIMEOUT")
    if p.returncode:
        reason = p.stderr.decode("utf8", "replace").strip()
        if re.fullmatch(r"B00106_[A-Z0-9_]+", reason):
            raise Rejected(reason)
        reject("SUBPROCESS_REJECTED")
    if len(p.stdout) > MAX_MESSAGE:
        reject("SUBPROCESS_OUTPUT_TOO_LARGE")
    return p.stdout


def node_call(node, root, operation, value=None):
    raw = command([str(node), str(root / "source" / NODE_ENTRY), operation, str(root)],
                  data=None if value is None else canonical(value).encode(), timeout=10)
    try:
        return json.loads(raw)
    except ValueError:
        reject("NODE_JSON_REQUIRED")


def write_public(path, data):
    if isinstance(data, str):
        data = data.encode()
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o444)
    try:
        remaining = memoryview(data)
        while remaining:
            written = os.write(fd, remaining)
            if written <= 0:
                reject("PUBLIC_WRITE_INCOMPLETE")
            remaining = remaining[written:]
        os.fsync(fd)
    finally:
        os.close(fd)
    os.chmod(path, 0o444)


def copy_source(repo, root):
    """Copy only relative .mjs dependencies; children cannot edit their code."""
    found = {}
    pending = [NODE_ENTRY]
    while pending:
        rel = pending.pop()
        if str(rel) in found:
            continue
        path = (repo / rel).resolve(strict=True)
        if repo not in path.parents or path.suffix != ".mjs" or path.is_symlink():
            reject("SOURCE_PATH_OUTSIDE_PACKAGE")
        data = path.read_bytes()
        found[str(rel)] = sha(data)
        dest = root / "source" / rel
        dest.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
        write_public(dest, data)
        text = data.decode("utf8")
        specs = re.findall(r"(?:from\s+|import\s*)['\"]([^'\"]+)['\"]", text)
        for spec in specs:
            if spec.startswith("node:"):
                continue
            if not spec.startswith("."):
                reject("UNEXPECTED_SOURCE_DEPENDENCY")
            dependency = (path.parent / spec).resolve(strict=True)
            if repo not in dependency.parents or dependency.suffix != ".mjs":
                reject("UNEXPECTED_SOURCE_DEPENDENCY")
            pending.append(dependency.relative_to(repo))
    harness_rel = Path("scripts/dev") / Path(__file__).name
    write_public(root / "source" / harness_rel, Path(__file__).read_bytes())
    found[str(harness_rel)] = sha(Path(__file__).read_bytes())
    for current, dirs, files in os.walk(root / "source", topdown=False):
        os.chmod(current, 0o555)
    return found


def unused_ids():
    occupied = {0}
    occupied.update(p.pw_uid for p in pwd.getpwall())
    occupied.update(p.pw_gid for p in pwd.getpwall())
    occupied.update(g.gr_gid for g in grp.getgrall())
    for status in Path("/proc").glob("[0-9]*/status"):
        try:
            for line in status.read_text().splitlines():
                if line.startswith(("Uid:", "Gid:", "Groups:")):
                    occupied.update(int(x) for x in line.split()[1:])
        except (FileNotFoundError, ProcessLookupError):
            continue
        except (OSError, ValueError):
            reject("UID_INVENTORY_INCOMPLETE")
    selected = [n for n in range(60000, 65000) if n not in occupied][:3]
    if len(selected) != 3:
        reject("UNUSED_NUMERIC_IDENTITIES_UNAVAILABLE")
    return selected


def proc_status(pid):
    rows = {}
    for line in Path("/proc/%d/status" % pid).read_text().splitlines():
        if ":" in line:
            key, value = line.split(":", 1)
            rows[key] = value.strip()
    return rows


def constrained_status(pid, uid, gid):
    rows = proc_status(pid)
    if [int(x) for x in rows["Uid"].split()] != [uid] * 4 or \
       [int(x) for x in rows["Gid"].split()] != [gid] * 4:
        reject("KERNEL_PROCESS_IDENTITY_MISMATCH")
    groups_empty = not rows.get("Groups", "").split()
    nnp = rows.get("NoNewPrivs") == "1"
    caps_empty = all(int(rows.get(k, "1"), 16) == 0
                     for k in ("CapInh", "CapPrm", "CapEff", "CapAmb"))
    if not groups_empty or not nnp or not caps_empty:
        reject("KERNEL_PROCESS_CONFINEMENT_REQUIRED")
    return {"groupsEmpty": groups_empty, "noNewPrivileges": nnp, "capabilitiesEmpty": caps_empty}


def drop(uid, gid):
    os.setgroups([])
    os.setresgid(gid, gid, gid)
    os.setresuid(uid, uid, uid)
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(38, 1, 0, 0, 0) != 0:  # PR_SET_NO_NEW_PRIVS
        reject("NO_NEW_PRIVILEGES_FAILED")
    if os.getresuid() != (uid, uid, uid) or os.getresgid() != (gid, gid, gid) or os.getgroups():
        reject("PRIVILEGE_DROP_FAILED")
    os.umask(0o077)


def close_fds_except(keep):
    for entry in os.listdir("/proc/self/fd"):
        fd = int(entry)
        if fd > 2 and fd not in keep:
            try:
                os.close(fd)
            except OSError:
                pass


def read_line(channel):
    raw = b""
    while True:
        try:
            part = channel.recv(4096)
        except socket.timeout:
            reject("SOCKET_TIMEOUT")
        if not part:
            reject("SOCKET_CLOSED")
        raw += part
        if len(raw) > MAX_MESSAGE:
            reject("MESSAGE_TOO_LARGE")
        if b"\n" in raw:
            line, rest = raw.split(b"\n", 1)
            if rest:
                reject("EXTRA_MESSAGE")
            try:
                return json.loads(line)
            except ValueError:
                reject("JSON_REQUIRED")


def verifier(node, root, inherited_fd=None):
    """This UID independently reads kernel peer credentials before challenge."""
    peer = None
    channel = None
    listener = None
    try:
        cfg = json.loads((root / "public/config.json").read_bytes())
        me = cfg["verifier"]
        mine = constrained_status(os.getpid(), me["uid"], me["gid"])
        if os.getpid() != me["pid"]:
            reject("VERIFIER_PID_MISMATCH")
        if inherited_fd is None:
            listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            listener.settimeout(2)
            sock_path = root / "socket/channel.sock"
            listener.bind(str(sock_path))
            os.chmod(sock_path, 0o622)
            listener.listen(1)
            try:
                channel, _ = listener.accept()
            except socket.timeout:
                reject("SOCKET_TIMEOUT")
        else:
            channel = socket.socket(fileno=inherited_fd)
        channel.settimeout(1.5)
        pid, uid, gid = struct.unpack("3i", channel.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        peer = {"pid": pid, "uid": uid, "gid": gid}
        expected = cfg["custodian"]
        if peer != expected or uid == 0 or uid == me["uid"] or gid == me["gid"]:
            reject("PEER_CREDENTIAL_MISMATCH")
        observed = constrained_status(pid, uid, gid)
        when = stamp()
        seal = json.loads((root / "public/seal.json").read_bytes())
        challenge = {"kind": "B00106_LINUX_OS_FRESH_POSSESSION_CHALLENGE", "version": 1,
                     "requestSha256": seal["requestSha256"],
                     "nonce": base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("="),
                     "observedAt": when}
        channel.sendall((canonical(challenge) + "\n").encode())
        response = read_line(channel)
        if response.get("claimedPid") != pid or response.get("claimedUid") != uid or response.get("claimedGid") != gid:
            reject("CLAIMED_PEER_IDENTITY_MISMATCH")
        witness = dict(peer, observedAt=when, verifierPid=os.getpid(),
                       verifierUid=os.getuid(), verifierGid=os.getgid(),
                       verifierNoNewPrivileges=mine["noNewPrivileges"], verifierGroupsEmpty=mine["groupsEmpty"],
                       signerNoNewPrivileges=observed["noNewPrivileges"], signerGroupsEmpty=observed["groupsEmpty"],
                       signerCapabilitiesEmpty=observed["capabilitiesEmpty"],
                       verifierCapabilitiesEmpty=mine["capabilitiesEmpty"])
        bundle = node_call(node, root, "verify", {"response": response, "challenge": challenge, "witness": witness})
        output = canonical(bundle).encode() + b"\n"
        if len(output) > MAX_MESSAGE:
            reject("VERIFIER_OUTPUT_TOO_LARGE")
        os.write(1, output)
        return 0
    except Exception as error:
        out = {"kind": "B00106_LINUX_OS_FIXTURE_REJECTED", "reason": safe_reason(error), "peer": peer}
        os.write(1, canonical(out).encode() + b"\n")
        return 2
    finally:
        if channel is not None:
            channel.close()
        if listener is not None:
            listener.close()


def reap_and_remove(children, root):
    for pid in children:
        try:
            os.killpg(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
    deadline = time.monotonic() + 1
    remaining = set(children)
    while remaining and time.monotonic() < deadline:
        for pid in list(remaining):
            try:
                done, _ = os.waitpid(pid, os.WNOHANG)
                if done:
                    remaining.remove(pid)
            except ChildProcessError:
                remaining.remove(pid)
        if remaining:
            time.sleep(0.01)
    for pid in remaining:
        try:
            os.killpg(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        try:
            os.waitpid(pid, 0)
        except ChildProcessError:
            pass
    if any(Path("/proc/%d" % pid).exists() for pid in children):
        reject("CHILD_CLEANUP_FAILED")
    shutil.rmtree(root)
    if root.exists():
        reject("TEMP_CLEANUP_FAILED")


def collect(children, output_fd, error_fd):
    fds = {output_fd: bytearray(), error_fd: bytearray()}
    exits = {}
    deadline = time.monotonic() + 6
    while len(exits) < len(children) or fds:
        if time.monotonic() > deadline:
            reject("CHILD_DEADLINE")
        for fd in select.select(list(fds), [], [], 0.03)[0]:
            part = os.read(fd, 4096)
            if part:
                fds[fd].extend(part)
                if len(fds[fd]) > MAX_MESSAGE:
                    reject("CHILD_OUTPUT_TOO_LARGE")
            else:
                # Keep buffers separately after EOF.
                if fd == output_fd:
                    output = bytes(fds[fd])
                else:
                    errors = bytes(fds[fd])
                del fds[fd]
        for pid in children:
            if pid not in exits:
                observed = os.waitid(os.P_PID, pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
                if observed is not None:
                    exits[pid] = observed.si_status if observed.si_code == os.CLD_EXITED else -observed.si_status
    return json.loads(output or b"{}"), errors.decode("utf8", "replace"), exits


def run_case(case, node, repo):
    root = Path(tempfile.mkdtemp(prefix="b00106-linux-os-", dir="/tmp"))
    os.chmod(root, 0o711)
    children, all_fds = [], []
    result = {"case": case, "fixtureOnly": True}
    started = time.monotonic()
    try:
        chosen = unused_ids()
        custodian_uid, verifier_uid, wrong_uid = chosen
        if case == "shared_uid":
            verifier_uid = custodian_uid
        for name in ("public",):
            (root / name).mkdir(mode=0o755)
        (root / "socket").mkdir(mode=0o755)
        os.chown(root / "socket", verifier_uid, verifier_uid)
        for role, uid in (("custodian", custodian_uid), ("verifier", verifier_uid)):
            directory = root / (role + "-private")
            directory.mkdir(mode=0o700)
            key = directory / "key.pem"
            command(["/usr/bin/openssl", "genpkey", "-algorithm", "ED25519", "-out", str(key)])
            command(["/usr/bin/openssl", "pkey", "-in", str(key), "-pubout",
                     "-out", str(root / "public" / (role + "-public.pem"))])
            os.chmod(key, 0o600)
            os.chown(key, uid, uid)
            os.chown(directory, uid, uid)
            os.chmod(root / "public" / (role + "-public.pem"), 0o444)
        source_hashes = copy_source(repo, root)
        gate_c = os.pipe()
        gate_v = os.pipe()
        output = os.pipe()
        errors = os.pipe()
        all_fds = list(gate_c + gate_v + output + errors)
        pair = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM) if case == "inherited_root_socket" else None
        pair_fds = [s.detach() for s in pair] if pair else []
        all_fds.extend(pair_fds)
        actual_uid = 0 if case == "root_uid" else wrong_uid if case == "wrong_uid" else custodian_uid
        signer_pid = os.fork()
        if signer_pid == 0:
            try:
                os.setsid()
                os.dup2(errors[1], 2)
                null = os.open("/dev/null", os.O_WRONLY)
                os.dup2(null, 1)
                keep = {gate_c[0]}
                if pair_fds:
                    keep.add(pair_fds[0])
                    os.set_inheritable(pair_fds[0], True)
                close_fds_except(keep)
                drop(actual_uid, actual_uid)
                if os.read(gate_c[0], 1) != b"G":
                    reject("SIGNER_START_GATE_CLOSED")
                os.close(gate_c[0])
                child_env = env()
                if pair_fds:
                    child_env["B00106_LINUX_OS_INHERITED_SOCKET_FD"] = str(pair_fds[0])
                os.execve(str(node), [str(node), str(root / "source" / NODE_ENTRY), "signer", str(root)], child_env)
            except Exception as error:
                os.write(2, (safe_reason(error) + "\n").encode())
                os._exit(2)
        children.append(signer_pid)
        verifier_pid = os.fork()
        if verifier_pid == 0:
            try:
                os.setsid()
                os.dup2(output[1], 1)
                os.dup2(errors[1], 2)
                keep = {gate_v[0]} | ({pair_fds[1]} if pair_fds else set())
                close_fds_except(keep)
                drop(verifier_uid, verifier_uid)
                if os.read(gate_v[0], 1) != b"G":
                    reject("VERIFIER_START_GATE_CLOSED")
                os.close(gate_v[0])
                code = verifier(node, root, pair_fds[1] if pair_fds else None)
                os._exit(code)
            except Exception as error:
                os.write(2, (safe_reason(error) + "\n").encode())
                os._exit(2)
        children.append(verifier_pid)
        for fd in (gate_c[0], gate_v[0], output[1], errors[1], *pair_fds):
            os.close(fd)
            all_fds.remove(fd)
        run_id = secrets.token_hex(16)
        host_bytes = ("CST_DEV_B00106_LINUX_OS_FIXTURE_HOST_V1\n" + socket.gethostname() + "\n" +
                      Path("/proc/sys/kernel/random/boot_id").read_text().strip() + "\n" + run_id + "\n").encode()
        cfg = {"kind": "B00106_LINUX_OS_DISPOSABLE_CONFIGURATION", "version": 1, "runId": run_id,
               "case": case, "custodian": {"uid": custodian_uid, "gid": custodian_uid, "pid": signer_pid},
               "verifier": {"uid": verifier_uid, "gid": verifier_uid, "pid": verifier_pid},
               "hostIdentitySha256": sha(host_bytes), "observedAt": stamp(),
               "eventNonce": base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("="),
               "nodePath": str(node)}
        write_public(root / "public/config.json", canonical(cfg) + "\n")
        node_call(node, root, "prepare")
        if case == "changed_request":
            # Root-only fault: preserve the original immutable seal.
            with (root / "public/request.json").open("ab") as changed:
                changed.write(b" ")
        os.chmod(root / "public", 0o555)
        os.write(gate_v[1], b"G")
        os.close(gate_v[1])
        all_fds.remove(gate_v[1])
        if not pair_fds:
            deadline = time.monotonic() + 3
            while not (root / "socket/channel.sock").exists():
                if time.monotonic() >= deadline:
                    reject("VERIFIER_LISTEN_DEADLINE")
                time.sleep(0.01)
        os.write(gate_c[1], b"G")
        os.close(gate_c[1])
        all_fds.remove(gate_c[1])
        bundle, stderr, exits = collect(children, output[0], errors[0])
        if case == "positive":
            if any(value != 0 for value in exits.values()):
                print(json.dumps({"case": case, "reason": bundle.get("reason"),
                                  "childErrorCodes": re.findall(r"B00106_[A-Z0-9_]+", stderr),
                                  "exits": exits, "peer": bundle.get("peer")}), file=sys.stderr)
                raise Rejected(bundle.get("reason") or stderr.strip() or PREFIX + "CHILD_FAILED")
            result["evidence"] = node_call(node, root, "final", bundle)
            result["outcome"] = "PASS"
            result["sourceFilesSha256"] = sha(canonical(source_hashes).encode())
            result["copiedSourceFiles"] = len(source_hashes)
            result["fixtureUids"] = chosen[:2]
        else:
            reasons = canonical(bundle) + "\n" + stderr
            if bundle.get("kind") == "B00106_LINUX_OS_VERIFIER_FIXTURE_RESULT" or EXPECTED[case] not in reasons:
                reject("EXPECTED_REJECTION_NOT_OBSERVED")
            if case == "inherited_root_socket" and bundle.get("peer", {}).get("uid") != 0:
                reject("INHERITED_ROOT_CREDENTIAL_NOT_OBSERVED")
            result.update(outcome="EXPECTED_REJECTION", reason=EXPECTED[case],
                          observedPeer=bundle.get("peer"))
    except Rejected as error:
        if case == "shared_uid" and EXPECTED[case] in str(error):
            result.update(outcome="EXPECTED_REJECTION", reason=EXPECTED[case])
        else:
            raise
    finally:
        for fd in all_fds:
            try:
                os.close(fd)
            except OSError:
                pass
        reap_and_remove(children, root)
    result["childrenReaped"] = True
    result["temporaryKeysAndSocketsRemoved"] = True
    result["elapsedMs"] = round((time.monotonic() - started) * 1000)
    return result



def cli_guards(node, repo):
    entry = str(repo / NODE_ENTRY)
    checks = (
        ("default_off", [str(node), entry, "signer", "/etc/ai-task/b00106-v2-consent-trust"],
         {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"}, "EXPLICIT_LOCAL_FIXTURE_ONLY"),
        ("real_key_path_rejected", [str(node), entry, "signer", "/etc/ai-task/b00106-v2-consent-trust"],
         env(), "DISPOSABLE_TEMP_ROOT_REQUIRED"),
        ("generic_sign_command_rejected", [str(node), entry, "sign-any-bytes", "/tmp/unavailable"],
         env(), "EXACT_FIXTURE_COMMAND_REQUIRED"),
    )
    passed = []
    for name, argv, environment, code in checks:
        completed = subprocess.run(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   env=environment, timeout=8, check=False)
        if completed.returncode != 2 or completed.stdout or completed.stderr.decode().strip() != PREFIX + code:
            reject("CLI_GUARD_FAILED")
        passed.append({"case": name, "outcome": "EXPECTED_REJECTION", "reason": code})
    unsafe = Path(tempfile.mkdtemp(prefix="b00106-linux-os-unsafe-node-", dir="/tmp"))
    try:
        marker = unsafe / "executed"
        candidate = unsafe / "node"
        # Harmless marker exposes execution before the ownership guard.
        write_public(candidate, "#!/bin/sh\nprintf executed > '" + str(marker) + "'\nprintf 'v24.24.0\\n'\n")
        os.chmod(candidate, 0o555)
        unused = unused_ids()[2]
        os.chown(unsafe, unused, unused)
        os.chmod(unsafe, 0o755)
        checked = subprocess.run(
            [sys.executable, "-B", str(Path(__file__).resolve()), "--run", OPTIN,
             "--node", str(candidate), "--case", "positive"],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env(), timeout=8, check=False)
        if marker.exists():
            reject("UNSAFE_NODE_PARENT_EXECUTED")
        if checked.returncode != 2 or checked.stdout or \
           checked.stderr.decode().strip() != PREFIX + "ROOT_CONTROLLED_NODE_ANCESTOR_REQUIRED":
            reject("UNSAFE_NODE_PARENT_GUARD_FAILED")
        passed.append({"case": "unsafe_node_parent_rejected_before_execution",
                       "outcome": "EXPECTED_REJECTION", "reason": "ROOT_CONTROLLED_NODE_ANCESTOR_REQUIRED"})
    finally:
        shutil.rmtree(unsafe)
        if unsafe.exists():
            reject("UNSAFE_NODE_PARENT_CLEANUP_FAILED")
    return passed


def root_controlled_node(node):
    if not node.is_absolute() or node.resolve(strict=True) != node or not node.is_file():
        reject("ABSOLUTE_NODE_REQUIRED")
    info = node.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
        reject("ROOT_CONTROLLED_NODE_REQUIRED")
    current = node.parent
    while True:
        info = current.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0:
            reject("ROOT_CONTROLLED_NODE_ANCESTOR_REQUIRED")
        # A nonroot process cannot replace the root-owned immediate child of
        # root-owned sticky /tmp or /var/tmp. Every other ancestor is immutable
        # to nonroot writers; checking the executable inode alone is insufficient.
        sticky_temporary_parent = (
            current in (Path("/tmp"), Path("/var/tmp")) and bool(info.st_mode & stat.S_ISVTX)
        )
        if info.st_mode & 0o022 and not sticky_temporary_parent:
            reject("ROOT_CONTROLLED_NODE_ANCESTOR_REQUIRED")
        if current.parent == current:
            break
        current = current.parent

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", required=True, choices=[OPTIN])
    parser.add_argument("--node", required=True)
    parser.add_argument("--case", choices=CASES)
    args = parser.parse_args()
    if sys.platform != "linux" or os.getuid() != 0 or os.geteuid() != 0:
        reject("LOCAL_LINUX_ROOT_REQUIRED_FOR_UNUSED_FIXTURE_UIDS")
    if not hasattr(socket, "SO_PEERCRED"):
        reject("KERNEL_PEERCRED_REQUIRED")
    node = Path(args.node)
    root_controlled_node(node)
    version = command([str(node), "--version"]).decode().strip()
    if not version.startswith("v24."):
        reject("NODE24_REQUIRED")
    repo = Path(__file__).resolve().parents[2]
    guards = cli_guards(node, repo)
    results = []
    for case in ([args.case] if args.case else CASES):
        result = run_case(case, node, repo)
        results.append(result)
        print(case + "=" + result["outcome"], flush=True)
    report = {
        "kind": "B00106_LOCAL_LINUX_OS_CUSTODY_FIXTURE_REPORT", "observedAtUtc": stamp(),
        "nodeVersion": version, "cliGuardsPassed": len(guards), "cliGuards": guards,
        "casesPassed": len(results), "cases": results,
        "newPersistentAccounts": 0, "liveKeysReadOrGenerated": False, "liveTrustChanged": False,
        "databaseConnections": 0, "event13Written": False, "liveEnrollmentAuthorized": False,
        "releaseDecision": "NO_GO_SYNTHETIC_LOCAL_OS_EVIDENCE_ONLY",
        "limitations": [
            "Fixture numeric UIDs are not enrolled production principals.",
            "Root controls this disposable fixture and is outside its adversary model.",
            "Peer credentials and fixture signatures do not prove nonexportable custody or human independence.",
            "No live installer, signing service, database adapter or authorization is provided.",
        ],
    }
    print(json.dumps(report, sort_keys=True), flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(safe_reason(error), file=sys.stderr)
        raise SystemExit(2)
