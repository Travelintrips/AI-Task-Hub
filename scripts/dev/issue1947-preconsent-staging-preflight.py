#!/usr/bin/env python3
"""Issue1947 DEV-only, default-OFF compose staging admission (NO RELEASE).

Read Docker Compose's resolved JSON from stdin, never emit any environment
values. The separate root-only env_file is interpreted by Docker Compose,
and the only writable bind is the dedicated UID-1000 receipt directory.

This is intentionally an OFF-only stage: subsequent live OTP activation needs
a separate authorized DEV admission. No SQL, SMTP, worker or PROD mutations.
"""
import base64
import json
import os
import re
import stat
import sys
from pathlib import Path

HOST_DIR = Path("/etc/ai-task/issue1947-preconsent")
OVERRIDE = HOST_DIR / "compose-preconsent-disabled-stage.yml"
STAGE_ENV = Path("/etc/ai-task/issue1947-preconsent.staged.env")
RECEIPT = Path("/var/lib/cst-issue1947-preconsent")
CORE_SHA = "d1c294bc29984f4fdfb99ea45240514e5bd785e6"
OWNER_ID = "27"
HUB_OWNER_ID = "google_103728868378401731050"
PROJECT_ID = "xssrfshdrtdfupgqwfdw"
KEYS = ("ISSUE1947_PHASE0_INTENT_KEY", "ISSUE1947_PHASE0_AUDIT_KEY")
EXPECTED_OVERRIDE = (
    "services:\n"
    "  app:\n"
    "    env_file:\n"
    "      - /etc/ai-task/issue1947-preconsent.staged.env\n"
    "    volumes:\n"
    "      - type: bind\n"
    "        source: /var/lib/cst-issue1947-preconsent\n"
    "        target: /var/lib/cst-issue1947-preconsent\n"
    "        read_only: false\n"
)
ALLOWED_STAGE_KEYS = frozenset((
    "ISSUE1947_PHASE0_PRECONSENT_ENABLED",
    "ISSUE1947_PHASE0_SOURCE_HEAD",
    "ISSUE1947_PHASE0_PROJECT",
    "ISSUE1947_PHASE0_OWNER_ID",
    "ISSUE1947_PHASE0_HUB_OWNER_ID",
    "ISSUE1947_PHASE0_OWNER_EMAIL",
    "ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256",
    "ISSUE1947_PHASE0_AUDIT_KEY",
    "ISSUE1947_PHASE0_INTENT_KEY",
    "ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR",
))

B00106_FORBIDDEN_EXECUTION_FLAGS = (
    "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED",
    "AI_TASK_DEV_B00106_WORKER_EXECUTE",
    "AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED",
    "AI_TASK_DEV_B00106_POSTNATIVE_WORKER_EXECUTE",
    "AI_TASK_DEV_B00106_POSTNATIVE_ACK_HOST_EXECUTE",
    "AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED",
    "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_CAPTURE_ENABLED",
)


def fail(code):
    raise ValueError("ISSUE1947_STAGE_" + code)


