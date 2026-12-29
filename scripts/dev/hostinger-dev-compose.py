"""Read-only DEV deployment planner. Stdout contains a decision and validated layer paths.
Never store or log a Docker inspection, resolved config, or activation document.
"""
import hashlib
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
from urllib.parse import urlsplit, unquote

NAME = "ai-task-development"
ROOT = Path("/etc/ai-task/b00106-successor-activation")
ENV = "/etc/ai-task/compose.development.env"
CONFIG = "com.docker.compose."
REVIEW = "B00106_SUCCESSOR_REVIEW_"
SOURCE = "AI_TASK_DEV_B00106_SOURCE_COMMIT"
VERSION_KEYS = {SOURCE, REVIEW + "PR", REVIEW + "HEAD", REVIEW + "MERGE",
                "AI_TASK_DEV_B00106_RELEASE_ID", "B00106_SUCCESSOR_SOURCE_MERGE"}
OVERLAY = re.compile(r"staged-[a-f0-9]{8}/compose-(?:successor-staged|preserve-core-network|successor-owner-ready|hotfix)\.yml")
SHA = re.compile("[0-9a-f]{40}")
HOLD_ROOT = Path("/etc/ai-task/dev-independent-release")
# Retain the original historical backup for compatibility; subsequent transitions
# use immutable backups addressed by the prior manifest digest.
LEGACY_REPLACEMENT_EXCLUSION_BACKUP = ROOT / "replacement-exclusion.json.backup.20261221T183354Z"
HOLD_LAYER = re.compile(r"release-[a-f0-9]{40}/compose-hold\.yml")
# Exact pre-existing CST-DEV root overlays mounted before successor/hold layers.
# Fixed filenames only: no caller-supplied paths or wildcard directories.
APPROVED_EXTERNAL_LAYERS = {
    "/etc/ai-task/b00106-owner-otp/compose-otp-disabled-stage.yml": Path("/etc/ai-task/b00106-owner-otp"),
    "/etc/ai-task/b00106-owner-otp/compose-otp-consent-dev.yml": Path("/etc/ai-task/b00106-owner-otp"),
    "/etc/ai-task/b00106-owner-otp/compose-review-renewal-dev.yml": Path("/etc/ai-task/b00106-owner-otp"),
    "/etc/ai-task/issue1947-preconsent/compose-preconsent-disabled-stage.yml": Path("/etc/ai-task/issue1947-preconsent"),
}
HOLD_MARKER = "AI_TASK_DEV_B00106_ADMIN_HOLD"
# Only narrow, explicitly OFF action switches may change. Preserve authentication,
# all B001-06 version pins, protected custody, mounts, and unrelated settings.
HOLD_OFF = frozenset("""
AI_TASK_DEV_B00106_ENABLED AI_TASK_DEV_B00106_EXECUTE
AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED
AI_TASK_DEV_B00106_POSTNATIVE_ENABLED AI_TASK_DEV_B00106_POSTNATIVE_ORIGIN_ENABLED
AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED
AI_TASK_DEV_B00106_POSTNATIVE_RESULT_ENABLED AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED
AI_TASK_DEV_B00106_RETRY1_ENABLED AI_TASK_DEV_B00106_WORKER_EXECUTE
AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED B00106_ARCHIVAL_ADMIN_APPLY_ENABLED
B00106_ARCHIVAL_ADMIN_ENABLED B00106_CONFIRMED_CONSENT_STAGE_ENABLED
B00106_EVENT13_WRITER_CONNECT_ENABLED B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED
B00106_EXPIRED_INITIAL_ADMIN_ENABLED B00106_HOST_EXECUTE
B00106_LINUX_FIXED_DB_ADAPTER_ENABLED B00106_LINUX_OS_ADMISSION_ENABLED
B00106_OWNER_IDENTITY_OTP_ENABLED B00106_OWNER_OTP_HTTP_BINDING_ENABLED
B00106_OWNER_OTP_ISSUE_ENABLED B00106_RECOVERY_OTP_HTTP_ENABLED
B00106_RECOVERY_PLAN_ENABLED B00106_REPLACEMENT_RUNTIME_ENABLED
B00106_REVIEW_RENEWAL_ENABLED B00106_SINGLE_OPENCLAW_REVIEW_ENABLED
B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED B00106_SUCCESSOR_COORDINATOR_ENABLED
B00106_SUCCESSOR_LIFECYCLE_ENABLED B00106_SUCCESSOR_OTP_HTTP_ENABLED
B00106_SUCCESSOR_RECEIVER_EXECUTE B00106_SUCCESSOR_RELEASE_ENABLED
B00106_SUCCESSOR_RUNTIME_ENABLED B00106_REPLACEMENT_ARCHIVE_READ_ENABLED
B00106_REPLACEMENT_SCOPE_READ_ENABLED B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED
""".split())
HOLD_AUTHORITY_FILES = ("plan.json", "exclusion.json", "replacement-exclusion.json")

# A dedicated read-only G3 observer lane, separate from every old
# execution/consent activation. It can never change historical review pins.
G3_OBSERVER_FLAG = "B00106_GENERATION3_OBSERVER_ENABLED"
G3_OBSERVER_PINS = frozenset(("B00106_GENERATION3_REVIEW_PR", "B00106_GENERATION3_REVIEW_HEAD",
                             "B00106_GENERATION3_REVIEW_MERGE"))
G3_OBSERVER_OFF = frozenset(("B00106_GENERATION3_RUNTIME_ENABLED", "B00106_R11_ADMIN_ENABLED",
                            "B00106_R11_ADMIN_APPLY_ENABLED"))
G3_OBSERVER_KEYS = G3_OBSERVER_OFF | G3_OBSERVER_PINS | {G3_OBSERVER_FLAG}
G3_RUNTIME_ON = frozenset(("B00106_GENERATION3_RUNTIME_ENABLED", "B00106_GENERATION3_RESERVATION_ENABLED",
                          "B00106_GENERATION3_EXECUTION_ENABLED", "B00106_GENERATION3_RECEIVER_ENABLED"))
G3_RUNTIME_PINS = frozenset("B00106_GENERATION3_RUNTIME_REVIEW_PR B00106_GENERATION3_RUNTIME_REVIEW_HEAD B00106_GENERATION3_RUNTIME_REVIEW_MERGE B00106_GENERATION3_CONSENT_PR B00106_GENERATION3_CONSENT_HEAD B00106_GENERATION3_CONSENT_BASE_SHA B00106_GENERATION3_CONSENT_DEPLOYED_SHA B00106_GENERATION3_CONSENT_DEADLINE B00106_GENERATION3_RELEASE_ID B00106_GENERATION3_OPENAI_MODEL B00106_GENERATION3_NODE_BIN".split())
G3_REPAIR_PINS = frozenset("B00106_GENERATION3_REPAIR_REVIEW_PR B00106_GENERATION3_REPAIR_REVIEW_HEAD B00106_GENERATION3_REPAIR_REVIEW_MERGE".split())
# Renewal is a distinct consent lane, never an implicit extension of the
# consumed repair manifest. Reject pins without the dedicated exact manifest.
G3_RENEWAL_PREFIX = "B00106_GENERATION3_CONTINUATION_RENEWAL_"
G3_RENEWAL_FIELD = "b00106Generation3ContinuationRenewal"
G3_RENEWAL_PINS = frozenset(G3_RENEWAL_PREFIX + k for k in
    ("RELEASE_PR","RELEASE_HEAD","RELEASE_MERGE","CONSENT_PR","CONSENT_HEAD","DEADLINE"))
G3_CONTINUATION_PINS = frozenset("B00106_GENERATION3_CONTINUATION_REVIEW_" + k for k in ("PR","HEAD","MERGE"))
G3_RUNTIME_KEYS = G3_RUNTIME_ON | G3_RUNTIME_PINS | G3_REPAIR_PINS | G3_OBSERVER_KEYS
G3_RENEWAL_KEYS = G3_RUNTIME_KEYS | G3_RENEWAL_PINS | G3_CONTINUATION_PINS
G3_RESERVE_FLAG = "B00106_GENERATION3_RESERVATION_ENABLED"


# Exact singleton activation is separate from B001-06 authority. No other env
# keys, mounts, network changes or permissions may be admitted by this lane.
JOB08_KEYS = frozenset("""
JOB08_DEV_ENABLED JOB08_DEV_JOB_ID JOB08_DEV_RELEASE_SHA JOB08_DEV_CORE_RELEASE_SHA
JOB08_DEV_HUB_DB_URL JOB08_DEV_RECEIVER_DB_URL JOB08_DEV_DB_CA_PEM
JOB08_DEV_RECEIVER_TOKEN JOB08_DEV_EXIT_PUBLIC_KEY_PEM JOB08_DEV_EXIT_PUBLIC_KEY_SHA256
JOB08_DEV_ACTIVATION_DEADLINE
""".split())
JOB08_GITHUB_KEY = "JOB08_DEV_GITHUB_OWNER_PROOF_SHA256"
JOB08_OFF = frozenset(("AI_DISPATCHER_ENABLED", "AI_DEV_SAFE_WORKERS_ENABLED",
                       "AI_PRODUCTION_WORKERS_ALLOWED"))
JOB08_UUID = re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}")

B00106_CLICK_FLAG = "B00106_REPLACEMENT_CLICK_REVIEW_ENABLED"
B00106_CLICK_KIND = "CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2"
B00106_SOURCE_MERGE = "B00106_SUCCESSOR_SOURCE_MERGE"
B00106_REFRESH_CONSENT_PR = "B00106_REPLACEMENT_REFRESH_CONSENT_PR"
B00106_REFRESH_CONSENT_HEAD = "B00106_REPLACEMENT_REFRESH_CONSENT_HEAD"
B00106_REFRESH_DEADLINE = "B00106_REPLACEMENT_REFRESH_DEADLINE"
B00106_REFRESH_DEPLOYED_SHA = "B00106_REPLACEMENT_REFRESH_DEPLOYED_SHA"
B00106_REFRESH_CONSENT_BASE_SHA = "B00106_REPLACEMENT_REFRESH_CONSENT_BASE_SHA"
B00106_REFRESH_ON = {
    "AI_TASK_DEV_B00106_ENABLED": "true",
    "AI_TASK_DEV_B00106_EXECUTE": "true",
    "B00106_SUCCESSOR_RELEASE_ENABLED": "true",
    "B00106_SUCCESSOR_RUNTIME_ENABLED": "true",
    "B00106_SUCCESSOR_LIFECYCLE_ENABLED": "true",
    "B00106_SUCCESSOR_RECEIVER_EXECUTE": "true",
    "B00106_REPLACEMENT_RUNTIME_ENABLED": "true",
    "B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED": "true",
}
B00106_REFRESH_KEYS = frozenset(set(B00106_REFRESH_ON) | {
    B00106_SOURCE_MERGE, B00106_REFRESH_CONSENT_PR,
    B00106_REFRESH_CONSENT_HEAD, B00106_REFRESH_DEADLINE, B00106_REFRESH_DEPLOYED_SHA,
    B00106_REFRESH_CONSENT_BASE_SHA,
})
# A one-release, disable-only transition. This is deliberately the exact set
# already observed active on CST-DEV; it can never turn any flag on.
B00106_DISABLE_ONLY_KEYS = frozenset(B00106_REFRESH_ON)
B00106_DISABLE_ONLY_CONSENT_REF = "owner-chat-approval-2026-12-22"
B00106_REFRESH_FIXED = {
    "kind": "CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1",
    "purpose": "master483-job05-b00106",
    "intent": "AUTHORIZE_ONE_BLOCKED_REPLACEMENT_AND_ONE_RECOVERY_TO_FINAL_ACK",
    "authorizationScope": "ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE",
    "maxReservations": 1, "maxInitialClaims": 1, "maxFailures": 1,
    "maxRecoveryClaims": 1, "maxSolutions": 1, "maxResults": 1,
    "maxFinalAcks": 1, "maxAcceptances": 1,
    "globalWorkers": False, "productionChanges": False,
    "environment": "CST-DEV", "projectRef": "xssrfshdrtdfupgqwfdw",
    "batchId": "cca69bba-0582-474b-aec8-1c478afbf09e", "jobKey": "B001-06",
    "parentJobId": "978fd789-c82f-487a-8a6c-ba5039f0bf5c",
    "archivedJobId": "279452c5-0ba9-4ddc-8666-b4bd6aa58819",
    "replacementJobId": "6e65c1b6-1881-4d1d-9804-ad9a188bfe0a",
    "priorCandidateSha": "52390b9007385ae152372f51cb05b5a50bec763b",
    "priorManifestSha256": "1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a",
    "priorConfirmationRecordSha256": "ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db",
    "priorHistoricalReceiptSha256": "d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb",
}
B00106_REFRESH_DYNAMIC = frozenset({
    "deployedSha", "consentBaseSha", "candidateSha", "mergeSha", "manifestSha256", "exclusionSha256",
    "reviewEvidenceSha256", "parentHistorySha256", "archiveHistorySha256",
    "predecessorAcceptanceSha256", "deadline",
})
B00106_REFRESH_STATEMENT_KEYS = frozenset(B00106_REFRESH_FIXED) | B00106_REFRESH_DYNAMIC


# Reviewed CST-DEV installation only; these identifiers are not secrets.
AUTH_ENV = {"B00106_GITHUB_APP_REVIEW_AUTH_ENABLED": "true",
            "B00106_GITHUB_APP_ID": "6283799",
            "B00106_GITHUB_APP_INSTALLATION_ID": "194490953"}
AUTH_SOURCE = "/etc/ai-task/b00106-github-review-app/runtime/b00106-github-review-app-key"
AUTH_ROOT_DIR = "/run/credentials/b00106-github-review-root"
AUTH_TARGET = "/run/credentials/b00106-github-review-app-key"
AUTH_MOUNT = {"type": "bind", "source": AUTH_SOURCE, "target": AUTH_TARGET,
              "read_only": True, "bind": {}}  # Compose 2.40 normalizes explicit false to an empty bind mapping.
AUTH_BIND = (AUTH_TARGET, AUTH_SOURCE, "bind", True)



