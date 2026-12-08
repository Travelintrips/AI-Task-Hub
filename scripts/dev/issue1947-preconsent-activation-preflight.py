#!/usr/bin/env python3
"""CST Issue1947 DEV-only Owner HTTP activation, AFTER the existing OFF stage.

A root-owned Unix socket with a strict fixed-path GitHub GET service holds
the host's existing GitHub CLI credential. No Github token is exposed to the
app. The original Core source/approval verifier is not weakened or bypassed.
This allows only the DEV Owner preconsent route; NOT Core Phase0, worker, DB
or PROD authorization. No SMTP/OTP is sent by deployment.
"""
import copy
import importlib.util
import json
import os
import stat
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
STAGE_FILE = HERE / "issue1947-preconsent-staging-preflight.py"
spec = importlib.util.spec_from_file_location("issue1947_off_stage", STAGE_FILE)
stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage)

ACTIVE_OVERRIDE = Path("/etc/ai-task/issue1947-preconsent/compose-preconsent-owner-otp-dev.yml")
SOCKET_DIR = Path("/var/lib/cst-issue1947-gh-readonly")
SOCKET_FILE = SOCKET_DIR / "read.sock"
ACTIVE_YAML = (
    'services:\n'
    '  app:\n'
    '    environment:\n'
    '      ISSUE1947_PHASE0_PRECONSENT_ENABLED: "true"\n'
    '      ISSUE1947_GITHUB_ROOT_SOCKET_DIR: "/var/lib/cst-issue1947-gh-readonly"\n'
    '    volumes:\n'
    '      - type: bind\n'
    '        source: /var/lib/cst-issue1947-gh-readonly\n'
    '        target: /var/lib/cst-issue1947-gh-readonly\n'
    '        read_only: true\n'
)
UNAUTHORIZED_FLAGS = (
    "CST_PHASE0_ENABLED",
    "CST_PHASE0_CUTOVER_ENABLED",
    "CST_PHASE0_WORKER_ENABLED",
    "ISSUE1947_PHASE0_RELEASE_AUTHORIZED",
    "ISSUE1947_CORE_PHASE0_ENABLED",
)


def deny(code):
    raise ValueError("ISSUE1947_OWNER_HTTP_" + code)


def check_override(body):
    if body != ACTIVE_YAML:
        deny("ROOT_ACTIVATION_OVERRIDE_NOT_EXACT")
    return True


def validate_final(config, stage_values):
    if not isinstance(config, dict):
        deny("COMPOSE_JSON_REQUIRED")
    services = config.get("services")
    app = services.get("app") if isinstance(services, dict) else None
    if not isinstance(app, dict) or not isinstance(app.get("environment"), dict):
        deny("APP_ENV_REQUIRED")
    env = app["environment"]
    if env.get("ISSUE1947_PHASE0_PRECONSENT_ENABLED") != "true":
        deny("ACTIVATION_FLAG_NOT_EXPLICIT")
    if env.get("ISSUE1947_GITHUB_ROOT_SOCKET_DIR") != str(SOCKET_DIR):
        deny("ROOT_SOCKET_ENV_PIN_DRIFT")
    if "CST_PHASE0_GITHUB_TOKEN_READONLY" in env:
        deny("BROAD_GITHUB_CREDENTIAL_IN_CONTAINER_DENIED")
    if any(env.get(k, "false") != "false" for k in UNAUTHORIZED_FLAGS):
        deny("CORE_WORKER_SCHEMA_PROD_AUTH_NOT_ALLOWED")
    # The reviewed ON override adds exactly one RO bind. The existing OFF
    # stage and its B00106 isolation were admitted earlier, unchanged.
    mounts = app.get("volumes", [])
    selected = [
        x for x in mounts if isinstance(x, dict)
        and x.get("target") == str(SOCKET_DIR)
    ]
    if (len(selected) != 1 or selected[0].get("type") != "bind"
            or selected[0].get("source") != str(SOCKET_DIR)
            or selected[0].get("read_only") is not True):
        deny("ROOT_UNIX_SOCKET_READ_ONLY_BIND_REQUIRED")
    # Revalidate all existing source+owner+bundle+HMAC+SMTP+worker flags
    # by reconstructing the stage-only configuration *without lowering gates*.
    stage_only = copy.deepcopy(config)
    e = stage_only["services"]["app"]["environment"]
    e["ISSUE1947_PHASE0_PRECONSENT_ENABLED"] = "false"
    e.pop("ISSUE1947_GITHUB_ROOT_SOCKET_DIR", None)
    stage_only["services"]["app"]["volumes"] = [
        x for x in mounts if not (
            isinstance(x, dict) and x.get("target") == str(SOCKET_DIR)
        )
    ]
    stage.validate_resolved(stage_only)
    stage.validate_staged_values(stage_only, stage_values)
    return True


def check_path(path, is_dir, owner, group, permissions):
    try:
        st = path.lstat()
    except OSError:
        deny("HOST_TRUST_PATH_NOT_FOUND")
    if stat.S_ISLNK(st.st_mode) or st.st_uid != owner or st.st_gid != group:
        deny("HOST_TRUST_PATH_OWNER_INVALID")
    if stat.S_IMODE(st.st_mode) != permissions:
        deny("HOST_TRUST_PATH_MODE_INVALID")
    if is_dir and not stat.S_ISDIR(st.st_mode):
        deny("HOST_TRUST_DIRECTORY_REQUIRED")
    if not is_dir and not stat.S_ISREG(st.st_mode):
        deny("HOST_TRUST_FILE_REQUIRED")
    if not is_dir and st.st_nlink != 1:
        deny("HOST_TRUST_FILE_LINK_COUNT_DENIED")


def validate_host():
    if os.name != "posix":
        deny("POSIX_VPS_ONLY")
    staged_values = stage.validate_host()
    check_path(ACTIVE_OVERRIDE, False, 0, 0, 0o600)
    check_override(ACTIVE_OVERRIDE.read_text())
    check_path(SOCKET_DIR, True, 0, 1000, 0o750)
    try:
        st=SOCKET_FILE.lstat()
    except OSError:
        deny("ROOT_GITHUB_SOCKET_MISSING")
    if (not stat.S_ISSOCK(st.st_mode) or st.st_uid != 0 or
            st.st_gid != 1000 or stat.S_IMODE(st.st_mode) != 0o660):
        deny("ROOT_GITHUB_SOCKET_CUSTODY_DENIED")
    return staged_values


if __name__ == "__main__":
    try:
        admitted = validate_host()
        validate_final(json.load(sys.stdin), admitted)
        print("ISSUE1947_DEV_PRECONSENT_HTTP_ACTIVATION_GATE=PASS")
        print("ISSUE1947_GITHUB_BEARER_NOT_IN_CONTAINER=PASS")
        print("ISSUE1947_B00106_CLAIM_WORKER=NO_GO")
        print("ISSUE1947_OWNER_OTP_NOT_SENT=TRUE")
        print("ISSUE1947_CORE_PHASE0_AND_PROD_AUTHORIZED=FALSE")
    except Exception:
        # Docker Compose JSON and root paths must never leak through diagnostics.
        print("ISSUE1947_DEV_PRECONSENT_HTTP_ACTIVATION_GATE=NO_GO", file=sys.stderr)
        sys.exit(2)