def is_key(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", value):
        return False
    try:
        bytes_ = base64.urlsafe_b64decode(value + "=")
        return len(bytes_) == 32 and base64.urlsafe_b64encode(bytes_).rstrip(b"=").decode() == value
    except (ValueError, TypeError):
        return False


def validate_staged_sources(override_text, stage_env_text):
    # The host-only overlay must have EXACTLY one env_file and one RW bind.
    # Reject any second env_file, environment entry, hook or B001-06 override.
    if override_text != EXPECTED_OVERRIDE:
        fail("ROOT_OVERLAY_SHAPE_CHANGED")
    lines = stage_env_text.splitlines()
    if len(lines) != len(ALLOWED_STAGE_KEYS):
        fail("STAGED_ENV_EXTRA_OR_MISSING_KEYS")
    keys = {}
    for line in lines:
        if not re.fullmatch(r"[A-Z][A-Z0-9_]*=.+", line):
            fail("STAGED_ENV_FORMAT_DENIED")
        k, v = line.split("=", 1)
        if k in keys:
            fail("STAGED_ENV_DUPLICATE_KEY")
        keys[k] = v
    if frozenset(keys) != ALLOWED_STAGE_KEYS:
        fail("STAGED_ENV_NAMESPACE_DENIED")
    if keys.get("ISSUE1947_PHASE0_PRECONSENT_ENABLED") != "false":
        fail("STAGED_ENV_FEATURE_MUST_BE_OFF")
    return keys


def validate_staged_values(document, stage_values):
    env = document.get("services", {}).get("app", {}).get("environment", {})
    if not isinstance(env, dict) or any(env.get(k) != v for k, v in stage_values.items()):
        fail("STAGED_ENV_OVERWRITE_DENIED")
    return True


def validate_resolved(document):
    if not isinstance(document, dict):
        fail("JSON_INVALID")
    services = document.get("services")
    app = services.get("app") if isinstance(services, dict) else None
    if not isinstance(app, dict):
        fail("APP_MISSING")
    env = app.get("environment")
    if not isinstance(env, dict):
        fail("ENV_NOT_MAP")
    if env.get("NODE_ENV") != "development" or env.get("APP_ENV") != "development":
        fail("NOT_DEV")
    if env.get("PUBLIC_APP_BASE_URL", "").rstrip("/") != "https://dev-ai-task.cstlogistic.co.id":
        fail("ORIGIN_MISMATCH")
    if env.get("ISSUE1947_PHASE0_PRECONSENT_ENABLED") != "false":
        fail("FEATURE_MUST_BE_OFF")
    expected = {
        "ISSUE1947_PHASE0_SOURCE_HEAD": CORE_SHA,
        "ISSUE1947_PHASE0_PROJECT": PROJECT_ID,
        "ISSUE1947_PHASE0_OWNER_ID": OWNER_ID,
        "ISSUE1947_PHASE0_HUB_OWNER_ID": HUB_OWNER_ID,
        "ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR": str(RECEIPT),
    }
    if any(env.get(k) != v for k, v in expected.items()):
        fail("PIN_OR_DIRECTORY_MISMATCH")
    email = env.get("ISSUE1947_PHASE0_OWNER_EMAIL")
    if not isinstance(email, str) or len(email) > 320 or email != email.lower().strip() or not re.fullmatch(r"[^ \r\n@<>]+@[^ \r\n@<>]+\.[^ \r\n@<>]+", email):
        fail("OWNER_EMAIL_UNPINNED")
    digest = env.get("ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256")
    if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
        fail("BUNDLE_DIGEST_INVALID")
    values = [env.get(k) for k in KEYS]
    if any(not is_key(k) for k in values) or values[0] == values[1]:
        fail("SEPARATE_256BIT_KEYS_REQUIRED")
    b00106_keys = (
        env.get("B00106_OWNER_CSRF_SECRET_BASE64URL"),
        env.get("B00106_OTP_SECRET_BASE64URL"),
        env.get("B00106_REVIEW_SECRET_BASE64URL"),
    )
    if any(v in b00106_keys for v in values):
        fail("B00106_SECRET_REUSE_FORBIDDEN")
    # This is the FINAL rendered configuration, including every overlay.
    # Issue1947 staging must not grant any B001-06 claim/worker/ACK effect.
    if any(env.get(k, "false") != "false" for k in B00106_FORBIDDEN_EXECUTION_FLAGS):
        fail("B00106_CLAIM_WORKER_ACK_MUST_REMAIN_OFF")
    if (env.get("SMTP_HOST") != "smtp.hostinger.com" or env.get("SMTP_PORT") != "465"
            or not env.get("SMTP_PASS") or not env.get("SMTP_USER")
            or env.get("SMTP_FROM") != env.get("SMTP_USER")):
        fail("EXISTING_SMTP_REQUIRED")
    volumes = app.get("volumes")
    if not isinstance(volumes, list):
        fail("VOLUMES_MISSING")
    selected = [x for x in volumes if isinstance(x, dict) and x.get("target") == str(RECEIPT)]
    if len(selected) != 1 or selected[0].get("source") != str(RECEIPT) or selected[0].get("type") != "bind":
        fail("DEDICATED_BIND_REQUIRED")
    # Docker Compose omits read_only when false; absence means RW.
    if selected[0].get("read_only", False) is not False:
        fail("DEDICATED_BIND_NOT_WRITABLE")
    if any(isinstance(x, dict) and x.get("source") in (str(STAGE_ENV), str(HOST_DIR))
           for x in volumes):
        fail("ROOT_CREDENTIAL_DIRECTORY_MOUNT_FORBIDDEN")
    return True


def check_path(path, kind, uid, mode):
    try:
        st = path.lstat()
    except OSError:
        fail("STAGING_PATH_UNAVAILABLE")
    if stat.S_ISLNK(st.st_mode):
        fail("STAGING_SYMLINK_DENIED")
    if kind == "dir" and not stat.S_ISDIR(st.st_mode):
        fail("STAGING_DIR_EXPECTED")
    if kind == "file" and not stat.S_ISREG(st.st_mode):
        fail("STAGING_FILE_EXPECTED")
    if st.st_uid != uid or stat.S_IMODE(st.st_mode) != mode:
        fail("STAGING_OWNER_OR_MODE_DENIED")


def validate_host():
    if os.name != "posix":
        fail("POSIX_ROOT_REQUIRED")
    check_path(HOST_DIR, "dir", 0, 0o700)
    check_path(OVERRIDE, "file", 0, 0o600)
    check_path(STAGE_ENV, "file", 0, 0o600)
    check_path(RECEIPT, "dir", 1000, 0o700)
    return validate_staged_sources(OVERRIDE.read_text(), STAGE_ENV.read_text())


if __name__ == "__main__":
    try:
        expected_stage = validate_host()
        resolved = json.load(sys.stdin)
        validate_resolved(resolved)
        validate_staged_values(resolved, expected_stage)
        print("ISSUE1947_DEV_ROOT_STAGING=PASS")
        print("ISSUE1947_RECEIPT_UID1000_WRITABLE_BIND=PASS")
        print("ISSUE1947_DEV_PRECONSENT_ENABLED=FALSE")
        print("ISSUE1947_B00106_AND_PROD_UNCHANGED=PASS_SOURCE_ONLY")
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        # Constant error codes, never leak rendered env values or raw JSON.
        text = str(exc)
        if not text.startswith("ISSUE1947_STAGE_"):
            text = "ISSUE1947_STAGE_INPUT_INVALID"
        print(text, file=sys.stderr)
        sys.exit(2)