# Dedicated inventory-only lane; no worker, database write or release grant.
VPS_FIELD = "vpsStorageReadOnly"
VPS_PROJECT = "xssrfshdrtdfupgqwfdw"
VPS_PUBLISHED = "/var/lib/cst-dev-vps-storage-published"
VPS_CREDS = "/etc/ai-task/dev-storage/runtime"
VPS_DEST = "/run/cst-dev-vps-storage"
VPS_CRED_DEST = "/run/cst-dev-vps-storage-credentials"
VPS_ENV = {
    "VPS_STORAGE_INVENTORY_READONLY_ENABLED": "true",
    "VPS_STORAGE_CREDENTIAL_MODE": "files",
    "VPS_STORAGE_EXPECTED_PROJECT_ID": VPS_PROJECT,
    "VPS_STORAGE_INVENTORY_PATH": VPS_DEST + "/inventory.json",
    "VPS_STORAGE_IDENTITY_READER_URL_DEV_FILE": VPS_CRED_DEST + "/reader.dsn",
    "VPS_STORAGE_IDENTITY_READER_CA_FILE": VPS_CRED_DEST + "/reader-ca.pem",
    "VPS_STORAGE_TRUSTED_GOOGLE_AUTH_USER_IDS_FILE": VPS_CRED_DEST + "/google-uids",
}
VPS_FILES = {"reader.dsn": 4096, "reader-ca.pem": 65536, "google-uids": 4096}
VPS_MOUNTS = [
    {"type":"bind", "source":source, "target":target,
     "read_only":True, "bind":{}}  # Explicit create_host_path: false normalizes to {}.
    for source,target in [(VPS_PUBLISHED,VPS_DEST),(VPS_CREDS,VPS_CRED_DEST)]
]
VPS_BINDS = {(v["target"],v["source"],"bind",True) for v in VPS_MOUNTS}
VPS_OWNER_FIELD = "vpsStorageOwnerApproval"
VPS_OWNER_TRUST_SOURCE = "/etc/ai-task/vps-storage-deletion/runtime/trusted-keys.json"
VPS_OWNER_TRUST_DIR = "/etc/ai-task/vps-storage-deletion/runtime"
VPS_OWNER_RECEIPTS = "/var/lib/cst-dev-vps-storage-api-receipts"
VPS_OWNER_TRUST_DEST = "/run/cst-dev-vps-storage-owner-trust"
VPS_OWNER_RECEIPT_DEST = "/run/cst-dev-vps-storage-owner-receipts"
VPS_OWNER_KEY_ID = "owner-vps-storage-dell-20261228"
VPS_OWNER_FINGERPRINT = "3da1b60de429a6c3ebfccde90004b41dc87a5813505f580437ea26cc79de1233"
VPS_OWNER_ENV = {
    "VPS_STORAGE_OWNER_APPROVAL_ENABLED": "true",
    "VPS_STORAGE_OWNER_TRUST_PATH": VPS_OWNER_TRUST_DEST + "/trusted-keys.json",
    "VPS_STORAGE_OWNER_KEY_ID": VPS_OWNER_KEY_ID,
    "VPS_STORAGE_OWNER_RECEIPT_DIR": VPS_OWNER_RECEIPT_DEST,
}
# `docker compose config --format json` omits an empty `bind: {}` object.
# Compare the normalized effective mount shape, not the source YAML spelling.
VPS_OWNER_MOUNTS = [
    {"type":"bind","source":VPS_OWNER_TRUST_DIR,"target":VPS_OWNER_TRUST_DEST,"read_only":True},
    {"type":"bind","source":VPS_OWNER_RECEIPTS,"target":VPS_OWNER_RECEIPT_DEST},
]
VPS_OWNER_BINDS = {(v["target"],v["source"],"bind",bool(v.get("read_only",False))) for v in VPS_OWNER_MOUNTS}
VPS_OWNER_VERIFIER_FIELD = "vpsStorageOwnerHostVerifier"
VPS_OWNER_EXECUTOR_FIELD = "vpsStorageOwnerWorktreeExecutor"
VPS_OWNER_EXECUTOR_ENV = {"VPS_STORAGE_OWNER_WORKTREE_EXECUTOR_ENABLED": "true"}
VPS_OWNER_EXECUTOR_TARGET = "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985"
VPS_OWNER_EXECUTOR_BRANCH = "fix/audit-pr912-definition-parity-20261213"
VPS_OWNER_EXECUTOR_HEAD = "4147c09e42c02527524deb272fe9d937b1f32dc3"
VPS_OWNER_EXECUTOR_MERGE = "b7b2a4ecbbf27f7dd6c7e32105c2874bb056b9aa"
VPS_OWNER_VERIFIER_DIR = "/run/cst-dev-vps-storage-owner-verifier"
VPS_OWNER_VERIFIER_DEST = VPS_OWNER_VERIFIER_DIR
VPS_OWNER_VERIFIER_MOUNT = {
    "type": "bind", "source": VPS_OWNER_VERIFIER_DIR,
    "target": VPS_OWNER_VERIFIER_DEST, "read_only": True, "bind": {}
}
VPS_OWNER_VERIFIER_BIND = (
    VPS_OWNER_VERIFIER_DEST, VPS_OWNER_VERIFIER_DIR, "bind", True
)
VPS_OWNER_VERIFIER_FILES = {
    "/usr/local/lib/cst-dev-vps-storage/inventory.py": "4322d47fcfa9d5751b2d90cda0ae8480ec704636d109ac800b82e0f2ae245091",
    "/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py": "e6a424f6723a5f50d01aefe99792a659027cf93c00640143b43d4c7df6d48030",
    "/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py": "329834464cce577fc8e85a7f6b1138a40ddfb6f6f7a4c63cf0d0448522ee525b",
    "/usr/local/lib/cst-dev-vps-storage/owner-host-executor.py": "c6685a2bd84bbc7913947ba32f5ab46849f069623b16ac6ffb6de8ab22d58b1a",
    "/etc/systemd/system/cst-dev-vps-storage-owner-verifier.service": "d5e991e9782511be6d6a967daa6e4f30dc7b4a1ba1b83cdae7ffb1c2b7b79304",
}
VPS_OWNER_VERIFIER_LEGACY_FILES = {
    "/usr/local/lib/cst-dev-vps-storage/inventory.py": "4322d47fcfa9d5751b2d90cda0ae8480ec704636d109ac800b82e0f2ae245091",
    "/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py": "e6a424f6723a5f50d01aefe99792a659027cf93c00640143b43d4c7df6d48030",
    "/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py": "65604ce825ebc117f297cfae4aa6241f872f9246a868e35228e8479e8cfc6b66",
    "/etc/systemd/system/cst-dev-vps-storage-owner-verifier.service": "19f8fbe28e10a580fd6b9cda5a18a3266d566e3d24c7fae5311e5d3481f3d27f",
}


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


def protected_file(path, root):
    # Docker labels are inventory only. Accept regular, private files under
    # the fixed root-owned stage tree, never arbitrary label-supplied paths.
    require(path.is_relative_to(root) and ".." not in path.parts, "PATH")
    for parent in path.parents:
        s = parent.lstat()
        require(stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and not s.st_mode & 0o022, "DIRECTORY")
    s = path.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid == 0 and s.st_nlink == 1
            and stat.S_IMODE(s.st_mode) in (0o400, 0o600) and 0 < s.st_size <= 65536, "FILE")
    return (s.st_dev, s.st_ino, s.st_mtime_ns, s.st_ctime_ns, s.st_size)


def protected(path):
    return protected_file(path, ROOT)


def protected_hold(path):
    return protected_file(path, HOLD_ROOT)


def hold_layer(path):
    return path.startswith(str(HOLD_ROOT)+"/") and HOLD_LAYER.fullmatch(path[len(str(HOLD_ROOT))+1:]) is not None


def layers(labels, base):
    require(labels[CONFIG+"project"] == NAME and labels[CONFIG+"service"] == "app"
            and labels[CONFIG+"project.environment_file"] == ENV, "PROJECT")
    original = labels[CONFIG+"project.config_files"].split(",")
    expected = [str(Path(labels[CONFIG+"project.working_dir"]) / Path(f).name)
                if not os.path.isabs(f) else f for f in base]
    require(original[:len(base)] == expected, "BASE_LAYER_DRIFT")
    extra = original[len(base):]
    require(extra and len(extra) == len(set(extra)), "MISSING_OR_DUPLICATE_LAYER")
    for i, f in enumerate(extra):
        if hold_layer(f):
            require(i == len(extra)-1 and i > 0, "HOLD_LAYER_ORDER")
            protected_hold(Path(f))
        elif f in APPROVED_EXTERNAL_LAYERS:
            # Validate against the exact owning root and root-owned immutable file.
            protected_file(Path(f), APPROVED_EXTERNAL_LAYERS[f])
        else:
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


def check_shape(live, cfg, app, add_auth=False, vps_delta=0, vps_owner_delta=0, vps_owner_verifier_delta=0):
    mounts = {(v["Destination"], v["Source"], v["Type"], not v["RW"]) for v in live["Mounts"]}
    binds = {(v["target"], v["source"], v["type"], bool(v.get("read_only"))) for v in app["volumes"]}
    nets = {cfg["networks"][key]["name"] for key in app["networks"]}
    ports = {(key, p["HostIp"], p["HostPort"]) for key, items in live["HostConfig"]["PortBindings"].items()
             for p in items}
    wanted = {(str(p["target"])+"/"+p["protocol"], p["host_ip"], str(p["published"])) for p in app["ports"]}
    allowed = mounts | {AUTH_BIND} if add_auth else mounts
    require(vps_delta in (-1, 0, 1) and vps_owner_delta in (-1, 0, 1)
            and vps_owner_verifier_delta in (-1, 0, 1)
            and not (vps_delta and add_auth) and not (vps_owner_delta and add_auth)
            and not (vps_owner_verifier_delta and add_auth), "VPS_SHAPE_DELTA")
    if vps_delta == 1:
        require(not (mounts & VPS_BINDS), "VPS_PRIOR_MOUNTS")
        allowed |= VPS_BINDS
    elif vps_delta == -1:
        require(VPS_BINDS <= mounts, "VPS_PRIOR_MOUNTS")
        allowed -= VPS_BINDS
    if vps_owner_delta == 1:
        require(not (mounts & VPS_OWNER_BINDS), "VPS_OWNER_PRIOR_MOUNTS")
        allowed |= VPS_OWNER_BINDS
    elif vps_owner_delta == -1:
        require(VPS_OWNER_BINDS <= mounts, "VPS_OWNER_PRIOR_MOUNTS")
        allowed -= VPS_OWNER_BINDS
    if vps_owner_verifier_delta == 1:
        require(VPS_OWNER_VERIFIER_BIND not in mounts, "VPS_OWNER_VERIFIER_PRIOR_MOUNT")
        allowed |= {VPS_OWNER_VERIFIER_BIND}
    elif vps_owner_verifier_delta == -1:
        require(VPS_OWNER_VERIFIER_BIND in mounts, "VPS_OWNER_VERIFIER_PRIOR_MOUNT")
        allowed -= {VPS_OWNER_VERIFIER_BIND}
    require(binds == allowed and len(binds) == len(app["volumes"]), "MOUNTS")
    require(nets == set(live["NetworkSettings"]["Networks"]), "NETWORKS")
    require(ports == wanted, "PORTS")
    require(app["restart"] == live["HostConfig"]["RestartPolicy"]["Name"]
            and app["healthcheck"]["test"] == live["Config"]["Healthcheck"]["Test"], "HEALTH_POLICY")
    require(not app.get("privileged") and not app.get("cap_add") and not app.get("devices")
            and not app.get("entrypoint") and not app.get("command")
            and not any(app.get(k) for k in ("pid", "ipc", "network_mode", "user", "security_opt")), "SERVICE_POLICY")


def auth_state(settings, app):
    present = {k:v for k,v in settings.items() if k.startswith("B00106_GITHUB_APP_")}
    enabled = present == AUTH_ENV
    require(enabled or present in ({}, {"B00106_GITHUB_APP_REVIEW_AUTH_ENABLED": "false"}), "AUTH_SCOPE")
    related = [v for v in app["volumes"] if
               Path(AUTH_TARGET).is_relative_to(Path(v["target"])) or
               Path(v["target"]).is_relative_to(Path(AUTH_TARGET)) or
               v["source"] in (AUTH_SOURCE, AUTH_ROOT_DIR + "/" + Path(AUTH_TARGET).name)]
    require(related == ([AUTH_MOUNT] if enabled else []), "AUTH_MOUNT")
    if enabled:
        require(settings.get("CREDENTIALS_DIRECTORY", "/run/credentials") == "/run/credentials", "AUTH_DIRECTORY")
    return enabled


def key_identity(path, uid):
    p = Path(path)
    for parent in p.parents:
        st = parent.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid == 0 and not st.st_mode & 0o022, "AUTH_KEY_PARENT")
    require(stat.S_IMODE(p.parent.lstat().st_mode) == 0o700, "AUTH_KEY_PARENT")
    fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        st = os.fstat(fd)
        require(stat.S_ISREG(st.st_mode) and st.st_uid == uid and st.st_nlink == 1 and
                stat.S_IMODE(st.st_mode) == 0o400 and 256 <= st.st_size <= 32768, "AUTH_KEY_CUSTODY")
        raw = os.read(fd, 32769)
        end = p.lstat()
        stamp = lambda x: (x.st_dev, x.st_ino, x.st_uid, x.st_mode, x.st_size, x.st_mtime_ns, x.st_ctime_ns)
        require(len(raw) == st.st_size and stamp(st) == stamp(os.fstat(fd)) == stamp(end), "AUTH_KEY_CHANGED")
        return stamp(st), digest(raw)
    finally:
        os.close(fd)


def auth_custody():
    # Host reader and container node user have separate owner-only copies.
    # Neither credential nor its standalone digest is printed.
    runtime = key_identity(AUTH_SOURCE, 1000)
    host = key_identity(AUTH_ROOT_DIR + "/" + Path(AUTH_TARGET).name, 0)
    require(runtime[0][:2] != host[0][:2] and runtime[1] == host[1], "AUTH_KEY_MISMATCH")
    return runtime, host


def validate_env(before, after, expected, add_auth=False):
    require(after["APP_ENV"] == after["NODE_ENV"] == "development" and
            after["PUBLIC_APP_BASE_URL"] == "https://dev-ai-task.cstlogistic.co.id", "DEV_ONLY")
    require(after.get("RUN_STARTUP_MIGRATIONS") == "false" and
            all(after.get(k) != "true" for k in ("AI_TASK_DEV_B00106_EXECUTE", "B00106_SUCCESSOR_RECEIVER_EXECUTE",
                "B00106_SUCCESSOR_COORDINATOR_ENABLED", "ISSUE1968_PANEL_HOLD_ENABLED",
                "AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED")), "ACTIVATION")
    allowed = set(AUTH_ENV) if add_auth else set()
    prior = {k:v for k,v in before.items() if k not in allowed}
    proposed = {k:v for k,v in after.items() if k not in allowed}
    require(prior.keys() == proposed.keys() and all(prior[k] == proposed[k] for k in prior.keys()-VERSION_KEYS),
            "ENV_DRIFT")
    require(after.get("B00106_SUCCESSOR_RELEASE_ENABLED") == "true", "SUCCESSOR_DISABLED")
    require(after.get(REVIEW+"MERGE") == expected and
            SHA.fullmatch(after.get(SOURCE, "")) and after[SOURCE] == after.get(REVIEW+"HEAD")
            and re.fullmatch(r"[1-9][0-9]{0,8}", after.get(REVIEW+"PR", "")), "REVIEW_MISMATCH")


def validate_vps_manifest(spec):
    require(isinstance(spec, dict) and set(spec) == {"kind","grantsDeletion","credentialSha256"}
            and spec["kind"] == "CST_DEV_VPS_STORAGE_READONLY_V1"
            and spec["grantsDeletion"] is False
            and isinstance(spec["credentialSha256"], dict)
            and set(spec["credentialSha256"]) == set(VPS_FILES)
            and all(isinstance(x,str) and re.fullmatch(r"[a-f0-9]{64}",x)
                    for x in spec["credentialSha256"].values()), "VPS_MANIFEST")


def vps_related_mount(v):
    def intersects(a,b):
        a,b=Path(a),Path(b)
        return a.is_relative_to(b) or b.is_relative_to(a)
    return any(intersects(v["source"], m["source"]) or intersects(v["target"],m["target"])
               for m in VPS_MOUNTS + VPS_OWNER_MOUNTS + [VPS_OWNER_VERIFIER_MOUNT])


def vps_scope(settings, app, spec):
    actual = {k:v for k,v in settings.items() if k.startswith("VPS_STORAGE_") and not k.startswith("VPS_STORAGE_OWNER_")}
    related = [v for v in app["volumes"] if any(v == mount for mount in VPS_MOUNTS)]
    if spec is None:
        require(not actual and not related, "VPS_UNAPPROVED_SCOPE")
        return
    validate_vps_manifest(spec)
    require(actual == VPS_ENV and related == VPS_MOUNTS, "VPS_EXACT_ENV_OR_MOUNT")
    require(settings.get("NODE_ENV") == settings.get("APP_ENV") == "development"
            and settings.get(HOLD_MARKER) == "true"
            and settings.get("SUPABASE_URL_DEV", "").rstrip("/") == "https://"+VPS_PROJECT+".supabase.co"
            and settings.get("AI_TASK_DEV_EXPECTED_PROJECT_ID") in (None,VPS_PROJECT)
            and len(settings.get("SESSION_SECRET","")) >= 32
            and settings["SESSION_SECRET"] != "fallback-secret-change-in-production", "VPS_DEV_IDENTITY")


def vps_directory(path):
    p=Path(path)
    for parent in p.parents:
        st=parent.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode & 0o022, "VPS_DIRECTORY_PARENT")
    st=p.lstat()
    require(stat.S_ISDIR(st.st_mode) and (st.st_uid,st.st_gid,stat.S_IMODE(st.st_mode))==(0,1000,0o750),
            "VPS_DIRECTORY_CUSTODY")
    return (st.st_dev,st.st_ino,st.st_uid,st.st_gid,st.st_mode)


def vps_read_file(path, limit):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        st=os.fstat(fd)
        require(stat.S_ISREG(st.st_mode) and st.st_nlink==1
                and (st.st_uid,st.st_gid,stat.S_IMODE(st.st_mode))==(0,1000,0o640)
                and 0<st.st_size<=limit, "VPS_FILE_CUSTODY")
        raw=os.read(fd,limit+1)
        end=os.fstat(fd)
        sig=lambda x:(x.st_dev,x.st_ino,x.st_mode,x.st_uid,x.st_gid,x.st_nlink,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
        require(len(raw)==st.st_size and sig(st)==sig(end), "VPS_FILE_CHANGED")
        return raw,sig(st)
    finally:
        os.close(fd)


def vps_custody(spec):
    # No credential contents or individual digests leave the planner.
    validate_vps_manifest(spec)
    dirs=[vps_directory(VPS_PUBLISHED),vps_directory(VPS_CREDS)]
    require({p.name for p in Path(VPS_CREDS).iterdir()}==set(VPS_FILES), "VPS_CREDENTIAL_DIRECTORY_CONTENT")
    files={}
    stamps={}
    for name,limit in VPS_FILES.items():
        raw,stamp=vps_read_file(Path(VPS_CREDS)/name,limit)
        require(digest(raw)==spec["credentialSha256"][name], "VPS_CREDENTIAL_DIGEST")
        files[name]=raw
        stamps[name]=stamp
    url=urlsplit(files["reader.dsn"].decode("utf8").strip())
    require(url.scheme in ("postgres","postgresql") and url.hostname=="aws-1-ap-southeast-2.pooler.supabase.com"
            and url.port==5432 and url.username=="ai_task_vps_identity_reader_dev."+VPS_PROJECT
            and len(unquote(url.password or ""))>=24 and url.path=="/postgres"
            and not url.query and not url.fragment, "VPS_SCOPED_READER")
    require(b"-----BEGIN CERTIFICATE-----" in files["reader-ca.pem"]
            and b"-----END CERTIFICATE-----" in files["reader-ca.pem"], "VPS_CA")
    uids=files["google-uids"].decode("ascii").strip().split(",")
    require(1<=len(uids)<=4 and len(set(uids))==len(uids)
            and all(re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}",u) for u in uids),
            "VPS_GOOGLE_UIDS")
    raw,_=vps_read_file(Path(VPS_PUBLISHED)/"inventory.json",2_000_000)
    data=json.loads(raw)
    date=datetime.fromisoformat(data["generatedAt"])
    require(data["readOnly"] is True and date.tzinfo is not None
            and -timedelta(minutes=5)<=datetime.now(timezone.utc)-date<=timedelta(hours=3)
            and isinstance(data["categories"],list) and len(data["categories"])<=20
            and all(isinstance(c["items"],list) and len(c["items"])<=3000
                    and all(r["protected"] is True for r in c["items"]) for c in data["categories"]),
            "VPS_INVENTORY_PROTECTION")
    require(dirs==[vps_directory(VPS_PUBLISHED),vps_directory(VPS_CREDS)], "VPS_DIRECTORY_CHANGED")
    # The inventory inode may refresh atomically while the app is being built.
    # Only custody directory identity and exact credential files are pinned.
    return dirs,stamps


def vps_owner_directory(path, expected):
    p=Path(path)
    for parent in p.parents:
        st=parent.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode & 0o022, "VPS_OWNER_DIRECTORY_PARENT")
    st=p.lstat()
    require(stat.S_ISDIR(st.st_mode) and (st.st_uid,st.st_gid,stat.S_IMODE(st.st_mode))==expected,
            "VPS_OWNER_DIRECTORY_CUSTODY")
    return (st.st_dev,st.st_ino,st.st_uid,st.st_gid,st.st_mode)


