#!/usr/bin/python3
"""Natural Node-test entry only. Always synthetic/disposable; never live roots."""
import importlib.util, json, os, pathlib, pwd, grp, re, shutil, subprocess, sys, tempfile

def require(ok):
    if not ok: raise RuntimeError("B00106_LINUX_OS_BOUND_EXACT_FIXTURE_CONTEXT_REQUIRED")

def main():
    require(sys.argv[1:] == ["--run-bound-fixture"] and sys.flags.isolated and sys.flags.no_site and
            sys.platform == "linux" and os.getuid() == os.geteuid() == 0 and
            os.environ.get("NODE_ENV") == "test" and os.environ.get("APP_ENV") == "development" and
            os.environ.get("NODE_TEST_CONTEXT") == "child-v8" and
            os.environ.get("B00106_LINUX_FIXED_DB_FIXTURE_ENABLED") == "DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY")
    here = pathlib.Path(__file__).resolve()
    spec = importlib.util.spec_from_file_location("b00106_bound_os", here.with_name("b00106-linux-os-oneshot.py"))
    core = importlib.util.module_from_spec(spec); spec.loader.exec_module(core)
    core.protected(here); core.protected(here.with_name("b00106-linux-os-oneshot.py"))
    core.install_deadline()
    core.protected("/usr/bin/openssl")
    node = pathlib.Path(os.environ.get("B00106_LINUX_OS_NODE_EXECUTABLE", ""))
    core.protected(node)
    request, raw = core.read_request()
    occupied = {p.pw_uid for p in pwd.getpwall()} | {p.pw_gid for p in pwd.getpwall()} | {g.gr_gid for g in grp.getgrall()}
    for path in pathlib.Path("/proc").glob("[0-9]*/status"):
        try:
            for line in path.read_text().splitlines():
                if line.startswith(("Uid:", "Gid:")): occupied.update(map(int, line.split()[1:]))
        except (FileNotFoundError, ProcessLookupError): pass
    uids = [x for x in range(61000, 62000) if x not in occupied][:2]
    require(len(uids) == 2)
    root = pathlib.Path(tempfile.mkdtemp(prefix="b00106-linux-bound-fixture-", dir="/tmp"))
    os.chmod(root, 0o711)
    try:
        (root / "private").mkdir(mode=0o711)
        # Source snapshot/public directories are created by the common coordinator.
        # Public PEMs remain in root-owned temporary storage until prepare copies them.
        pubs = {}
        for role, uid in zip(("custodian", "verifier"), uids):
            directory = root / "private" / role
            directory.mkdir(mode=0o700); os.chown(directory, uid, uid)
            keypath = directory / "private-key.pem"
            require(not os.path.lexists(keypath))
            env = core.environment(True); env["OPENSSL_CONF"] = "/dev/null"
            generated = subprocess.run(["/usr/bin/openssl", "genpkey", "-algorithm", "ED25519", "-out", str(keypath)],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env,
                                       preexec_fn=lambda: core.drop(uid), timeout=5)
            require(generated.returncode == 0)
            public = subprocess.run(["/usr/bin/openssl", "pkey", "-in", str(keypath), "-pubout"],
                                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env,
                                    preexec_fn=lambda: core.drop(uid), timeout=5)
            require(public.returncode == 0 and len(public.stdout) < 2048)
            pubs[role] = public.stdout
        original_prepare = core.node_call
        def prepare_with_public(node, target, mode, fixture, value=None):
            if mode == "prepare":
                for role, public in pubs.items(): core.write_public(target / "public" / (role + "-public.pem"), public)
            return original_prepare(node, target, mode, fixture, value)
        core.node_call = prepare_with_public
        result = core.execute(request, raw, node, here.parents[2], root, tuple(uids), fixture=True)
        require(result["fixtureOnly"] is True and "fixturePublicConfiguration" in result)
        return result
    finally:
        shutil.rmtree(root)

if __name__ == "__main__":
    try:
        result = main()
        print(json.dumps(result, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False))
    except BaseException as error:
        value = str(error)
        sys.stderr.write((value if re.fullmatch(r"B00106_[A-Z0-9_]+", value) else
                          "B00106_LINUX_OS_BOUND_FIXTURE_REJECTED") + "\n")
        sys.exit(2)
