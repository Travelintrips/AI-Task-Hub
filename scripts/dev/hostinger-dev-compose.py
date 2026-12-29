"""Read-only DEV deployment planner. Stdout contains a decision and validated layer paths.
Never store or log a Docker inspection, resolved config, or activation document.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

NAME = "ai-task-development"
ROOT = Path("/etc/ai-task/b00106-successor-activation")
ENV = "/etc/ai-task/compose.development.env"
CONFIG = "com.docker.compose."
REVIEW = "B00106_SUCCESSOR_REVIEW_"
SOURCE = "AI_TASK_DEV_B00106_SOURCE_COMMIT"
VERSION_KEYS = {SOURCE, REVIEW + "PR", REVIEW + "HEAD", REVIEW + "MERGE",
                "AI_TASK_DEV_B00106_RELEASE_ID"}
OVERLAY = re.compile(r"staged-[a-f0-9]{8}/compose-(?:successor-staged|preserve-core-network|successor-owner-ready|hotfix)\.yml")
SHA = re.compile("[0-9a-f]{40}")


class Hold(Exception):
    pass


def require(condition, reason):
    if not condition:
        raise Hold(reason)


def output(*args):
    return subprocess.check_output(args, stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   timeout=35)


def docker(*args):
    return json.loads(output("docker", *args))


def protected(path):
    # Docker labels are inventory only. Accept regular, private files under
    # the fixed root-owned stage tree, never arbitrary label-supplied paths.
    require(path.is_relative_to(ROOT) and ".." not in path.parts, "PATH")
    for parent in path.parents:
        s = parent.lstat()
        require(stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and not s.st_mode & 0o022, "DIRECTORY")
    s = path.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid == 0 and s.st_nlink == 1
            and stat.S_IMODE(s.st_mode) in (0o400, 0o600) and 0 < s.st_size <= 65536, "FILE")
    return (s.st_dev, s.st_ino, s.st_mtime_ns, s.st_ctime_ns, s.st_size)


def layers(labels, base):
    require(labels[CONFIG+"project"] == NAME and labels[CONFIG+"service"] == "app"
            and labels[CONFIG+"project.environment_file"] == ENV, "PROJECT")
    original = labels[CONFIG+"project.config_files"].split(",")
    expected = [str(Path(labels[CONFIG+"project.working_dir"]) / Path(f).name)
                if not os.path.isabs(f) else f for f in base]
    require(original[:len(base)] == expected, "BASE_LAYER_DRIFT")
    extra = original[len(base):]
    require(extra and len(extra) == len(set(extra)), "MISSING_OR_DUPLICATE_LAYER")
    for f in extra:
        require(f.startswith(str(ROOT)+"/") and OVERLAY.fullmatch(f[len(str(ROOT))+1:]), "UNRECOGNIZED_LAYER")
        protected(Path(f))
    return extra


def compose(files):
    opts = [item for path in files for item in ("-f", path)]
    cfg = docker("compose", "--env-file", ENV, *opts, "config", "--format", "json")
    require(cfg["name"] == NAME and set(cfg["services"]) == {"app"}, "PROJECT")
    svc = cfg["services"]["app"]
    require(svc["container_name"] == NAME, "TARGET")
    return cfg, svc


def env(lines):
    return dict(line.split("=", 1) for line in lines)


def check_shape(live, cfg, app):
    mounts = {(v["Destination"], v["Source"], v["Type"], not v["RW"]) for v in live["Mounts"]}
    binds = {(v["target"], v["source"], v["type"], bool(v.get("read_only"))) for v in app["volumes"]}
    nets = {cfg["networks"][key]["name"] for key in app["networks"]}
    ports = {(key, p["HostIp"], p["HostPort"]) for key, items in live["HostConfig"]["PortBindings"].items()
             for p in items}
    wanted = {(str(p["target"])+"/"+p["protocol"], p["host_ip"], str(p["published"])) for p in app["ports"]}
    require(binds == mounts and len(binds) == len(app["volumes"]), "MOUNTS")
    require(nets == set(live["NetworkSettings"]["Networks"]), "NETWORKS")
    require(ports == wanted, "PORTS")
    require(app["restart"] == live["HostConfig"]["RestartPolicy"]["Name"]
            and app["healthcheck"]["test"] == live["Config"]["Healthcheck"]["Test"], "HEALTH_POLICY")
    require(not app.get("privileged") and not app.get("cap_add") and not app.get("devices")
            and not app.get("entrypoint") and not app.get("command")
            and not any(app.get(k) for k in ("pid", "ipc", "network_mode", "user", "security_opt")), "SERVICE_POLICY")


def validate_env(before, after, expected):
    require(after["APP_ENV"] == after["NODE_ENV"] == "development" and
            after["PUBLIC_APP_BASE_URL"] == "https://dev-ai-task.cstlogistic.co.id", "DEV_ONLY")
    require(after.get("RUN_STARTUP_MIGRATIONS") == "false" and
            all(after.get(k) != "true" for k in ("AI_TASK_DEV_B00106_EXECUTE",
                "B00106_SUCCESSOR_COORDINATOR_ENABLED", "ISSUE1968_PANEL_HOLD_ENABLED",
                "AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED")), "ACTIVATION")
    require(before.keys() == after.keys() and all(before[k] == after[k] for k in before.keys()-VERSION_KEYS),
            "ENV_DRIFT")
    require(after.get("B00106_SUCCESSOR_RELEASE_ENABLED") == "true", "SUCCESSOR_DISABLED")
    require(after.get(REVIEW+"MERGE") == expected and
            SHA.fullmatch(after.get(SOURCE, "")) and after[SOURCE] == after.get(REVIEW+"HEAD")
            and re.fullmatch(r"[1-9][0-9]{0,8}", after.get(REVIEW+"PR", "")), "REVIEW_MISMATCH")


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def check_authority(target, expected):
    # This consistency check grants no authority. Runtime still authenticates
    # the full checkpoint, ledger, consent, archive, and fresh independent proof.
    plan_file, receipt_file = ROOT / "plan.json", ROOT / "exclusion.json"
    stamps = [protected(p) for p in (plan_file, receipt_file)]
    plan, raw = json.loads(plan_file.read_bytes()), receipt_file.read_bytes()
    receipt = json.loads(raw)
    require(stamps == [protected(p) for p in (plan_file, receipt_file)], "PLAN_CHANGED")
    require(plan["kind"] == "B00106_SUCCESSOR_ACTIVATION_PLAN" and
            receipt["kind"] == "B00106_ADMINISTRATIVE_EXCLUSION_RECEIPT" and
            all(x["version"] == 1 and x["environment"] == "CST-DEV" for x in (plan, receipt)) and
            all(receipt[k] is False for k in ("grantsAck", "grantsClaim", "grantsExecution")), "PLAN_TYPE")
    cfg = plan["config"]
    require(plan["exclusionReceiptSha256"] == digest(raw)
            and plan["successorId"] == receipt["successorId"]
            and receipt["configSha256"] == digest(json.dumps(cfg, sort_keys=True, separators=(",", ":")).encode()),
            "RECEIPT_MISMATCH")
    require(plan["mergeSha"] == receipt["mergeSha"] == expected and
            plan["candidateSha"] == receipt["candidateSha"] == cfg["sourceCommit"] == target[SOURCE] and
            cfg["releaseId"] == target["AI_TASK_DEV_B00106_RELEASE_ID"] and
            cfg["node"] == target["AI_TASK_DEV_B00106_NODE_BIN"] and
            cfg["model"] == target["AI_TASK_DEV_B00106_OPENAI_MODEL"] and cfg["provider"] == "openai",
            "PLAN_MISMATCH")


def verify_review(target, expected):
    # The same immutable-head review validator as the application.
    js = """import { readB00106RecoveryGithubReview } from
            './artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
            const [number, candidateSha, expectedMergeSha] = process.argv.slice(1);
            await readB00106RecoveryGithubReview({prNumber:Number(number),candidateSha,expectedMergeSha});"""
    try:
        output("node", "--input-type=module", "-e", js,
               target[REVIEW+"PR"], target[SOURCE], expected)
    except (OSError, subprocess.SubprocessError):
        raise Hold("REVIEW_UNAVAILABLE_OR_INVALID") from None


def plan(expected, env_file, base, built=False):
    require(SHA.fullmatch(expected) and env_file == ENV, "DEV_TARGET")
    # A failed Docker call is not evidence that this is a first deployment.
    ids = output("docker", "ps", "-aq", "--no-trunc", "--filter", "name=^/"+NAME+"$").split()
    installed = os.path.lexists(ROOT)
    if not ids:
        require(not installed, "ACTIVE_CONTAINER_REQUIRED")
        return ["BASE"]
    require(len(ids) == 1, "AMBIGUOUS_CONTAINER")
    live, = docker("inspect", "--type", "container", ids[0].decode())
    require(live["Name"] == "/"+NAME, "CONTAINER")
    labels = live["Config"]["Labels"]
    before = env(live["Config"]["Env"])
    if not installed:
        require(str(ROOT) not in labels.get(CONFIG+"project.config_files", "") and
                not any(k.startswith("B00106_SUCCESSOR_") for k in before), "ACTIVATION_ROOT_MISSING")
        return ["BASE"]
    require(live["State"]["Health"]["Status"] == "healthy", "ACTIVE_NOT_HEALTHY")
    extra = layers(labels, base)
    current, = docker("image", "inspect", live["Image"])
    defaults = env(current["Config"]["Env"])
    cfg, old = compose(base + extra)
    check_shape(live, cfg, old)
    require(old["image"] == live["Config"]["Image"] and
            {**defaults, **old["environment"]} == before, "ACTIVE_DRIFT")
    running = output("docker", "exec", live["Id"], "cat",
                     "/app/artifacts/api-server/dist/build-sha").decode().strip()
    require(SHA.fullmatch(running) and before.get(REVIEW+"MERGE") == running and
            before.get(REVIEW+"HEAD") == before.get(SOURCE), "ACTIVE_BINDING")
    require(SHA.fullmatch(before.get(SOURCE, "")) and before["NODE_ENV"] == "development"
            and before["APP_ENV"] == "development", "ACTIVE_SOURCE")
    if running == expected:
        validate_env(before, before, expected)
        check_authority(before, expected)
        return ["CURRENT"]

    # Only an independently provisioned, version-specific final overlay can
    # change the reviewed source and release pins. Never copy old consent.
    plan_path = ROOT / "plan.json"
    protected(plan_path)
    proposed = json.loads(plan_path.read_bytes())
    require(proposed.get("mergeSha") == expected, "TRANSITION_REQUIRED")
    head = proposed["candidateSha"]
    require(SHA.fullmatch(head) and head != before[SOURCE], "NEW_REVIEW_REQUIRED")
    nxt = ROOT / ("staged-" + head[:8]) / "compose-hotfix.yml"
    protected(nxt)
    require(str(nxt) not in extra, "STAGE_REUSE")
    extra.append(str(nxt))
    cfg, new = compose(base + extra)
    check_shape(live, cfg, new)
    # An overlay must not introduce new runtime directives or change the
    # build context. Bind the running tag to its original image for rollback.
    require({k:v for k,v in new.items() if k not in ("environment","image")} ==
            {k:v for k,v in old.items() if k not in ("environment","image")}, "SERVICE_DRIFT")
    require(new["image"] != old["image"] and
            re.fullmatch(r"ai-task-hub:dev-[a-z0-9._-]+", new["image"]) and
            expected[:8] in new["image"], "DISTINCT_IMAGE_REQUIRED")
    rollback, = docker("image", "inspect", old["image"])
    require(rollback["Id"] == live["Image"], "ROLLBACK_IMAGE")
    if built:
        image, = docker("image", "inspect", new["image"])
        require(image["Id"] != live["Image"], "IMAGE_NOT_REPLACED")
        defaults = env(image["Config"]["Env"])
    target = {**defaults, **new["environment"]}
    validate_env(before, target, expected)
    check_authority(target, expected)
    verify_review(target, expected)
    # Compare identities a second time after the build. No rendered secrets
    # or approval documents are returned to the shell.
    identities = [protected(Path(p)) for p in [*extra, plan_path, ROOT / "exclusion.json"]]
    fingerprint = digest(json.dumps(identities).encode())
    return ["PRESERVE "+live["Id"]+" "+new["image"]+" "+fingerprint, *extra]


def main(args):
    try:
        phase, expected, env_file, *opts = args
        require(phase in ("before", "after") and opts and len(opts) % 2 == 0
                and all(k == "-f" for k in opts[::2]), "ARGUMENTS")
        result = plan(expected, env_file, opts[1::2], phase == "after")
        print(*result, sep="\n")
        return 0
    except Hold as exc:
        code = str(exc)
    except Exception:
        # Never print errors from parsers, Docker or the GitHub validator.
        code = "INSPECTION_FAILED"
    print("DEV_COMPOSE_HOLD_"+code, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