def vps_owner_custody(spec):
    require(isinstance(spec,dict) and set(spec)=={"kind","keyId","fingerprintSha256","trustConfigSha256","grantsDeletion"}
            and spec["kind"]=="CST_DEV_VPS_STORAGE_OWNER_APPROVAL_V1"
            and spec["keyId"]==VPS_OWNER_KEY_ID
            and spec["fingerprintSha256"]==VPS_OWNER_FINGERPRINT
            and re.fullmatch(r"[a-f0-9]{64}",spec["trustConfigSha256"] or "")
            and spec["grantsDeletion"] is False,"VPS_OWNER_MANIFEST")
    trust_dir=vps_owner_directory(Path(VPS_OWNER_TRUST_DIR),(0,1000,0o750))
    receipt_dir=vps_owner_directory(Path(VPS_OWNER_RECEIPTS),(1000,1000,0o700))
    require({p.name for p in Path(VPS_OWNER_TRUST_DIR).iterdir()}=={"trusted-keys.json"},
            "VPS_OWNER_TRUST_DIRECTORY_CONTENT")
    receipt_entries=list(Path(VPS_OWNER_RECEIPTS).iterdir())
    require(len(receipt_entries)<=10000 and all(
        stat.S_ISREG(p.lstat().st_mode) and p.lstat().st_uid==1000 and p.lstat().st_gid==1000
        and p.lstat().st_nlink==1 and stat.S_IMODE(p.lstat().st_mode)==0o600
        and p.lstat().st_size<=65536 for p in receipt_entries),"VPS_OWNER_RECEIPT_DIRECTORY_CONTENT")
    raw,stamp=vps_read_owner_trust(Path(VPS_OWNER_TRUST_SOURCE))
    require(digest(raw)==spec["trustConfigSha256"],"VPS_OWNER_TRUST_DIGEST")
    try:
        data=json.loads(raw)
        require(data.get("version")==1 and data.get("environment")=="CST-DEV", "VPS_OWNER_TRUST_SCOPE")
        keys=data["keys"]
        entry=next(x for x in keys if x.get("keyId")==VPS_OWNER_KEY_ID)
        proc=subprocess.run(("openssl","pkey","-pubin","-inform","PEM","-outform","DER"),
                            input=entry["publicKeyPem"].encode(),stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL,timeout=5,check=True)
        fingerprint=hashlib.sha256(proc.stdout).hexdigest()
    except Exception:
        raise Hold("VPS_OWNER_TRUST_INVALID") from None
    require(fingerprint==VPS_OWNER_FINGERPRINT and entry.get("fingerprintSha256")==VPS_OWNER_FINGERPRINT,
            "VPS_OWNER_FINGERPRINT")
    require(trust_dir==vps_owner_directory(Path(VPS_OWNER_TRUST_DIR),(0,1000,0o750))
            and receipt_dir==vps_owner_directory(Path(VPS_OWNER_RECEIPTS),(1000,1000,0o700))
            and stamp==vps_read_owner_trust(Path(VPS_OWNER_TRUST_SOURCE))[1],"VPS_OWNER_CUSTODY_CHANGED")
    return trust_dir,receipt_dir,stamp


def vps_read_owner_trust(path):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        st=os.fstat(fd)
        require(stat.S_ISREG(st.st_mode) and st.st_nlink==1
                and (st.st_uid,st.st_gid,stat.S_IMODE(st.st_mode))==(0,1000,0o440)
                and 0<st.st_size<=65536,"VPS_OWNER_TRUST_FILE_CUSTODY")
        raw=os.read(fd,65537); end=os.fstat(fd)
        sig=lambda x:(x.st_dev,x.st_ino,x.st_mode,x.st_uid,x.st_gid,x.st_nlink,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
        require(len(raw)==st.st_size and sig(st)==sig(end),"VPS_OWNER_TRUST_FILE_CHANGED")
        return raw,sig(st)
    finally: os.close(fd)


def validate_vps_owner_verifier_manifest(spec):
    def source_map(files):
        return {
            "inventory.py":files["/usr/local/lib/cst-dev-vps-storage/inventory.py"],
            "owner-host-verifier.py":files["/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py"],
            "owner-host-verifier-server.py":files["/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py"],
            **({"owner-host-executor.py":files["/usr/local/lib/cst-dev-vps-storage/owner-host-executor.py"]}
               if "/usr/local/lib/cst-dev-vps-storage/owner-host-executor.py" in files else {}),
            "systemd-service":files["/etc/systemd/system/cst-dev-vps-storage-owner-verifier.service"],
        }
    legacy = source_map(VPS_OWNER_VERIFIER_LEGACY_FILES)
    current = source_map(VPS_OWNER_VERIFIER_FILES)
    require(isinstance(spec,dict) and set(spec)=={"kind","sourceSha256","grantsDeletion"}
            and spec["kind"]=="CST_DEV_VPS_STORAGE_OWNER_HOST_VERIFIER_V1"
            and spec["grantsDeletion"] is False
            and spec["sourceSha256"] in (legacy,current),
            "VPS_OWNER_VERIFIER_MANIFEST")


def validate_vps_owner_executor_manifest(spec):
    require(isinstance(spec,dict) and set(spec)=={
                "kind","target","operation","branch","head","mergeCommit",
                "maxOperations","requiresGoogleOwnerConfirmation","grantsBatchDeletion"}
            and spec["kind"]=="CST_DEV_VPS_STORAGE_OWNER_WORKTREE_EXECUTOR_V1"
            and spec["target"]==VPS_OWNER_EXECUTOR_TARGET
            and spec["operation"]=="git-worktree-remove-no-force"
            and spec["branch"]==VPS_OWNER_EXECUTOR_BRANCH
            and spec["head"]==VPS_OWNER_EXECUTOR_HEAD
            and spec["mergeCommit"]==VPS_OWNER_EXECUTOR_MERGE
            and spec["maxOperations"]==1
            and spec["requiresGoogleOwnerConfirmation"] is True
            and spec["grantsBatchDeletion"] is False,
            "VPS_OWNER_EXECUTOR_MANIFEST")


def vps_owner_verifier_custody(spec, executor_spec=None):
    validate_vps_owner_verifier_manifest(spec)
    if executor_spec is not None:
        validate_vps_owner_executor_manifest(executor_spec)
        require(spec["sourceSha256"]=={
            "owner-host-verifier.py":VPS_OWNER_VERIFIER_FILES["/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py"],
            "owner-host-verifier-server.py":VPS_OWNER_VERIFIER_FILES["/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py"],
            "owner-host-executor.py":VPS_OWNER_VERIFIER_FILES["/usr/local/lib/cst-dev-vps-storage/owner-host-executor.py"],
            "systemd-service":VPS_OWNER_VERIFIER_FILES["/etc/systemd/system/cst-dev-vps-storage-owner-verifier.service"]},
            "VPS_OWNER_EXECUTOR_REQUIRES_CURRENT_HOST_SOURCE")
    directory=Path(VPS_OWNER_VERIFIER_DIR)
    directory_stat=directory.lstat()
    require(stat.S_ISDIR(directory_stat.st_mode) and not stat.S_ISLNK(directory_stat.st_mode)
            and (directory_stat.st_uid,directory_stat.st_gid,stat.S_IMODE(directory_stat.st_mode))==(0,1000,0o750),
            "VPS_OWNER_VERIFIER_DIRECTORY")
    sock=directory/"verifier.sock"
    socket_stat=sock.lstat()
    require(stat.S_ISSOCK(socket_stat.st_mode)
            and (socket_stat.st_uid,socket_stat.st_gid,stat.S_IMODE(socket_stat.st_mode))==(0,1000,0o660),
            "VPS_OWNER_VERIFIER_SOCKET")
    state_stat=None
    if executor_spec is not None:
        state_dir=Path("/var/lib/cst-dev-vps-storage-execution")
        state_stat=state_dir.lstat()
        require(stat.S_ISDIR(state_stat.st_mode) and not stat.S_ISLNK(state_stat.st_mode)
                and (state_stat.st_uid,state_stat.st_gid,stat.S_IMODE(state_stat.st_mode))==(0,1000,0o700),
                "VPS_OWNER_EXECUTION_STATE_DIRECTORY")
    all_modes={
        "/usr/local/lib/cst-dev-vps-storage/inventory.py":0o644,
        "/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py":0o644,
        "/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py":0o755,
        "/usr/local/lib/cst-dev-vps-storage/owner-host-executor.py":0o644,
        "/etc/systemd/system/cst-dev-vps-storage-owner-verifier.service":0o644,
    }
    paths_by_name={
        "inventory.py":"/usr/local/lib/cst-dev-vps-storage/inventory.py",
        "owner-host-verifier.py":"/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py",
        "owner-host-verifier-server.py":"/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py",
        "owner-host-executor.py":"/usr/local/lib/cst-dev-vps-storage/owner-host-executor.py",
        "systemd-service":"/etc/systemd/system/cst-dev-vps-storage-owner-verifier.service",
    }
    file_stamps=[]
    for name,expected in spec["sourceSha256"].items():
        path=paths_by_name[name]
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        try:
            before=os.fstat(fd)
            raw=os.read(fd,2_000_001)
            after=os.fstat(fd)
            sig=lambda x:(x.st_dev,x.st_ino,x.st_mode,x.st_uid,x.st_gid,x.st_nlink,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
            require(stat.S_ISREG(before.st_mode) and before.st_uid==0 and before.st_gid==0
                    and before.st_nlink==1 and stat.S_IMODE(before.st_mode)==all_modes[path]
                    and len(raw)==before.st_size and sig(before)==sig(after)
                    and digest(raw)==expected,"VPS_OWNER_VERIFIER_SOURCE")
            file_stamps.append(sig(before))
        finally:
            os.close(fd)
    try:
        subprocess.run(("systemctl","is-active","--quiet","cst-dev-vps-storage-owner-verifier.service"),
                       stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                       timeout=5,check=True)
    except (OSError,subprocess.SubprocessError):
        raise Hold("VPS_OWNER_VERIFIER_SERVICE_INACTIVE") from None
    return (directory_stat.st_dev,directory_stat.st_ino,socket_stat.st_dev,socket_stat.st_ino,
            (state_stat.st_dev,state_stat.st_ino) if state_stat is not None else None,file_stamps)


def vps_owner_scope(settings,app,spec,verifier_spec=None,executor_spec=None):
    actual={k:v for k,v in settings.items() if k.startswith("VPS_STORAGE_OWNER_")}
    expected_sources={VPS_OWNER_TRUST_DIR,VPS_OWNER_RECEIPTS}
    expected_targets={VPS_OWNER_TRUST_DEST,VPS_OWNER_RECEIPT_DEST}
    if verifier_spec is not None:
        validate_vps_owner_verifier_manifest(verifier_spec)
        expected_sources.add(VPS_OWNER_VERIFIER_DIR)
        expected_targets.add(VPS_OWNER_VERIFIER_DEST)
    related=[v for v in app["volumes"] if v.get("source") in expected_sources
             or v.get("target") in expected_targets]
    normalized=[(v.get("type"),v.get("source"),v.get("target"),bool(v.get("read_only",False)))
                for v in related]
    expected=[(v["type"],v["source"],v["target"],bool(v.get("read_only",False)))
              for v in VPS_OWNER_MOUNTS]
    if verifier_spec is not None:
        expected.append((VPS_OWNER_VERIFIER_MOUNT["type"],VPS_OWNER_VERIFIER_MOUNT["source"],
                         VPS_OWNER_VERIFIER_MOUNT["target"],True))
    expected_env=dict(VPS_OWNER_ENV)
    if executor_spec is not None:
        validate_vps_owner_executor_manifest(executor_spec)
        require(verifier_spec is not None,"VPS_OWNER_EXECUTOR_REQUIRES_HOST_VERIFIER")
        expected_env.update(VPS_OWNER_EXECUTOR_ENV)
    if spec is None:
        require(not actual and not related and executor_spec is None,"VPS_OWNER_UNAPPROVED_SCOPE"); return
    require(actual==expected_env and normalized==expected,"VPS_OWNER_EXACT_ENV_OR_MOUNT")
    require(settings.get("NODE_ENV")==settings.get("APP_ENV")=="development"
            and settings.get(HOLD_MARKER)=="true","VPS_OWNER_DEV_ONLY")


def vps_owner_build_context_transition(old, new, owner_spec):
    old_build=old.get("build")
    new_build=new.get("build")
    if old_build==new_build:
        return False
    expected_root=str(Path(__file__).resolve().parents[2])
    expected=dict(old_build) if isinstance(old_build,dict) else None
    if expected is not None:
        expected["context"]=expected_root
    require(owner_spec is not None and expected is not None and new_build==expected,
            "VPS_OWNER_BUILD_CONTEXT")
    return True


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
        # Do not inherit caller-selected GitHub credentials or credential paths.
        clean = {k:v for k,v in os.environ.items() if not k.startswith("B00106_GITHUB_APP_")
                 and k != "CREDENTIALS_DIRECTORY"}
        clean.update(APP_ENV="development", NODE_ENV="development")
        if target.get("B00106_GITHUB_APP_REVIEW_AUTH_ENABLED") == "true":
            clean.update(AUTH_ENV, CREDENTIALS_DIRECTORY=AUTH_ROOT_DIR)
        subprocess.check_output(("node", "--input-type=module", "-e", js,
            target[REVIEW+"PR"], target[SOURCE], expected), env=clean,
            stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=35)
    except (OSError, subprocess.SubprocessError):
        raise Hold("REVIEW_UNAVAILABLE_OR_INVALID") from None



def validate_b00106_refresh_manifest(spec, expected, prior_merge_sha):
    require(isinstance(spec, dict) and set(spec) == {"consentPrNumber", "approvalHead", "statement"}
            and type(spec["consentPrNumber"]) is int and 1 <= spec["consentPrNumber"] <= 999999999
            and isinstance(spec["approvalHead"], str) and SHA.fullmatch(spec["approvalHead"]),
            "B00106_REFRESH_MANIFEST")
    statement = spec["statement"]
    require(isinstance(statement, dict) and set(statement) == B00106_REFRESH_STATEMENT_KEYS
            and statement.get("kind") in (B00106_REFRESH_FIXED["kind"], B00106_CLICK_KIND)
            and all(statement.get(k) == v for k, v in B00106_REFRESH_FIXED.items() if k != "kind")
            and statement.get("deployedSha") == prior_merge_sha
            and all(isinstance(statement.get(k), str) and SHA.fullmatch(statement[k])
                    for k in ("deployedSha", "consentBaseSha", "candidateSha", "mergeSha"))
            and statement["candidateSha"] != statement["priorCandidateSha"]
            and statement["candidateSha"] != statement["mergeSha"]
            and all(isinstance(statement.get(k), str) and re.fullmatch(r"[a-f0-9]{64}", statement[k])
                    for k in ("manifestSha256", "exclusionSha256", "reviewEvidenceSha256",
                              "parentHistorySha256", "archiveHistorySha256", "predecessorAcceptanceSha256"))
            and isinstance(statement.get("deadline"), str)
            and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z", statement["deadline"]),
            "B00106_REFRESH_STATEMENT")
    return spec


def verify_b00106_refresh_review(data, expected):
    spec = validate_b00106_refresh_manifest(data.get("b00106RefreshActivation"), expected, data["priorMergeSha"])
    js = """import {readFileSync} from 'node:fs';
            import {readRuntimeRefreshReview} from
              './artifacts/api-server/src/lib/b00106-refresh-review-dispatch.mjs';
            const x=JSON.parse(readFileSync(0,'utf8'));
            await readRuntimeRefreshReview({expected:x.statement,
              prNumber:x.consentPrNumber,approvalHead:x.approvalHead,consumedRepair:repair});"""
    try:
        clean = {k:v for k,v in os.environ.items() if not k.startswith("B00106_GITHUB_APP_")
                 and k != "CREDENTIALS_DIRECTORY"}
        clean.update(AUTH_ENV, APP_ENV="development", NODE_ENV="development",
                     CREDENTIALS_DIRECTORY=AUTH_ROOT_DIR,
                     B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED="true")
        clean[B00106_CLICK_FLAG] = "true" if spec["statement"]["kind"] == B00106_CLICK_KIND else "false"
        subprocess.run(("node", "--input-type=module", "-e", js),
                       input=json.dumps(spec).encode(), stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, env=clean, timeout=45, check=True)
    except (OSError, subprocess.SubprocessError):
        raise Hold("B00106_REFRESH_OWNER_REVIEW_UNAVAILABLE_OR_INVALID") from None


# Incident-specific continuation, not a reusable activation or a new consent.
R11_PRIOR_RELEASE = "a3195ca885d0408ff6f5fa3597463c710c4828ab"
R11_CONSUMED = {
    "kind": "CST_DEV_B00106_R11_CONSUMED_CONTINUATION_V1",
    "reservationReceiptId": "7699bebd-b27e-4a11-96bd-37bc9094021f",
    "reservationSha256": "7d27a10a8f363f9adb4bc50d86ac46d31dce94434fcd310001b8044067626a63",
    "refreshProofSha256": "19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a",
    "journalSha256": "fee28562990481c8d0e28490a47f1211a6b0b2757b52b0e41d1d8d264893b759",
}
R11_RECONCILED_RELEASE = "a98ba059e2bd2dbb2c78a5a04728c0e3ab02a801"
R11_RECONCILED = {**R11_CONSUMED, "kind": "CST_DEV_B00106_R11_CONSUMED_CONTINUATION_V2",
                  "journalSha256": "fad2bbe78635fab24783c7c2eb6fb8f5f7c93f48f497fa8d3a5cbf0e5a94a845"}
R11_OLD_DEPLOYED = "09f67d8481d5915a1d2959caa448bda3ac197fcd"
R11_HEAD = "ef05f8ad97ce44c5ba7362e3304a5413d4d02b01"

def validate_r11_continuation(data):
    continuation = data.get("b00106ConsumedContinuation")
    require((continuation == R11_CONSUMED and data.get("priorMergeSha") == R11_PRIOR_RELEASE)
            or (continuation == R11_RECONCILED and data.get("priorMergeSha") == R11_RECONCILED_RELEASE),
            "R11_CONTINUATION_EXACT")
    spec = validate_b00106_refresh_manifest(data.get("b00106RefreshActivation"), data["mergeSha"], R11_OLD_DEPLOYED)
    st = spec["statement"]
    require(spec["consentPrNumber"] == 549 and spec["approvalHead"] == R11_HEAD
            and st["kind"] == B00106_CLICK_KIND and st["consentBaseSha"] == R11_PRIOR_RELEASE
            and st["manifestSha256"] == "12dc8638b7e586793480a0f1a595bdd33fb15ae7ad83db009995d50f7441c513"
            and st["exclusionSha256"] == "34653c8fa9a8d723069474e88592082a6caff8504bbd562ac592d5ce8141369d"
            and st["deadline"] == "2026-12-22T14:47:21.806Z", "R11_CONTINUATION_CONSENT")
    return spec

def verify_r11_consumed_checkpoint(data, old_manifest):
    spec = validate_r11_continuation(data)
    continuation = data["b00106ConsumedContinuation"]
    require(old_manifest.get("b00106RefreshActivation") == spec
            and ((continuation == R11_CONSUMED and old_manifest.get("mergeSha") == R11_PRIOR_RELEASE
                  and "b00106ConsumedContinuation" not in old_manifest)
                 or (continuation == R11_RECONCILED and old_manifest.get("mergeSha") == R11_RECONCILED_RELEASE
                     and old_manifest.get("b00106ConsumedContinuation") == R11_CONSUMED)),
            "R11_PRIOR_RELEASE_CHANGED")
    journal = ROOT / "coordinator" / "6e65c1b6-1881-4d1d-9804-ad9a188bfe0a" / "state.json"
    stamp = protected(journal)
    require(digest(journal.read_bytes()) == continuation["journalSha256"], "R11_JOURNAL_CHANGED")
    socket = Path("/run/cst-b00106-recovery/read.sock")
    for parent in socket.parents:
        entry = parent.lstat()
        require(stat.S_ISDIR(entry.st_mode) and entry.st_uid == 0 and not entry.st_mode & 0o022,
                "R11_SOCKET_ANCESTOR")
    st = socket.lstat()
    require(stat.S_ISSOCK(st.st_mode) and st.st_uid == 0 and not st.st_mode & 0o002,
            "R11_SOCKET_CUSTODY")
    # The root-owned fixed socket independently authenticates the database.
    # No write/claim endpoint is called, and the complete V2 proof is validated.
    js = """import {readFileSync} from 'node:fs';
import {inspectReplacementBlockedReservationCheckpoint} from './artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
const p=inspectReplacementBlockedReservationCheckpoint(JSON.parse(readFileSync(0,'utf8')));
const r=p.reservation,c=r?.refreshConsumption;
if(p.replacementStatus!=='BLOCKED'||p.replacementAbsenceVerified!==false||
 p.manifestSha256!=='12dc8638b7e586793480a0f1a595bdd33fb15ae7ad83db009995d50f7441c513'||
 r?.receiptId!=='7699bebd-b27e-4a11-96bd-37bc9094021f'||
 r?.reservationSha256!=='7d27a10a8f363f9adb4bc50d86ac46d31dce94434fcd310001b8044067626a63'||
 c?.proofSha256!=='19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a'||
 c?.independentReadback!==true||c.approvalPr!==549||
 c.approvalHead!=='ef05f8ad97ce44c5ba7362e3304a5413d4d02b01'||
 Date.parse(c.deadline)<=Date.now())throw Error('R11_CONSUMED_PROOF');
"""
    try:
        raw = output("curl", "-fsS", "--max-time", "25", "--unix-socket",
                     "/run/cst-b00106-recovery/read.sock", "http://localhost/v1/replacement-blocked-reservation")
        require(len(raw) <= 16384, "R11_CHECKPOINT_BOUND")
        subprocess.run(("node", "--input-type=module", "-e", js), input=raw,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10, check=True)
    except (OSError, subprocess.SubprocessError):
        raise Hold("R11_CONSUMED_CHECKPOINT_UNAVAILABLE") from None
    require(stamp == protected(journal), "R11_JOURNAL_CHANGED")

def b00106_refresh_transition(before, target, old_spec, new_spec, running, expected, prior_merge_sha=None, disable_only=False, continuation=None):
    if continuation is not None:
        require(continuation in (R11_CONSUMED, R11_RECONCILED) and old_spec == new_spec and old_spec is not None
                and (running == (R11_PRIOR_RELEASE if continuation == R11_CONSUMED else R11_RECONCILED_RELEASE) or running == expected)
                and all(before.get(k) == "true" for k in B00106_REFRESH_ON)
                and all(before.get(k) == target.get(k) for k in B00106_REFRESH_KEYS if k != B00106_SOURCE_MERGE),
                "R11_CONTINUATION_TRANSITION")
    if old_spec is not None and new_spec is not None:
        require((running == expected or continuation in (R11_CONSUMED, R11_RECONCILED)) and old_spec == new_spec, "B00106_REFRESH_NO_REACTIVATION")
    elif old_spec is not None:
        require(new_spec is None, "B00106_REFRESH_NO_REPLACEMENT")
    elif new_spec is not None:
        require(running != expected, "B00106_REFRESH_NO_SAME_SHA_ACTIVATION")
    if new_spec is not None:
        validate_b00106_refresh_manifest(new_spec, expected, R11_OLD_DEPLOYED if continuation else (prior_merge_sha or running))
        statement = new_spec["statement"]
        require(statement["candidateSha"] == target.get(SOURCE)
                and statement["mergeSha"] == target.get(REVIEW+"MERGE"),
                "B00106_REFRESH_CHECKPOINT_BINDING")
    if target.get(B00106_SOURCE_MERGE) is not None or new_spec is not None or old_spec is not None:
        require(target.get(B00106_SOURCE_MERGE) == expected
                and before.get(B00106_SOURCE_MERGE) in (None, running), "B00106_SOURCE_SHA_BINDING")
    else:
        require(before.get(B00106_SOURCE_MERGE) in (None, "") and target.get(B00106_SOURCE_MERGE) in (None, ""),
                "B00106_SOURCE_SHA_UNEXPECTED")
    old_click = old_spec is not None and old_spec["statement"]["kind"] == B00106_CLICK_KIND
    new_click = new_spec is not None and new_spec["statement"]["kind"] == B00106_CLICK_KIND
    require((before.get(B00106_CLICK_FLAG) == "true" if old_click else before.get(B00106_CLICK_FLAG) in (None, "false"))
            and (target.get(B00106_CLICK_FLAG) == "true" if new_click else target.get(B00106_CLICK_FLAG) in (None, "false")),
            "B00106_CLICK_DOMAIN_BINDING")
    for key in B00106_REFRESH_ON:
        wanted = B00106_REFRESH_ON[key] if new_spec is not None else "false"
        require(target.get(key) == wanted, "B00106_REFRESH_ACTION_SCOPE")
        if old_spec is None:
            require(before.get(key) in (None, "false") or
                    (disable_only and key in B00106_DISABLE_ONLY_KEYS and before.get(key) == "true"),
                    "B00106_REFRESH_PRIOR_ACTION_ACTIVE")
    consent_values = {
        B00106_REFRESH_CONSENT_PR: str(new_spec["consentPrNumber"]) if new_spec else None,
        B00106_REFRESH_CONSENT_HEAD: new_spec["approvalHead"] if new_spec else None,
        B00106_REFRESH_DEADLINE: new_spec["statement"]["deadline"] if new_spec else None,
        B00106_REFRESH_DEPLOYED_SHA: new_spec["statement"]["deployedSha"] if new_spec else None,
        B00106_REFRESH_CONSENT_BASE_SHA: new_spec["statement"]["consentBaseSha"] if new_spec else None,
    }
    for key, value in consent_values.items():
        require(target.get(key) == value, "B00106_REFRESH_CONSENT_BINDING")
        if old_spec is None:
            require(before.get(key) in (None, ""), "B00106_REFRESH_PRIOR_CONSENT_PRESENT")
        elif new_spec is None:
            old_value = (str(old_spec["consentPrNumber"]) if key == B00106_REFRESH_CONSENT_PR else
                         old_spec["approvalHead"] if key == B00106_REFRESH_CONSENT_HEAD else
                         old_spec["statement"]["deadline"] if key == B00106_REFRESH_DEADLINE else
                         old_spec["statement"]["deployedSha"] if key == B00106_REFRESH_DEPLOYED_SHA else
                         old_spec["statement"]["consentBaseSha"])
            require(before.get(key) == old_value, "B00106_REFRESH_PRIOR_CONSENT_CHANGED")
    if old_spec is not None and new_spec is None:
        require(all(before.get(k) == "true" for k in B00106_REFRESH_ON),
                "B00106_REFRESH_PRIOR_ACTION_CHANGED")
    require(target.get("B00106_SUCCESSOR_OTP_HTTP_ENABLED") == "false"
            and target.get("AI_DISPATCHER_ENABLED") == "false"
            and target.get("AI_DEV_SAFE_WORKERS_ENABLED") == "false"
            and target.get("AI_PRODUCTION_WORKERS_ALLOWED") == "false", "B00106_REFRESH_GLOBAL_OR_OTP_GATE")
    keys = B00106_REFRESH_KEYS if (old_spec is not None or new_spec is not None) else frozenset({B00106_SOURCE_MERGE})
    return keys | ({B00106_CLICK_FLAG} if old_click or new_click else set())


def validate_g3_observer_manifest(spec, manifest):
    require(isinstance(spec, dict) and set(spec) == {"kind", "candidateSha", "mergeSha",
                "grantsReservation", "grantsClaim", "grantsExecution", "grantsResult", "grantsAck"}
            and spec["kind"] == "CST_DEV_B00106_GENERATION3_OBSERVE_ONLY_V1"
            and manifest.get("prNumber") == 555
            and isinstance(spec["candidateSha"], str) and isinstance(spec["mergeSha"], str)
            and SHA.fullmatch(spec["candidateSha"]) and SHA.fullmatch(spec["mergeSha"])
            and spec["candidateSha"] != spec["mergeSha"]
            and spec["candidateSha"] == manifest.get("candidateSha")
            and spec["mergeSha"] == manifest.get("mergeSha")
            and all(spec[k] is False for k in ("grantsReservation", "grantsClaim", "grantsExecution",
                                              "grantsResult", "grantsAck")), "G3_OBSERVER_MANIFEST")


def g3_observer_env_binding(settings, spec):
    if spec is None:
        require(settings.get(G3_OBSERVER_FLAG) in (None, "false")
                and all(settings.get(k) in (None, "false") for k in G3_OBSERVER_OFF)
                and all(k not in settings for k in G3_OBSERVER_PINS), "G3_OBSERVER_UNAPPROVED_ENV")
    else:
        require(settings.get(G3_OBSERVER_FLAG) == "true"
                and settings.get("B00106_GENERATION3_REVIEW_PR") == "555"
                and settings.get("B00106_GENERATION3_REVIEW_HEAD") == spec["candidateSha"]
                and settings.get("B00106_GENERATION3_REVIEW_MERGE") == spec["mergeSha"]
                and all(settings.get(k) == "false" for k in G3_OBSERVER_OFF)
                and all(settings.get(k) == "false" for k in HOLD_OFF | JOB08_OFF)
                and settings.get(B00106_CLICK_FLAG) == "false", "G3_OBSERVER_ENV_BINDING")


def g3_observer_transition(before, after, old_spec, new_spec, running, expected):
    g3_observer_env_binding(before, old_spec)
    g3_observer_env_binding(after, new_spec)
    if old_spec is None and new_spec is None:
        return frozenset()
    require(old_spec is None or new_spec is None or
            (running == expected and old_spec == new_spec), "G3_OBSERVER_NO_REACTIVATION")
    require(new_spec is None or old_spec is not None or running != expected,
            "G3_OBSERVER_FORWARD_ONLY")
    return G3_OBSERVER_KEYS


def canonical_digest(value):
    return digest(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode())


# Incident-specific continuation of the consumed G3 reservation; not a new activation.
G3_REPAIR_PRIOR = {"prNumber":569,"candidateSha":"3610241a2bda67b0e6972fd37c9af3f4bb4cb8f9",
                   "mergeSha":"55edf3e78b1e16ebef8ad191c00c4f0b50e3f84b","priorMergeSha":"c7f6fff0a65c01babd26cf52704c0ae12d4c142a"}
G3_INITIAL_REPAIR = {"prNumber":571,"candidateSha":"10eb0b2169d7ce48216c9d73e0caed136ca2c8c5","mergeSha":"210e4ff355ec29b8d22e15202b2d629db6549001"}
G3_REPAIR_PR = 572
G3_REPAIR = {"kind":"CST_DEV_B00106_G3_CONSUMED_REPAIR_V1","reservationReceiptId":"1b0c7f86-eb73-483d-8542-992b9f0f8ea8",
             "reservationSha256":"83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879",
             "journalSha256":"8d09f8293e1db4947bf1f03fa75b2e38c3c1f1839182e1ce50b2f89055beecc7"}

def validate_g3_repair_release(release):
    require(release.get("b00106Generation3ConsumedRepair") == G3_REPAIR and release.get("prNumber") == G3_REPAIR_PR
            and release.get("priorMergeSha") == G3_REPAIR_PRIOR["mergeSha"]
            and SHA.fullmatch(release["candidateSha"]) and SHA.fullmatch(release["mergeSha"])
            and len({release["candidateSha"],release["mergeSha"],G3_REPAIR_PRIOR["candidateSha"],G3_REPAIR_PRIOR["mergeSha"],G3_INITIAL_REPAIR["candidateSha"],G3_INITIAL_REPAIR["mergeSha"]}) == 6,
            "G3_REPAIR_EXACT_RELEASE")
    spec = validate_g3_runtime_manifest(release["b00106Generation3Runtime"], G3_REPAIR_PRIOR)
    st = spec["statement"]
    require(spec["consentPrNumber"] == 570 and spec["approvalHead"] == "12a1e2a2d831e912271347c1e8f37ae162505338"
            and st["manifestSha256"] == "2c56134b4cccce5110716e80a8222bc0b285bc154d0dfe7540c9ce9ed3bd352e"
            and st["deadline"] == "2026-12-23T12:59:24.771Z", "G3_REPAIR_ORIGINAL_CONSENT")
    return spec

G3_CONTINUATION_PRIOR = {"prNumber":574,"candidateSha":"9d2e56791cd4286fe483b491f9ebae2f3ad3e084",
                         "mergeSha":"9816e9d72b9813dc452719fbd2d628a772f7415e"}
G3_REVIEWED_REPAIR = {"prNumber":572,"candidateSha":"7858e50ccd78fd67d0ea828c23f2ede205b82615",
                     "mergeSha":"19a716fa5830c8e48b7b3a76b8f20216f596b7e7"}

G3_TRANSPORT_RECOVERY_BASE = "42016902a78890542b6cbac279989a5fc04acc22"
G3_TRANSPORT_RECOVERY_SCOPE = {
    "kind":"CST_DEV_B00106_G3_TRANSPORT_RECOVERY_V1","priorReleasePr":575,"priorConsentPr":576,
    "priorReleaseMerge":G3_TRANSPORT_RECOVERY_BASE,
    "originalCoordinatorJournalFileSha256":"f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836",
    "originalTransportIntentFileSha256":"7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17",
    "maxRecoveryTransportAttempts":1,"requiresIndependentUncommittedReadback":True,
    "preserveOriginalJournal":True,"grantsExecution":False}

# Git parent #580 differs from the deployed predecessor #577.
G3_FORWARD_BASE="f52de22839e7a400b0083b05486c42f342602746"
G3_FORWARD_BASES={582:G3_FORWARD_BASE,584:"a4f69db528305b4c148f9e6c184a1195c7db4d2b",586:"cb64cb053b516cc3a4b0065386e264f07401a77b"}
G3_RUNNING_MERGE="885bc464e850de11280624c7b61c61d205c0b1fb"
G3_RUNNING_HEAD="48dd6cda66bf7ec93abf1fe5a256eddd3d11647f"
G3_RUNNING_APPROVAL="c0832ebe828ff3f6e574a74db25f2e28376613de"

def validate_g3_renewal_release(release):
    r = release.get(G3_RENEWAL_FIELD)
    forward = type(release.get("prNumber")) is int and release["prNumber"] in G3_FORWARD_BASES
    recovery = forward or release.get("priorMergeSha")==G3_TRANSPORT_RECOVERY_BASE
    require(isinstance(r,dict) and set(r)=={"kind","consentPrNumber","approvalHead","statement"}
            and r["kind"]=="CST_DEV_B00106_G3_CONTINUATION_RENEWAL_MANIFEST_V1"
            and type(release.get("prNumber")) is int and (release["prNumber"]>576 if recovery else release["prNumber"]==575)
            and type(r["consentPrNumber"]) is int and r["consentPrNumber"]>release["prNumber"]
            and all(isinstance(x,str) and SHA.fullmatch(x) for x in
                (r["approvalHead"],release.get("candidateSha"),release.get("mergeSha")))
            and (release.get("priorMergeSha")== (G3_TRANSPORT_RECOVERY_BASE if release["prNumber"]==586 else G3_RUNNING_MERGE) and
                 {r["approvalHead"],release["candidateSha"],release["mergeSha"]}.isdisjoint(
                     {*G3_FORWARD_BASES.values(),"ceb20a109cc97f9ab5f9ea391e536e584f6363a3","10c667ccfb52746e11258b7de6f9bc5bd71f1f1e",G3_RUNNING_HEAD,G3_RUNNING_APPROVAL,G3_TRANSPORT_RECOVERY_BASE})
                 if forward else release.get("priorMergeSha") in (G3_CONTINUATION_PRIOR["mergeSha"],G3_TRANSPORT_RECOVERY_BASE))
            and len({r["approvalHead"],release["candidateSha"],release["mergeSha"],release["priorMergeSha"],
                     G3_REPAIR_PRIOR["candidateSha"],G3_REPAIR_PRIOR["mergeSha"],
                     G3_CONTINUATION_PRIOR["candidateSha"],"12a1e2a2d831e912271347c1e8f37ae162505338"})==8,
            "G3_RENEWAL_RELEASE")
    historical=validate_g3_repair_release({**G3_REVIEWED_REPAIR,
        "priorMergeSha":G3_REPAIR_PRIOR["mergeSha"],"b00106Generation3ConsumedRepair":G3_REPAIR,
        "b00106Generation3Runtime":release.get("b00106Generation3Runtime")})
    st=r["statement"]
    require(isinstance(st,dict) and isinstance(st.get("deadline"),str)
            and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z",st["deadline"]),
            "G3_RENEWAL_CLOCK")
    try:
        deadline=datetime.fromisoformat(st["deadline"].replace("Z","+00:00"))
        old=datetime.fromisoformat(historical["statement"]["deadline"].replace("Z","+00:00"))
    except ValueError:
        raise Hold("G3_RENEWAL_CLOCK") from None
    require(deadline>old,"G3_RENEWAL_CLOCK")
    wanted={"kind":"CST_DEV_B00106_G3_CONTINUATION_RENEWAL_V1","environment":"CST-DEV",
      "successorId":"dd5bcc43-1613-4a6d-96af-26b0cd7c6f92","reservationReceiptId":G3_REPAIR["reservationReceiptId"],
      "reservationSha256":G3_REPAIR["reservationSha256"],"originalConsentPr":historical["consentPrNumber"],
      "originalConsentHead":historical["approvalHead"],"originalDeadline":historical["statement"]["deadline"],
      "originalContinuationPr":574,"originalContinuationMerge":G3_CONTINUATION_PRIOR["mergeSha"],
      "originalContinuationScopeSha256":"6cc8ff002e5da1f10808eced0ccbc50de0dd671cbea7b7d91b00b2491df09773",
      "reviewedReleasePr":release["prNumber"],"reviewedReleaseHead":release["candidateSha"],
      "reviewedReleaseMerge":release["mergeSha"],"deadline":st["deadline"],"maxAdditionalReservations":0,
      "maxNoEffectContinuations":1,"globalWorkers":False,"productionChanges":False}
    if recovery:
        wanted["transportRecovery"]=G3_TRANSPORT_RECOVERY_SCOPE
        require(release["candidateSha"]!=G3_CONTINUATION_PRIOR["mergeSha"] and release["mergeSha"]!=G3_CONTINUATION_PRIOR["mergeSha"],"G3_RECOVERY_SOURCE")
    require(canonical_digest(st)==canonical_digest(wanted),"G3_RENEWAL_SCOPE")
    return historical

def g3_renewal_env_pins(release):
    validate_g3_renewal_release(release)
    r=release[G3_RENEWAL_FIELD]
    return {**{G3_RENEWAL_PREFIX+k:v for k,v in zip(
        ("RELEASE_PR","RELEASE_HEAD","RELEASE_MERGE","CONSENT_PR","CONSENT_HEAD","DEADLINE"),
        (str(release["prNumber"]),release["candidateSha"],release["mergeSha"],str(r["consentPrNumber"]),r["approvalHead"],r["statement"]["deadline"]))},
        **{"B00106_GENERATION3_CONTINUATION_REVIEW_"+k:v for k,v in zip(("PR","HEAD","MERGE"),
        ("574",G3_CONTINUATION_PRIOR["candidateSha"],G3_CONTINUATION_PRIOR["mergeSha"]))}}

def validate_g3_runtime_manifest(spec, release):
    if G3_RENEWAL_FIELD in release:
        require(spec==release.get("b00106Generation3Runtime"),"G3_RENEWAL_SPEC_CHANGED")
        return validate_g3_renewal_release(release)
    if "b00106Generation3ConsumedRepair" in release:
        require(spec == release.get("b00106Generation3Runtime"),"G3_REPAIR_SPEC_CHANGED")
        return validate_g3_repair_release(release)
    require(isinstance(spec, dict) and set(spec) == {"kind", "consentPrNumber", "approvalHead", "statement", "manifest", "config"}
            and spec["kind"] == "CST_DEV_B00106_GENERATION3_RUNTIME_V1"
            and type(spec["consentPrNumber"]) is int and spec["consentPrNumber"] > 555
            and spec["consentPrNumber"] != release["prNumber"] and release["prNumber"] > 555
            and isinstance(spec["approvalHead"], str) and SHA.fullmatch(spec["approvalHead"]), "G3_RUNTIME_MANIFEST")
    st, m, c = spec["statement"], spec["manifest"], spec["config"]
    require(isinstance(st, dict) and isinstance(m, dict) and isinstance(c, dict)
            and st.get("kind") == "CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3"
            and st.get("generation") == 3 and st.get("environment") == "CST-DEV"
            and st.get("replacementJobId") == "dd5bcc43-1613-4a6d-96af-26b0cd7c6f92"
            and st.get("priorDispositionEventId") == "00ee14a0-2cf8-46fa-bc70-41765e5e1708"
            and st.get("priorDispositionSha256") == "dee83a2f568a9c8bec86fcaa7195afb9843fb38ba1d45b12836653256d88fd83"
            and st.get("priorR11LedgerSha256") == "87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe"
            and st.get("candidateSha") == release["candidateSha"] and st.get("mergeSha") == release["mergeSha"]
            and st.get("deployedSha") == release["priorMergeSha"] and st.get("consentBaseSha") == release["mergeSha"]
            and st.get("manifestSha256") == canonical_digest(m)
            and m.get("kind") == "B00106_GENERATION3_AUTHORIZATION_MANIFEST_V3"
            and m.get("configSha256") == canonical_digest(c)
            and all(st.get(k) is False for k in ("globalWorkers", "productionChanges"))
            and all(m.get(k) is False for k in ("globalWorkers", "productionChanges", "grantsReservation", "grantsClaim", "grantsExecution", "grantsResult", "grantsAck"))
            and set(c) == {"releaseId", "sourceCommit", "provider", "model", "node"}
            and c["sourceCommit"] == release["candidateSha"] and c["provider"] == "openai"
            and all(isinstance(c[k], str) and 0 < len(c[k]) <= 260 for k in ("releaseId","model","node"))
            and "codex" not in c["model"].lower(), "G3_RUNTIME_BINDING")
    return spec


def verify_g3_renewal_review(release):
    # Read-only planner: the corrected release must already be reviewed, and
    # the protected root service must independently admit the consumed scope.
    spec=validate_g3_renewal_release(release)
    r=release[G3_RENEWAL_FIELD]
    s=spec["statement"]
    pins=g3_renewal_env_pins(release)
    pins.update({"B00106_GENERATION3_RUNTIME_REVIEW_HEAD":s["candidateSha"],
                 "B00106_GENERATION3_CONSENT_HEAD":spec["approvalHead"],
                 "B00106_GENERATION3_CONSENT_DEADLINE":s["deadline"],
                 "B00106_GENERATION3_REPAIR_REVIEW_PR":"572"})
    socket=Path("/run/cst-b00106-recovery/read.sock")
    for parent in socket.parents:
        st=parent.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022,"G3_RENEWAL_SOCKET_ANCESTOR")
    st=socket.lstat()
    require(stat.S_ISSOCK(st.st_mode) and st.st_uid==0 and not st.st_mode&0o002,"G3_RENEWAL_SOCKET_CUSTODY")
    js="""import {readFileSync} from 'node:fs';
      import {readGeneration3ContinuationReview} from './artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';
      import {readIndependentDevHoldReview} from './artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
      import {inspectGeneration3OperationalCheckpoint} from './artifacts/api-server/src/lib/b00106-generation3-operational-checkpoint.mjs';
      import {continuationRenewalBinding} from './artifacts/api-server/src/lib/b00106-generation3-continuation-admission.mjs';
      import {canonicalJson,evidenceHash} from './artifacts/api-server/src/lib/b00106-openai-solution.mjs';
      import {execFileSync} from 'node:child_process';
      const {spec,renewal}=JSON.parse(readFileSync(0,'utf8')),s=spec.statement;
      const review=await readGeneration3ContinuationReview(),binding=continuationRenewalBinding(review,Date.now());
      if(!binding||canonicalJson(review.renewal.statement)!==canonicalJson(renewal.statement)||
         review.renewal.prNumber!==renewal.consentPrNumber||review.renewal.approvalHead!==renewal.approvalHead)throw Error('G3_RENEWAL_REVIEW');
      const historical=await readIndependentDevHoldReview({prNumber:569,candidateSha:s.candidateSha,expectedMergeSha:s.mergeSha});
      if(historical.reviewer?.toLowerCase()!=='bizportal'||evidenceHash(historical)!==s.reviewEvidenceSha256)throw Error('G3_RENEWAL_HISTORICAL_REVIEW');
      const settings={review:{candidateSha:s.candidateSha,expectedMergeSha:s.mergeSha},consent:{prNumber:spec.consentPrNumber,
       approvalHead:spec.approvalHead,deadline:s.deadline,consentBaseSha:s.consentBaseSha,deployedSha:s.deployedSha},continuationReview:review};
      const raw=execFileSync('curl',['-fsS','--max-time','25','--unix-socket','/run/cst-b00106-recovery/read.sock','http://localhost/v1/generation3-operational-checkpoint'],{timeout:30000,maxBuffer:16384,stdio:['ignore','pipe','ignore']});
      const p=inspectGeneration3OperationalCheckpoint(JSON.parse(raw.toString('utf8')),settings,evidenceHash(historical));
      if(p.reservation.payload.authorizationManifestSha256!==s.manifestSha256)throw Error('G3_RENEWAL_MANIFEST');"""
    try:
        parents=output("git","show","-s","--format=%P",release["mergeSha"]).decode().split()
        base=G3_FORWARD_BASES.get(release["prNumber"],release["priorMergeSha"])
        require(parents==[base,release["candidateSha"]],"G3_RENEWAL_FORWARD_PARENT")
        clean={k:v for k,v in os.environ.items() if not k.startswith("B00106_GITHUB_APP_") and not k.startswith(G3_RENEWAL_PREFIX)
               and k not in ("CREDENTIALS_DIRECTORY","NODE_TEST_CONTEXT")}
        clean.update(AUTH_ENV,APP_ENV="development",NODE_ENV="development",CREDENTIALS_DIRECTORY=AUTH_ROOT_DIR)
        clean.update(pins)
        subprocess.run(("node","--input-type=module","-e",js),
            input=json.dumps({"spec":spec,"renewal":r}).encode(),
            env=clean,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=60,check=True)
        after=socket.lstat()
        require((st.st_dev,st.st_ino,st.st_uid,st.st_mode)==(after.st_dev,after.st_ino,after.st_uid,after.st_mode),"G3_RENEWAL_SOCKET_CHANGED")
    except (OSError,subprocess.SubprocessError,ValueError):
        raise Hold("G3_RENEWAL_REVIEW_OR_CHECKPOINT_UNAVAILABLE") from None

def verify_g3_runtime_review(release):
    if G3_RENEWAL_FIELD in release:
        return verify_g3_renewal_review(release)
    spec = validate_g3_runtime_manifest(release["b00106Generation3Runtime"], release)
    js = """import {readFileSync} from 'node:fs';
      import {readGeneration3PlannerConsent} from './artifacts/api-server/src/lib/b00106-generation3-click-review.mjs';
      import {buildGeneration3ConsentArtifact} from './artifacts/api-server/src/lib/b00106-generation3-reservation-manifest.mjs';
      import {canonicalJson,evidenceHash} from './artifacts/api-server/src/lib/b00106-openai-solution.mjs';
      const {spec:x,repair}=JSON.parse(readFileSync(0,'utf8')),m=x.manifest,s=x.statement;
      const no={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
      const settings={review:{candidateSha:s.candidateSha,expectedMergeSha:s.mergeSha},consent:{deployedSha:s.deployedSha,consentBaseSha:s.consentBaseSha,deadline:s.deadline}};
      const built=buildGeneration3ConsentArtifact({proposal:{manifest:m,manifestSha256:evidenceHash(m),structuralOnly:true,authorityAuthenticated:false,...no},settings});
      if(canonicalJson(built)!==canonicalJson(s))throw Error('G3_MANIFEST_MISMATCH');
      const p=await readGeneration3PlannerConsent({expected:built,prNumber:x.consentPrNumber,approvalHead:x.approvalHead,consumedRepair:repair});
      if(p.plannerReadOnly!==true||p.githubReadAuthenticated!==true||p.grantsReservation!==false)throw Error('G3_REVIEW_INVALID');"""
    try:
        clean = {k:v for k,v in os.environ.items() if not k.startswith("B00106_GITHUB_APP_") and k not in ("CREDENTIALS_DIRECTORY","NODE_TEST_CONTEXT")}
        clean.update(AUTH_ENV, APP_ENV="development", NODE_ENV="development", CREDENTIALS_DIRECTORY=AUTH_ROOT_DIR)
        subprocess.run(("node","--input-type=module","-e",js), input=json.dumps({"spec":spec,"repair":({"prNumber":release["prNumber"],"candidateSha":release["candidateSha"],"expectedMergeSha":release["mergeSha"]} if "b00106Generation3ConsumedRepair" in release else None)}).encode(),
                       env=clean, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=45, check=True)
    except (OSError, subprocess.SubprocessError):
        raise Hold("G3_RUNTIME_CONSENT_UNAVAILABLE_OR_INVALID") from None


def verify_g3_repair_git_chain(release):
    # Live predecessor is still the original #569 runtime. Both reviewed
    # repair commits must form the exact consecutive merge chain; no intervening
    # release, arbitrary descendant, or reuse of the first repair is admitted.
    try:
        initial=output("git","show","-s","--format=%P",G3_INITIAL_REPAIR["mergeSha"]).decode().split()
        followup=output("git","show","-s","--format=%P",release["mergeSha"]).decode().split()
        require(initial==[G3_REPAIR_PRIOR["mergeSha"],G3_INITIAL_REPAIR["candidateSha"]]
                and followup==[G3_INITIAL_REPAIR["mergeSha"],release["candidateSha"]],"G3_REPAIR_FORWARD_PARENT")
    except (OSError,subprocess.SubprocessError):
        raise Hold("G3_REPAIR_FORWARD_PARENT") from None

def verify_g3_consumed_repair(release):
    if "b00106Generation3ConsumedRepair" not in release:
        return
    spec = validate_g3_repair_release(release)
    verify_g3_repair_git_chain(release)
    journal = ROOT / "coordinator" / "dd5bcc43-1613-4a6d-96af-26b0cd7c6f92" / "state.json"
    stamp = protected(journal)
    require(digest(journal.read_bytes()) == G3_REPAIR["journalSha256"], "G3_REPAIR_JOURNAL_CHANGED")
    socket = Path("/run/cst-b00106-recovery/read.sock")
    for parent in socket.parents:
        st=parent.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode & 0o022,"G3_REPAIR_SOCKET_ANCESTOR")
    st=socket.lstat()
    require(stat.S_ISSOCK(st.st_mode) and st.st_uid==0 and not st.st_mode & 0o002,"G3_REPAIR_SOCKET_CUSTODY")
    js="""import {readFileSync} from 'node:fs';
import {inspectGeneration3OperationalCheckpoint} from './artifacts/api-server/src/lib/b00106-generation3-operational-checkpoint.mjs';
import {G3_REPAIR} from './artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
const {spec,proof}=JSON.parse(readFileSync(0,'utf8')),s=spec.statement;
const p=inspectGeneration3OperationalCheckpoint(proof,{review:{candidateSha:s.candidateSha,expectedMergeSha:s.mergeSha},consent:{prNumber:spec.consentPrNumber,approvalHead:spec.approvalHead,deadline:s.deadline,consentBaseSha:s.consentBaseSha,deployedSha:s.deployedSha}},s.reviewEvidenceSha256);
if(p.reservation.receiptId!==G3_REPAIR.receiptId||p.reservation.reservationSha256!==G3_REPAIR.reservationSha256||p.reservation.payload.authorizationManifestSha256!==G3_REPAIR.manifestSha256||p.state.status!=='BLOCKED'||p.state.eventCount!==1||p.state.independentDbAuthenticated!==true||p.custody.rootCustodyVerified!==true)throw Error('G3_REPAIR_NO_EFFECT_REQUIRED');"""
    try:
        raw=output("curl","-fsS","--max-time","25","--unix-socket",str(socket),"http://localhost/v1/generation3-operational-checkpoint")
        require(len(raw)<=16384,"G3_REPAIR_CHECKPOINT_BOUND")
        subprocess.run(("node","--input-type=module","-e",js),input=json.dumps({"spec":spec,"proof":json.loads(raw)}).encode(),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=10,check=True)
    except (OSError,subprocess.SubprocessError,ValueError):
        raise Hold("G3_REPAIR_CHECKPOINT_UNAVAILABLE") from None
    require(stamp==protected(journal),"G3_REPAIR_JOURNAL_CHANGED")

def g3_runtime_env(settings, spec, release, *, retiring_predecessor=False):
    renewal=release is not None and G3_RENEWAL_FIELD in release
    if not renewal:
        require(not any(k.startswith(G3_RENEWAL_PREFIX) or k in G3_CONTINUATION_PINS for k in settings),
                "G3_RENEWAL_MANIFEST_REQUIRED")
    else:
        pins=g3_renewal_env_pins(release)
        require(spec is not None and all(settings.get(k)==v for k,v in pins.items())
                and {k for k in settings if k.startswith(G3_RENEWAL_PREFIX)}==G3_RENEWAL_PINS,
                "G3_RENEWAL_ENV_BINDING")
    if spec is None:
        require(all(settings.get(k) in (None,"false") for k in G3_RUNTIME_ON)
                and all(k not in settings for k in G3_RUNTIME_PINS | G3_REPAIR_PINS), "G3_RUNTIME_UNAPPROVED_ENV")
        return
    validate_g3_runtime_manifest(spec, release)
    st,c=spec["statement"],spec["config"]
    repair="b00106Generation3ConsumedRepair" in release or renewal
    reviewed_repair=G3_REVIEWED_REPAIR if renewal else release
    prior=G3_REPAIR_PRIOR if repair else release
    require((all(settings.get(k)==v for k,v in zip(("B00106_GENERATION3_REPAIR_REVIEW_PR","B00106_GENERATION3_REPAIR_REVIEW_HEAD","B00106_GENERATION3_REPAIR_REVIEW_MERGE"),(str(reviewed_repair["prNumber"]),reviewed_repair["candidateSha"],reviewed_repair["mergeSha"]))) if repair else all(k not in settings for k in G3_REPAIR_PINS)), "G3_REPAIR_ENV_BINDING")
    suffix={"RUNTIME_REVIEW_PR":str(prior["prNumber"]), "RUNTIME_REVIEW_HEAD":st["candidateSha"],
            "RUNTIME_REVIEW_MERGE":st["mergeSha"], "CONSENT_PR":str(spec["consentPrNumber"]),
            "CONSENT_HEAD":spec["approvalHead"],"CONSENT_BASE_SHA":st["consentBaseSha"],
            "CONSENT_DEPLOYED_SHA":st["deployedSha"],"CONSENT_DEADLINE":st["deadline"],
            "RELEASE_ID":c["releaseId"],"OPENAI_MODEL":c["model"],"NODE_BIN":c["node"]}
    require(all(settings.get(k) == ("false" if renewal and k==G3_RESERVE_FLAG else "true") for k in G3_RUNTIME_ON)
            and all(settings.get("B00106_GENERATION3_"+k) == v for k,v in suffix.items())
            and settings.get(G3_OBSERVER_FLAG) == "false"
            # A new/current G3 lane must satisfy the runtime's exact-false contract.
            # Only the readback of a retiring predecessor may lack these keys:
            # older planners admitted that omission, but never an active value.
            and all(settings.get(k) == "false" or
                    (retiring_predecessor and k not in settings)
                    for k in G3_OBSERVER_OFF-G3_RUNTIME_ON)
            and all(k not in settings for k in G3_OBSERVER_PINS)
            and all(settings.get(k) == "false" for k in HOLD_OFF | JOB08_OFF)
            and settings.get(B00106_CLICK_FLAG) == "false", "G3_RUNTIME_ENV_BINDING")


def g3_lane_transition(before, after, old_obs, new_obs, old_runtime, new_runtime, old_release, release, running, expected):
    require(not (old_obs and old_runtime) and not (new_obs and new_runtime), "G3_LANE_EXCLUSIVE")
    g3_runtime_env(before, old_runtime, old_release,
                   retiring_predecessor=old_runtime is not None and new_runtime is None and running != expected)
    g3_runtime_env(after, new_runtime, release)
    if old_runtime is None and new_runtime is None:
        return g3_observer_transition(before, after, old_obs,new_obs,running,expected)
    # No direct observer/runtime switch and no runtime replacement. A forward
    # HOLD release must retire a lane before an independent new activation.
    require(old_obs is None and new_obs is None, "G3_RUNTIME_OBSERVER_TRANSITION")
    renewal=release is not None and G3_RENEWAL_FIELD in release
    old_renewal=old_release is not None and G3_RENEWAL_FIELD in old_release
    if old_renewal and not renewal:
        require(old_runtime is not None and new_runtime is None and running!=expected
                and old_release.get("mergeSha")==running,"G3_RENEWAL_RETIRE_ONLY")
        return G3_RENEWAL_KEYS
    if renewal:
        validate_g3_renewal_release(release)
        require(new_runtime is not None and ((running==expected and old_release==release and old_runtime==new_runtime)
                or (release["prNumber"] in G3_FORWARD_BASES and release["prNumber"]!=586 and running==G3_RUNNING_MERGE and expected==release["mergeSha"]
                    and old_renewal and old_runtime==new_runtime and old_release.get("prNumber")==577
                    and old_release.get("candidateSha")==G3_RUNNING_HEAD and old_release.get("mergeSha")==running
                    and old_release.get("priorMergeSha")==G3_TRANSPORT_RECOVERY_BASE
                    and old_release[G3_RENEWAL_FIELD].get("consentPrNumber")==579
                    and old_release[G3_RENEWAL_FIELD].get("approvalHead")==G3_RUNNING_APPROVAL
                    and old_release[G3_RENEWAL_FIELD]["statement"]["deadline"]=="2026-12-24T09:26:00.000Z"
                    and canonical_digest(old_runtime)==canonical_digest(release.get("b00106Generation3Runtime")))
                or (release["prNumber"] not in G3_FORWARD_BASES and running==G3_CONTINUATION_PRIOR["mergeSha"] and expected==release["mergeSha"]
                    and old_release is not None and old_release.get("mergeSha")==running and old_runtime is None)
                or (running==G3_TRANSPORT_RECOVERY_BASE and expected==release["mergeSha"]
                    and release.get("priorMergeSha")==running and old_renewal and old_runtime==new_runtime
                    and old_release.get("prNumber")==575 and old_release.get("candidateSha")=="e7425dea8a04639eb309b60576b4da6b0001dba1"
                    and old_release.get("mergeSha")==running and old_release[G3_RENEWAL_FIELD].get("consentPrNumber")==576
                    and old_release[G3_RENEWAL_FIELD].get("approvalHead")=="5e1857d429443054756a1f0af9260e0f3b4cf477"
                    and canonical_digest(old_runtime)==canonical_digest(release.get("b00106Generation3Runtime")))),
                "G3_RENEWAL_TRANSITION")
        return G3_RENEWAL_KEYS
    repair=release is not None and "b00106Generation3ConsumedRepair" in release
    if repair:
        validate_g3_repair_release(release)
        require(old_runtime is not None and old_runtime==new_runtime and
                ((running==G3_REPAIR_PRIOR["mergeSha"] and old_release.get("mergeSha")==running and "b00106Generation3ConsumedRepair" not in old_release)
                 or (running==expected and old_release==release))
                and all(before.get(k)==after.get(k) for k in G3_RUNTIME_ON | G3_RUNTIME_PINS), "G3_REPAIR_TRANSITION")
    require(old_runtime is None or new_runtime is None or (running==expected and old_runtime==new_runtime) or repair, "G3_RUNTIME_NO_REACTIVATION")
    require(new_runtime is None or old_runtime is not None or running != expected, "G3_RUNTIME_FORWARD_ONLY")
    return G3_RUNTIME_KEYS


def validate_hold_env(before, after, job08_delta=frozenset(), b00106_delta=frozenset(), expected=None, running=None, disable_only=False, g3_delta=frozenset(), vps_delta=frozenset()):
    require(after.get("NODE_ENV") == after.get("APP_ENV") == "development"
            and after.get("PUBLIC_APP_BASE_URL") == "https://dev-ai-task.cstlogistic.co.id"
            and after.get("RUN_STARTUP_MIGRATIONS") == "false"
            and after.get("ISSUE1968_PANEL_HOLD_ENABLED") != "true", "HOLD_DEV_ONLY")
    allowed_on = set() if disable_only else (set(b00106_delta) & set(B00106_REFRESH_ON))
    if not disable_only and B00106_CLICK_FLAG in b00106_delta:
        allowed_on.add(B00106_CLICK_FLAG)
    if G3_OBSERVER_FLAG in g3_delta and after.get(G3_OBSERVER_FLAG) == "true":
        require(not allowed_on and not job08_delta and not disable_only, "G3_OBSERVER_EXCLUSIVE")
        allowed_on.add(G3_OBSERVER_FLAG)
    if set(g3_delta) & G3_RUNTIME_ON and after.get("B00106_GENERATION3_RUNTIME_ENABLED") == "true":
        require(not allowed_on and not job08_delta and not b00106_delta - {B00106_SOURCE_MERGE} and not disable_only, "G3_RUNTIME_EXCLUSIVE")
        renewal=bool(set(g3_delta)&G3_RENEWAL_PINS)
        allowed_on.update(G3_RUNTIME_ON - ({G3_RESERVE_FLAG} if renewal else set()))
        if renewal:
            require(after.get(G3_RESERVE_FLAG)=="false","G3_RENEWAL_RESERVATION_OFF")
    require(after.get(B00106_CLICK_FLAG) in (None, "false") or
            (B00106_CLICK_FLAG in allowed_on and after.get(B00106_CLICK_FLAG) == "true"),
            "HOLD_CLICK_FLAG")
    require(after.get(HOLD_MARKER) == "true"
            and all(after.get(k) == ("true" if k in allowed_on else "false") for k in HOLD_OFF),
            "HOLD_ACTION_FLAGS")
    if expected is not None:
        require(after.get(B00106_SOURCE_MERGE) == expected
                and before.get(B00106_SOURCE_MERGE) in (None, running), "B00106_SOURCE_SHA_BINDING")
    else:
        require(after.get(B00106_SOURCE_MERGE) in (None, "") and before.get(B00106_SOURCE_MERGE) in (None, ""),
                "B00106_SOURCE_SHA_UNEXPECTED")
    require(all(after.get(k) == "false" and before.get(k) == "false" for k in JOB08_OFF),
            "HOLD_GLOBAL_WORKERS_NOT_OFF")
    if after.get(B00106_REFRESH_CONSENT_PR):
        require(after.get(B00106_REFRESH_CONSENT_HEAD) and after.get(B00106_REFRESH_DEADLINE)
                and after.get(B00106_REFRESH_DEPLOYED_SHA) and after.get(B00106_REFRESH_CONSENT_BASE_SHA),
                "B00106_REFRESH_CONSENT_ENV_REQUIRED")
    else:
        require(all(after.get(k) in (None, "") for k in (B00106_REFRESH_CONSENT_PR,
                B00106_REFRESH_CONSENT_HEAD, B00106_REFRESH_DEADLINE, B00106_REFRESH_DEPLOYED_SHA,
                B00106_REFRESH_CONSENT_BASE_SHA)),
                "B00106_REFRESH_CONSENT_UNAPPROVED")
    require(not any(("B00106" in k or "B00107" in k) and v.lower() == "true"
                    and k not in ({HOLD_MARKER, "B00106_GITHUB_APP_REVIEW_AUTH_ENABLED"} | allowed_on)
                    for k, v in after.items()), "HOLD_UNKNOWN_ACTIVE_FLAG")
    ignored = HOLD_OFF | {HOLD_MARKER} | job08_delta | b00106_delta | g3_delta | vps_delta | {B00106_SOURCE_MERGE,
              B00106_REFRESH_CONSENT_PR, B00106_REFRESH_CONSENT_HEAD, B00106_REFRESH_DEADLINE,
              B00106_REFRESH_DEPLOYED_SHA, B00106_REFRESH_CONSENT_BASE_SHA}
    require({k:v for k, v in before.items() if k not in ignored} ==
            {k:v for k, v in after.items() if k not in ignored}, "HOLD_ENV_DRIFT")

def hold_authority(target):
    # Existing protected B001-06 state is inventoried, not renewed or replaced.
    # This verifies its original binding, never calls an observer or opens its gate.
    pinned = target.get(REVIEW+"MERGE", "")
    require(SHA.fullmatch(pinned), "HOLD_LEGACY_PIN")
    paths = [ROOT / n for n in HOLD_AUTHORITY_FILES]
    stamps = [protected(p) for p in paths]
    check_authority(target, pinned)
    result = {p.name: digest(p.read_bytes()) for p in paths}
    require(stamps == [protected(p) for p in paths], "HOLD_AUTHORITY_CHANGED")
    return result


def verify_legacy_replacement_exclusion_backup(expected_sha256):
    # A historical backup cannot authorize the new release: the new manifest
    # must still bind the current authority map. A present but invalid
    # digest-addressed backup must fail closed, never fall back to the legacy.
    require(isinstance(expected_sha256, str) and
            re.fullmatch(r"[a-f0-9]{64}", expected_sha256),
            "HOLD_LEGACY_EXCLUSION_BACKUP_DIGEST")
    path = ROOT / ("replacement-exclusion.json.backup.sha256-" + expected_sha256)
    try:
        path.lstat()
    except FileNotFoundError:
        path = LEGACY_REPLACEMENT_EXCLUSION_BACKUP
    stamp = protected(path)
    s = path.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid == 0 and s.st_nlink == 1
            and stat.S_IMODE(s.st_mode) == 0o400, "HOLD_LEGACY_EXCLUSION_BACKUP_CUSTODY")
    raw = path.read_bytes()
    require(stamp == protected(path) and digest(raw) == expected_sha256,
            "HOLD_LEGACY_EXCLUSION_BACKUP_DIGEST")
    return (str(path), expected_sha256, stamp)


def unchanged_replacement_exclusion_backup(evidence):
    return evidence is None or evidence == verify_legacy_replacement_exclusion_backup(evidence[1])


def validate_b00106_disable_only_manifest(spec, release):
    is_v2 = isinstance(spec, dict) and spec.get("kind") == "CST_DEV_B00106_DISABLE_ONLY_V2"
    expected = sorted(B00106_DISABLE_ONLY_KEYS | ({B00106_CLICK_FLAG} if is_v2 else set()))
    require(isinstance(spec, dict)
            and set(spec) == {"kind", "priorMergeSha", "priorImageId", "keys",
                              "priorTrueKeys", "ownerConsentRef"}
            and spec.get("kind") in ("CST_DEV_B00106_DISABLE_ONLY_V1", "CST_DEV_B00106_DISABLE_ONLY_V2")
            and spec.get("priorMergeSha") == release.get("priorMergeSha")
            and spec.get("priorImageId") == release.get("priorImageId")
            and spec.get("keys") == expected
            and spec.get("priorTrueKeys") == expected
            and (spec.get("ownerConsentRef") == release.get("ownerDecisionRef")
                 and isinstance(spec.get("ownerConsentRef"), str)
                 and re.fullmatch(r"[A-Za-z0-9_.:-]{12,180}", spec["ownerConsentRef"])
                 if is_v2 else spec.get("ownerConsentRef") == B00106_DISABLE_ONLY_CONSENT_REF),
            "B00106_DISABLE_ONLY_MANIFEST")


def b00106_disable_only_transition(before, target, spec, release, running, expected,
                                   same_release=False):
    if spec is None:
        return frozenset()
    validate_b00106_disable_only_manifest(spec, release)
    keys = B00106_DISABLE_ONLY_KEYS | ({B00106_CLICK_FLAG} if spec["kind"] == "CST_DEV_B00106_DISABLE_ONLY_V2" else set())
    if same_release:
        require(all(before.get(k) == "false" and target.get(k) == "false" for k in keys),
                "B00106_DISABLE_ONLY_CURRENT")
    else:
        require(release.get("priorMergeSha") == running
                and release.get("mergeSha") == expected
                and all(before.get(k) == "true" for k in keys)
                and all(target.get(k) == "false" for k in keys),
                "B00106_DISABLE_ONLY_TRANSITION")
        active = sorted(k for k, value in before.items()
                        if ("B00106" in k or "B00107" in k)
                        and value.lower() == "true"
                        and k not in {HOLD_MARKER, "B00106_GITHUB_APP_REVIEW_AUTH_ENABLED"})
        require(active == spec["priorTrueKeys"], "B00106_DISABLE_ONLY_UNEXPECTED_ACTIVE")
        require(target.get(B00106_SOURCE_MERGE) == expected
                and before.get(B00106_SOURCE_MERGE) in (None, running),
                "B00106_DISABLE_ONLY_SOURCE_BINDING")
    require(target.get("B00106_SUCCESSOR_OTP_HTTP_ENABLED") == "false"
            and all(target.get(k) == "false" for k in JOB08_OFF),
            "B00106_DISABLE_ONLY_GLOBAL_OR_OTP_GATE")
    return keys


def hold_manifest(expected, authority, allow_legacy_replacement_exclusion=False):
    path = HOLD_ROOT / ("release-" + expected) / "release.json"
    stamp = protected_hold(path)
    raw = path.read_bytes()
    require(stamp == protected_hold(path), "HOLD_MANIFEST_CHANGED")
    data = json.loads(raw)
    keys = {"kind", "version", "environment", "mergeSha", "candidateSha", "prNumber",
            "priorMergeSha", "priorImage", "priorImageId", "legacyAuthoritySha256",
            "grantsClaim", "grantsExecution", "grantsAck", "ownerDecisionRef"}
    transition_stamp = None
    authority_matches = isinstance(data, dict) and data.get("legacyAuthoritySha256") == authority
    if not authority_matches and allow_legacy_replacement_exclusion:
        prior = data.get("legacyAuthoritySha256") if isinstance(data, dict) else None
        field = "replacement-exclusion.json"
        require(isinstance(prior, dict) and set(prior) == set(authority)
                and all(prior[k] == authority[k] for k in authority if k != field)
                and isinstance(prior.get(field), str)
                and re.fullmatch(r"[a-f0-9]{64}", prior[field]),
                "HOLD_LEGACY_AUTHORITY_TRANSITION")
        transition_stamp = verify_legacy_replacement_exclusion_backup(prior[field])
    allowed_shapes = (keys, keys | {VPS_FIELD}, keys | {VPS_FIELD,VPS_OWNER_FIELD},
                      keys | {VPS_FIELD,VPS_OWNER_FIELD,VPS_OWNER_VERIFIER_FIELD},
                      keys | {VPS_FIELD,VPS_OWNER_FIELD,VPS_OWNER_VERIFIER_FIELD,VPS_OWNER_EXECUTOR_FIELD},
                      keys | {"job08Activation"},
                      keys | {"b00106RefreshActivation"},
                      keys | {"b00106RefreshActivation", "b00106ConsumedContinuation"},
                      keys | {"b00106DisableOnly"},
                      keys | {"b00106DisableOnly", "reviewedMergeSha"},
                      keys | {"b00106Generation3Observe"}, keys | {"b00106Generation3Runtime"},
                      keys | {"b00106Generation3Runtime", "b00106Generation3ConsumedRepair"},
                      keys | {"b00106Generation3Runtime", G3_RENEWAL_FIELD})
    require(isinstance(data, dict) and set(data) in allowed_shapes
            and data["kind"] == "CST_DEV_INDEPENDENT_HOLD_RELEASE"
            and data["version"] == 1 and data["environment"] == "CST-DEV"
            and data["mergeSha"] == expected
            and SHA.fullmatch(data["candidateSha"]) and SHA.fullmatch(data["priorMergeSha"])
            and data["priorMergeSha"] != expected and data["candidateSha"] != expected
            and type(data["prNumber"]) is int and 1 <= data["prNumber"] <= 999999999
            and re.fullmatch(r"ai-task-hub:dev-[a-z0-9._-]+", data["priorImage"])
            and re.fullmatch(r"sha256:[a-f0-9]{64}", data["priorImageId"])
            and re.fullmatch(r"[A-Za-z0-9_.:-]{12,180}", data["ownerDecisionRef"])
            and all(data[k] is False for k in ("grantsClaim", "grantsExecution", "grantsAck"))
            and (authority_matches or transition_stamp is not None), "HOLD_MANIFEST_BINDING")
    if VPS_FIELD in data:
        validate_vps_manifest(data[VPS_FIELD])
    require(VPS_OWNER_FIELD not in data or VPS_FIELD in data,"VPS_OWNER_REQUIRES_INVENTORY_LANE")
    if VPS_OWNER_FIELD in data:
        spec=data[VPS_OWNER_FIELD]
        require(isinstance(spec,dict) and set(spec)=={"kind","keyId","fingerprintSha256","trustConfigSha256","grantsDeletion"}
                and spec.get("kind")=="CST_DEV_VPS_STORAGE_OWNER_APPROVAL_V1"
                and spec.get("keyId")==VPS_OWNER_KEY_ID and spec.get("fingerprintSha256")==VPS_OWNER_FINGERPRINT
                and isinstance(spec.get("trustConfigSha256"),str) and re.fullmatch(r"[a-f0-9]{64}",spec["trustConfigSha256"])
                and spec.get("grantsDeletion") is False,"VPS_OWNER_MANIFEST")
    require(VPS_OWNER_VERIFIER_FIELD not in data or VPS_OWNER_FIELD in data,
            "VPS_OWNER_VERIFIER_REQUIRES_OWNER_APPROVAL")
    if VPS_OWNER_VERIFIER_FIELD in data:
        validate_vps_owner_verifier_manifest(data[VPS_OWNER_VERIFIER_FIELD])
    require(VPS_OWNER_EXECUTOR_FIELD not in data or
            (VPS_OWNER_FIELD in data and VPS_OWNER_VERIFIER_FIELD in data and VPS_FIELD in data),
            "VPS_OWNER_EXECUTOR_REQUIRES_OWNER_AND_VERIFIER")
    if VPS_OWNER_EXECUTOR_FIELD in data:
        validate_vps_owner_executor_manifest(data[VPS_OWNER_EXECUTOR_FIELD])
    if "b00106Generation3Runtime" in data:
        validate_g3_runtime_manifest(data["b00106Generation3Runtime"],data)
    if "b00106Generation3Observe" in data:
        validate_g3_observer_manifest(data["b00106Generation3Observe"], data)
    if "job08Activation" in data:
        validate_job08_manifest(data["job08Activation"])
    if "b00106RefreshActivation" in data:
        require("job08Activation" not in data and "b00106DisableOnly" not in data,
                "HOLD_MULTIPLE_ACTIVATIONS")
        if "b00106ConsumedContinuation" in data:
            validate_r11_continuation(data)
        else:
            validate_b00106_refresh_manifest(data["b00106RefreshActivation"], expected, data["priorMergeSha"])
    if "b00106DisableOnly" in data:
        require("job08Activation" not in data and "b00106RefreshActivation" not in data,
                "HOLD_MULTIPLE_ACTIVATIONS")
        validate_b00106_disable_only_manifest(data["b00106DisableOnly"], data)
    if "reviewedMergeSha" in data:
        require("b00106DisableOnly" in data and SHA.fullmatch(data["reviewedMergeSha"]),
                "HOLD_REVIEWED_MERGE_SHA")
    return data, path, stamp, transition_stamp


def verify_hold_review(data, expected):
    # The approval remains pinned to the exact reviewed PR merge. A later
    # planner-only descendant may carry the release forward, but must prove
    # ancestry from that approved merge before using its review evidence.
    reviewed_merge = data.get("reviewedMergeSha", expected)
    require(SHA.fullmatch(reviewed_merge), "HOLD_REVIEW_MERGE_SHA")
    try:
        output("git", "merge-base", "--is-ancestor", reviewed_merge, expected)
    except (OSError, subprocess.SubprocessError):
        raise Hold("HOLD_REVIEW_RELEASE_ANCESTRY") from None
    js = """import { readIndependentDevHoldReview } from
            './artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
            const [number, candidateSha, expectedMergeSha] = process.argv.slice(1);
            await readIndependentDevHoldReview({prNumber:Number(number),candidateSha,expectedMergeSha});"""
    try:
        clean = {k:v for k,v in os.environ.items() if not k.startswith("B00106_GITHUB_APP_")
                 and k != "CREDENTIALS_DIRECTORY"}
        clean.update(AUTH_ENV, APP_ENV="development", NODE_ENV="development",
                     CREDENTIALS_DIRECTORY=AUTH_ROOT_DIR)
        subprocess.check_output(("node", "--input-type=module", "-e", js,
            str(data["prNumber"]), data["candidateSha"], reviewed_merge), env=clean,
            stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=45)
    except (OSError, subprocess.SubprocessError):
        raise Hold("HOLD_REVIEW_UNAVAILABLE_OR_INVALID") from None


def has_hold_manifest(expected):
    return os.path.lexists(HOLD_ROOT / ("release-" + expected) / "release.json")


def check_core_off():
    core, = docker("inspect", "--type", "container", "core-ai-dev")
    require(core["Name"] == "/core-ai-dev" and core["State"]["Running"], "HOLD_CORE_DEV_REQUIRED")
    # Check effective process environment, not ambiguous repeated Docker Env
    # entries. Only these nonsecret switches leave the container.
    js = """const keys=['APP_ENV','AI_DISPATCHER_ENABLED','AI_DEV_SAFE_WORKERS_ENABLED',
            'AI_PRODUCTION_WORKERS_ALLOWED','B00106_REVIEWER_ISSUANCE_ENABLED'];
            process.stdout.write(JSON.stringify(keys.map(k=>process.env[k]??null)));"""
    profile = json.loads(output("docker", "exec", core["Id"], "node", "-e", js))
    require(profile == ["development", "false", "false", "false", "false"], "HOLD_GLOBAL_WORKERS_NOT_OFF")
    return core["Id"]


def validate_job08_manifest(spec):
    require(isinstance(spec, dict) and set(spec) in ({"jobId", "coreReleaseSha", "deadline"}, {"jobId", "coreReleaseSha", "deadline", "githubOwnerProofSha256"})
            and ("githubOwnerProofSha256" not in spec or (isinstance(spec["githubOwnerProofSha256"], str) and re.fullmatch(r"[a-f0-9]{64}", spec["githubOwnerProofSha256"])))
            and isinstance(spec["jobId"], str) and JOB08_UUID.fullmatch(spec["jobId"])
            and isinstance(spec["coreReleaseSha"], str) and SHA.fullmatch(spec["coreReleaseSha"])
            and isinstance(spec["deadline"], str)
            and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z", spec["deadline"]),
            "JOB08_MANIFEST")


def job08_env_binding(settings, spec, expected):
    actual = {k for k in settings if k.startswith("JOB08_")}
    if spec is None:
        require(not actual, "JOB08_UNAPPROVED_ENV")
        return
    validate_job08_manifest(spec)
    expected_keys = JOB08_KEYS | ({JOB08_GITHUB_KEY} if "githubOwnerProofSha256" in spec else set())
    require(actual == expected_keys and settings.get(JOB08_GITHUB_KEY) == spec.get("githubOwnerProofSha256") and settings["JOB08_DEV_ENABLED"] == "true"
            and settings["JOB08_DEV_JOB_ID"] == spec["jobId"]
            and settings["JOB08_DEV_RELEASE_SHA"] == expected
            and settings["JOB08_DEV_CORE_RELEASE_SHA"] == spec["coreReleaseSha"]
            and settings["JOB08_DEV_ACTIVATION_DEADLINE"] == spec["deadline"]
            and all(settings.get(k) == "false" for k in JOB08_OFF)
            and settings.get("AI_TASK_PROD_SOURCE_RECONCILE_ENABLED") != "true", "JOB08_BINDING")


def validate_job08_credentials(settings, expected):
    # Use the same reviewed runtime contract; send values over stdin only.
    # Nothing (including exception output) may print the dedicated secrets.
    js = """import {readFileSync} from 'node:fs';
            import {createHash,createPublicKey} from 'node:crypto';
            import {configuredScope,dedicatedDbConfig,verifiedDedicatedReceiver,HOST}
            from './artifacts/api-server/src/lib/job08-isolated-contract.mjs';
            const e=JSON.parse(readFileSync(0,'utf8')), sha=process.argv[1];
            const key=createPublicKey(e.JOB08_DEV_EXIT_PUBLIC_KEY_PEM);
            if(!configuredScope(e,HOST,sha)||!dedicatedDbConfig(e,'hub')||!dedicatedDbConfig(e,'receiver')||
               !/^[a-f0-9]{64}$/.test(e.JOB08_DEV_RECEIVER_TOKEN)||
               verifiedDedicatedReceiver(e,'Bearer '+e.JOB08_DEV_RECEIVER_TOKEN)!=='VERIFIED'||
               !e.JOB08_DEV_EXIT_PUBLIC_KEY_PEM.startsWith('-----BEGIN PUBLIC KEY-----')||
               key.asymmetricKeyType!=='ed25519'||
               createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex')!==e.JOB08_DEV_EXIT_PUBLIC_KEY_SHA256)
               process.exit(1);"""
    try:
        subprocess.run(("node", "--input-type=module", "-e", js, expected),
                       input=json.dumps(settings).encode(), stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=15, check=True)
    except (OSError, subprocess.SubprocessError):
        raise Hold("JOB08_CREDENTIAL_SCOPE_OR_WINDOW_INVALID") from None


def check_core_job08(core_id, spec):
    core, = docker("inspect", "--type", "container", core_id)
    require(core["Name"] == "/core-ai-dev" and core["State"]["Running"]
            and core["Config"]["Labels"].get("cst.dev.commit") == spec["coreReleaseSha"],
            "JOB08_CORE_RELEASE")
    js = """const keys=['JOB08_CORE_ADMISSION_ENABLED','JOB08_CORE_EXPECTED_JOB_ID',
            'JOB08_CORE_REVIEWED_SHA','JOB08_CORE_ACTIVATION_DEADLINE'];
            process.stdout.write(JSON.stringify(keys.map(k=>process.env[k]??null)));"""
    profile = json.loads(output("docker", "exec", core_id, "node", "-e", js))
    require(profile == ["true", spec["jobId"], spec["coreReleaseSha"], spec["deadline"]],
            "JOB08_CORE_BINDING")


def job08_transition(before, target, old_spec, new_spec, running, expected, core_id):
    job08_env_binding(before, old_spec, running)
    job08_env_binding(target, new_spec, expected)
    if old_spec is None and new_spec is None:
        return frozenset()
    # Never replace an active singleton with another reservation. Same-release
    # CURRENT is read-only; a forward release may only remove the whole lane.
    require(old_spec is None or new_spec is None or
            (running == expected and old_spec == new_spec), "JOB08_NO_REACTIVATION")
    require(all(before.get(k) in (None, "false") and target.get(k) in (None, "false")
                for k in JOB08_OFF), "JOB08_GLOBAL_OFF")
    if new_spec is not None:
        validate_job08_credentials(target, expected)
        check_core_job08(core_id, new_spec)
    return JOB08_KEYS | JOB08_OFF | ({JOB08_GITHUB_KEY} if JOB08_GITHUB_KEY in before or JOB08_GITHUB_KEY in target else set())


def independent_hold_plan(expected, running, before, live, current, old, base, extra, built):
    held = before.get(HOLD_MARKER) == "true"
    require(held == hold_layer(extra[-1]), "HOLD_ACTIVE_LAYER")
    require(auth_state(before, old) and current["Config"].get("User") == "node"
            and live["Config"].get("User") == "node", "HOLD_AUTH_REQUIRED")
    authority = hold_authority(before)
    keys = auth_custody()
    core = check_core_off()
    manifest, path, stamp, _ = hold_manifest(expected, authority)
    old_spec = None
    old_b00106 = None
    old_g3 = None
    old_g3_runtime = None
    old_manifest = None
    old_vps = None
    new_vps = manifest.get(VPS_FIELD)
    new_vps_owner = manifest.get(VPS_OWNER_FIELD)
    new_vps_owner_verifier = manifest.get(VPS_OWNER_VERIFIER_FIELD)
    new_vps_owner_executor = manifest.get(VPS_OWNER_EXECUTOR_FIELD)
    require(new_vps is None or held, "VPS_PRIOR_HOLD_REQUIRED")
    require(new_vps_owner is None or (held and new_vps is not None), "VPS_OWNER_PRIOR_HOLD_REQUIRED")
    require(new_vps_owner_verifier is None or (held and new_vps is not None and new_vps_owner is not None),
            "VPS_OWNER_VERIFIER_PRIOR_HOLD_REQUIRED")
    require(new_vps_owner_executor is None or (held and new_vps is not None
            and new_vps_owner is not None and new_vps_owner_verifier is not None),
            "VPS_OWNER_EXECUTOR_PRIOR_HOLD_REQUIRED")
    new_g3_runtime = manifest.get("b00106Generation3Runtime")
    new_g3 = manifest.get("b00106Generation3Observe")
    old_authority_transition_stamp = None
    new_spec = manifest.get("job08Activation")
    new_b00106 = manifest.get("b00106RefreshActivation")
    new_disable = manifest.get("b00106DisableOnly")
    continuation = manifest.get("b00106ConsumedContinuation")
    require(not (new_spec is not None and new_b00106 is not None)
            and not (new_disable is not None and (new_spec is not None or new_b00106 is not None)),
            "HOLD_MULTIPLE_ACTIVATIONS")
    if continuation is not None:
        require(held and new_disable is None and new_spec is None, "R11_CONTINUATION_HOLD_REQUIRED")
        validate_r11_continuation(manifest)
    elif new_disable is None:
        require(all(before.get(k) == "false" for k in (
            "AI_TASK_DEV_B00106_EXECUTE", "AI_TASK_DEV_B00106_WORKER_EXECUTE",
            "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED", "B00106_SUCCESSOR_COORDINATOR_ENABLED",
            "B00106_SUCCESSOR_RECEIVER_EXECUTE", "AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED")),
            "HOLD_PRIOR_EXECUTION_NOT_OFF")
    else:
        require(held, "B00106_DISABLE_ONLY_PRIOR_HOLD_REQUIRED")
        validate_b00106_disable_only_manifest(new_disable, manifest)
    require(new_g3_runtime is None or (held and new_g3 is None and new_spec is None and new_b00106 is None and new_disable is None and continuation is None), "G3_RUNTIME_EXCLUSIVE")
    require(held or new_g3 is None, "G3_OBSERVER_PRIOR_HOLD_REQUIRED")
    require(new_g3 is None or (new_spec is None and new_b00106 is None and new_disable is None), "G3_OBSERVER_EXCLUSIVE")
    require(held or new_spec is None, "JOB08_PRIOR_HOLD_REQUIRED")
    require(held or new_b00106 is None, "B00106_REFRESH_PRIOR_HOLD_REQUIRED")
    if held:
        old_manifest, old_path, old_stamp, old_authority_transition_stamp = hold_manifest(
            running, authority, allow_legacy_replacement_exclusion=True)
        require(extra[-1] == str(old_path.with_name("compose-hold.yml"))
                and old["image"] == "ai-task-hub:dev-hold-" + running[:12],
                "HOLD_ACTIVE_BINDING")
        old_spec = old_manifest.get("job08Activation")
        old_b00106 = old_manifest.get("b00106RefreshActivation")
        old_g3 = old_manifest.get("b00106Generation3Observe")
        old_g3_runtime = old_manifest.get("b00106Generation3Runtime")
        old_vps = old_manifest.get(VPS_FIELD)
        old_vps_owner = old_manifest.get(VPS_OWNER_FIELD)
        old_vps_owner_verifier = old_manifest.get(VPS_OWNER_VERIFIER_FIELD)
        old_vps_owner_executor = old_manifest.get(VPS_OWNER_EXECUTOR_FIELD)
        if old_vps is not None or new_vps is not None or old_vps_owner is not None or new_vps_owner is not None or old_vps_owner_verifier is not None or new_vps_owner_verifier is not None or old_vps_owner_executor is not None or new_vps_owner_executor is not None:
            require(all(x is None for x in (old_spec,old_b00106,old_g3,old_g3_runtime,
                    old_manifest.get("b00106DisableOnly"),new_spec,new_b00106,new_g3,new_g3_runtime,new_disable,continuation)),
                    "VPS_EXCLUSIVE_HOLD_LANE")
            require(old_vps is None or new_vps is None or old_vps == new_vps,
                    "VPS_CREDENTIAL_CHANGE_REQUIRES_NEW_LANE")
            require(old_vps_owner is None or new_vps_owner is None or old_vps_owner == new_vps_owner,
                    "VPS_OWNER_TRUST_CHANGE_REQUIRES_NEW_LANE")
        vps_scope(before,old,old_vps)
        vps_owner_scope(before,old,old_vps_owner,old_vps_owner_verifier,old_vps_owner_executor)
        previous_overlay = old_path.with_name("compose-hold.yml")
        previous_overlay_stamp = protected_hold(previous_overlay)
        if running == expected:
            delta = job08_transition(before, before, old_spec, new_spec, running, expected, core)
            b00106_delta = b00106_refresh_transition(before, before, old_b00106, new_b00106, running, expected, manifest["priorMergeSha"], disable_only=new_disable is not None, continuation=continuation)
            b00106_disable_only_transition(before, before, new_disable, manifest, running, expected,
                                           same_release=True)
            g3_delta = g3_lane_transition(before, before, old_g3, new_g3, old_g3_runtime, new_g3_runtime, old_manifest, manifest, running, expected)
            validate_hold_env(before, before, delta, b00106_delta,
                              expected if before.get(B00106_SOURCE_MERGE) else None, running,
                              disable_only=new_disable is not None, g3_delta=g3_delta)
            vps_stamp=vps_custody(new_vps) if new_vps is not None else None
            vps_owner_stamp=vps_owner_custody(new_vps_owner) if new_vps_owner is not None else None
            vps_owner_verifier_stamp=vps_owner_verifier_custody(new_vps_owner_verifier,new_vps_owner_executor) if new_vps_owner_verifier is not None else None
            verify_hold_review(manifest, expected)
            if new_g3_runtime is not None:
                verify_g3_runtime_review(manifest)
                verify_g3_consumed_repair(manifest)
            if new_b00106 is not None and continuation is None:
                verify_b00106_refresh_review(manifest, expected)
            require(keys == auth_custody() and authority == hold_authority(before)
                    and core == check_core_off() and stamp == protected_hold(path)
                    and previous_overlay_stamp == protected_hold(previous_overlay)
                    and (new_vps is None or vps_stamp==vps_custody(new_vps))
                    and (new_vps_owner is None or vps_owner_stamp==vps_owner_custody(new_vps_owner))
                    and (new_vps_owner_verifier is None or vps_owner_verifier_stamp==vps_owner_verifier_custody(new_vps_owner_verifier))
                    and unchanged_replacement_exclusion_backup(old_authority_transition_stamp),
                    "HOLD_EVIDENCE_CHANGED")
            return ["CURRENT"]
        extra = extra[:-1]
    else:
        vps_scope(before,old,None)
        vps_owner_scope(before,old,None,None,None)
        old_vps_owner = None
        old_vps_owner_verifier = None
        old_vps_owner_executor = None
        require(before.get(REVIEW+"MERGE") == running and running != expected,
                "HOLD_PRIOR_BINDING")
        old_path = None
        old_stamp = None
        previous_overlay = None
        previous_overlay_stamp = None
    try:
        output("git", "merge-base", "--is-ancestor", running, expected)
    except (OSError, subprocess.SubprocessError):
        raise Hold("HOLD_NOT_FORWARD_RELEASE") from None
    require(manifest["priorMergeSha"] == running and manifest["priorImage"] == old["image"]
            and manifest["priorImageId"] == live["Image"], "HOLD_PRIOR_IDENTITY")
    nxt = path.with_name("compose-hold.yml")
    overlay_stamp = protected_hold(nxt)
    new_extra = extra + [str(nxt)]
    cfg, new = compose(base + new_extra)
    vps_mount_delta=int(new_vps is not None)-int(old_vps is not None)
    vps_owner_mount_delta=int(new_vps_owner is not None)-int(old_vps_owner is not None)
    vps_owner_verifier_mount_delta=int(new_vps_owner_verifier is not None)-int(old_vps_owner_verifier is not None)
    check_shape(live, cfg, new, vps_delta=vps_mount_delta, vps_owner_delta=vps_owner_mount_delta,
                vps_owner_verifier_delta=vps_owner_verifier_mount_delta)
    build_context_delta=vps_owner_build_context_transition(old,new,new_vps_owner)
    ignore={"environment","image"}|({"volumes"} if (vps_mount_delta or vps_owner_mount_delta or vps_owner_verifier_mount_delta) else set()) | ({"build"} if build_context_delta else set())
    require({k:v for k,v in old.items() if k not in ignore} ==
            {k:v for k,v in new.items() if k not in ignore}, "HOLD_SERVICE_DRIFT")
    if vps_mount_delta or vps_owner_mount_delta or vps_owner_verifier_mount_delta:
        require([v for v in old["volumes"] if not vps_related_mount(v)] ==
                [v for v in new["volumes"] if not vps_related_mount(v)], "VPS_UNRELATED_MOUNT_DRIFT")
    require(new["image"] == "ai-task-hub:dev-hold-" + expected[:12]
            and new["image"] != old["image"], "HOLD_DISTINCT_IMAGE")
    rollback, = docker("image", "inspect", old["image"])
    require(rollback["Id"] == live["Image"], "ROLLBACK_IMAGE")
    defaults = env(current["Config"]["Env"])
    if built:
        image, = docker("image", "inspect", new["image"])
        require(image["Id"] != live["Image"] and image["Config"].get("User") == "node",
                "HOLD_NEW_IMAGE")
        defaults = env(image["Config"]["Env"])
    target = {**defaults, **new["environment"]}
    require(auth_state(target, new), "HOLD_AUTH_REQUIRED")
    vps_scope(target,new,new_vps)
    vps_owner_scope(target,new,new_vps_owner,new_vps_owner_verifier,new_vps_owner_executor)
    vps_stamp=vps_custody(new_vps) if new_vps is not None else None
    vps_owner_stamp=vps_owner_custody(new_vps_owner) if new_vps_owner is not None else None
    vps_owner_verifier_stamp=vps_owner_verifier_custody(new_vps_owner_verifier) if new_vps_owner_verifier is not None else None
    delta = job08_transition(before, target, old_spec, new_spec, running, expected, core)
    b00106_delta = b00106_refresh_transition(before, target, old_b00106, new_b00106, running, expected, manifest["priorMergeSha"], disable_only=new_disable is not None, continuation=continuation)
    disable_delta = b00106_disable_only_transition(before, target, new_disable, manifest, running, expected)
    g3_delta = g3_lane_transition(before, target, old_g3, new_g3, old_g3_runtime, new_g3_runtime, old_manifest, manifest, running, expected)
    vps_owner_executor_delta=int(new_vps_owner_executor is not None)-int(old_vps_owner_executor is not None)
    validate_hold_env(before, target, delta, b00106_delta, expected, running,
                      disable_only=new_disable is not None, g3_delta=g3_delta,
                      vps_delta=(frozenset(VPS_ENV) if vps_mount_delta else frozenset()) |
                                (frozenset(VPS_OWNER_ENV) if vps_owner_mount_delta else frozenset()) |
                                (frozenset(VPS_OWNER_EXECUTOR_ENV) if vps_owner_executor_delta else frozenset()))
    require(authority == hold_authority(target), "HOLD_AUTHORITY_CHANGED")
    verify_hold_review(manifest, expected)
    if new_g3_runtime is not None:
        verify_g3_runtime_review(manifest)
        verify_g3_consumed_repair(manifest)
    if continuation is not None:
        verify_r11_consumed_checkpoint(manifest, old_manifest)
    elif new_b00106 is not None:
        verify_b00106_refresh_review(manifest, expected)
    require(keys == auth_custody() and authority == hold_authority(before)
            and core == check_core_off() and stamp == protected_hold(path) and overlay_stamp == protected_hold(nxt)
            and (old_path is None or old_stamp == protected_hold(old_path))
            and (previous_overlay is None or previous_overlay_stamp == protected_hold(previous_overlay))
            and (new_vps is None or vps_stamp==vps_custody(new_vps))
            and (new_vps_owner is None or vps_owner_stamp==vps_owner_custody(new_vps_owner))
            and (new_vps_owner_verifier is None or vps_owner_verifier_stamp==vps_owner_verifier_custody(new_vps_owner_verifier))
            and unchanged_replacement_exclusion_backup(old_authority_transition_stamp),
            "HOLD_EVIDENCE_CHANGED")
    ids = [protected(Path(f)) for f in extra]
    fingerprint = digest(json.dumps([ids, stamp, overlay_stamp, old_stamp, previous_overlay_stamp,
                                     old_authority_transition_stamp, keys, authority, core,
                                     sorted(disable_delta), *([sorted(g3_delta)] if g3_delta else []),
                                     *([vps_stamp] if new_vps is not None else []),
                                     *([vps_owner_stamp] if new_vps_owner is not None else []),
                                     *([vps_owner_verifier_stamp] if new_vps_owner_verifier is not None else []),
                                     *([new_vps_owner_executor] if new_vps_owner_executor is not None else [])]).encode())
    return ["PRESERVE "+live["Id"]+" "+new["image"]+" "+fingerprint, *new_extra]


def plan(expected, env_file, base, built=False):
    require(SHA.fullmatch(expected) and env_file == ENV, "DEV_TARGET")
    # A failed Docker call is not evidence that this is a first deployment.
    ids = output("docker", "ps", "-aq", "--no-trunc", "--filter", "name=^/"+NAME+"$").split()
    installed = os.path.lexists(ROOT)
    if not ids:
        require(not installed and not os.path.lexists(HOLD_ROOT), "ACTIVE_CONTAINER_REQUIRED")
        return ["BASE"]
    require(len(ids) == 1, "AMBIGUOUS_CONTAINER")
    live, = docker("inspect", "--type", "container", ids[0].decode())
    require(live["Name"] == "/"+NAME, "CONTAINER")
    labels = live["Config"]["Labels"]
    before = env(live["Config"]["Env"])
    if not installed:
        require(not os.path.lexists(HOLD_ROOT) and str(ROOT) not in labels.get(CONFIG+"project.config_files", "") and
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
    require(SHA.fullmatch(running) and before.get(REVIEW+"HEAD") == before.get(SOURCE),
            "ACTIVE_BINDING")
    require(SHA.fullmatch(before.get(SOURCE, "")) and before["NODE_ENV"] == "development"
            and before["APP_ENV"] == "development", "ACTIVE_SOURCE")
    # Independent lane is explicit and exact-SHA only; no fallback from a
    # malformed manifest or from an already HOLD-only running release.
    hold_requested = has_hold_manifest(expected)
    if hold_requested or before.get(HOLD_MARKER) == "true" or hold_layer(extra[-1]):
        return independent_hold_plan(expected, running, before, live, current, old, base, extra, built)
    require(before.get(REVIEW+"MERGE") == running, "ACTIVE_BINDING")
    old_auth = auth_state(before, old)
    if old_auth:
        require(current["Config"].get("User") == "node" and live["Config"].get("User") == "node", "AUTH_RUNTIME_USER")
    if running == expected:
        validate_env(before, before, expected)
        check_authority(before, expected)
        if old_auth:
            prior_keys = auth_custody()
            verify_review(before, expected)
            require(prior_keys == auth_custody(), "AUTH_KEY_CHANGED")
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
    new_auth = auth_state({**defaults, **new["environment"]}, new)
    require(not old_auth or new_auth, "AUTH_DOWNGRADE")
    add_auth = new_auth and not old_auth
    check_shape(live, cfg, new, add_auth)
    # Permit exactly the reviewed, read-only credential bind on initial enable.
    # No other service, volume, network, port or environment change is admitted.
    ignore = {"environment", "image"} | ({"volumes"} if add_auth else set())
    require({k:v for k,v in new.items() if k not in ignore} ==
            {k:v for k,v in old.items() if k not in ignore}, "SERVICE_DRIFT")
    if add_auth:
        require([v for v in new["volumes"] if v != AUTH_MOUNT] == old["volumes"], "SERVICE_DRIFT")
    key_stamps = auth_custody() if new_auth else None
    require(new["image"] != old["image"] and
            re.fullmatch(r"ai-task-hub:dev-[a-z0-9._-]+", new["image"]) and
            expected[:8] in new["image"], "DISTINCT_IMAGE_REQUIRED")
    rollback, = docker("image", "inspect", old["image"])
    require(rollback["Id"] == live["Image"], "ROLLBACK_IMAGE")
    if built:
        image, = docker("image", "inspect", new["image"])
        require(image["Id"] != live["Image"], "IMAGE_NOT_REPLACED")
        defaults = env(image["Config"]["Env"])
        if new_auth:
            require(image["Config"].get("User") == "node", "AUTH_RUNTIME_USER")
    target = {**defaults, **new["environment"]}
    require(auth_state(target, new) == new_auth, "AUTH_IMAGE_CONFIG")
    validate_env(before, target, expected, add_auth)
    check_authority(target, expected)
    verify_review(target, expected)
    if new_auth:
        require(key_stamps == auth_custody(), "AUTH_KEY_CHANGED")
    # Compare identities a second time after the build. No rendered secrets
    # or approval documents are returned to the shell.
    identities = [protected(Path(p)) for p in [*extra, plan_path, ROOT / "exclusion.json"]]
    fingerprint = digest(json.dumps([identities, key_stamps]).encode())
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

