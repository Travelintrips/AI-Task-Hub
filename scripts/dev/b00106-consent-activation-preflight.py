#!/usr/bin/env python3
"""Explicit DEV-only B001-06 consent HTTP activation gate.

The existing OFF-only staging preflight MUST succeed first. This separate
root-controlled compose override is never added by default. It does not grant
Owner approval, dispatch, claim, worker, ACK or PROD permissions.
"""
import hashlib
import json
import os
import stat
import sys
from pathlib import Path

REVIEW_MOUNT = "/etc/ai-task/b00106-owner-otp"
ROOT = Path(REVIEW_MOUNT)
OVERRIDE = ROOT / "compose-otp-consent-dev.yml"
SOURCE = Path("artifacts/api-server/src/lib/b00106-owner-otp-http-router.mjs")
EXPECTED = (
    'services:\n'
    '  app:\n'
    '    environment:\n'
    '      B00106_OWNER_OTP_ISSUE_ENABLED: "true"\n'
    '      B00106_OWNER_OTP_HTTP_BINDING_ENABLED: "true"\n'
    '      B00106_CONFIRMED_CONSENT_STAGE_ENABLED: "true"\n'
)
FLAGS = ("B00106_OWNER_OTP_ISSUE_ENABLED",
         "B00106_OWNER_OTP_HTTP_BINDING_ENABLED",
         "B00106_CONFIRMED_CONSENT_STAGE_ENABLED")
CONSENT_ROLES = {
    "WRITER": "ai_task_b00106_consent_writer_dev",
    "READER": "ai_task_b00106_consent_reader_dev",
}
def deny(reason):
    raise ValueError(reason)

def validate(config, source_bytes):
    app = config.get("services", {}).get("app", {})
    env = app.get("environment", {})
    if not isinstance(env, dict):
        deny("APP_ENV_REQUIRED")
    if env.get("NODE_ENV") != "development" or env.get("APP_ENV") != "development":
        deny("DEV_ONLY")
    if any(env.get(k) != "true" for k in FLAGS):
        deny("EXACT_THREE_CONSENT_GATES_REQUIRED")
    if env.get("AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED") != "false":
        deny("POSTNATIVE_CLAIM_MUST_REMAIN_OFF")
    if env.get("B00106_REVIEW_SOURCE_SHA256") != hashlib.sha256(source_bytes).hexdigest():
        deny("PINNED_OTP_SOURCE_REQUIRED")
    if env.get("SMTP_HOST") != "smtp.hostinger.com" or env.get("SMTP_PORT") != "465":
        deny("EXISTING_CORPORATE_SMTP_ONLY")
    for suffix, expected_role in CONSENT_ROLES.items():
        prefix = "B00106_CONSENT_" + suffix + "_DB_"
        if (env.get(prefix+"HOST") != "db.xssrfshdrtdfupgqwfdw.supabase.co"
            or env.get(prefix+"PORT") != "5432"
            or env.get(prefix+"USER") != expected_role
            or not isinstance(env.get(prefix+"PASSWORD"), str)
            or len(env[prefix+"PASSWORD"]) < 16):
            deny("PINNED_DISTINCT_CONSENT_ROLE_REQUIRED")
    if env["B00106_CONSENT_WRITER_DB_PASSWORD"] == env["B00106_CONSENT_READER_DB_PASSWORD"]:
        deny("CROSS_ROLE_SECRET_REUSE")
    mounts = app.get("volumes", [])
    if not isinstance(mounts, list):
        deny("MOUNT_LIST_REQUIRED")
    review = [x for x in mounts if isinstance(x, dict) and
              x.get("target") == REVIEW_MOUNT]
    if (len(review) != 1 or review[0].get("source") != REVIEW_MOUNT or
        review[0].get("read_only") is not True):
        deny("READONLY_OWNER_REVIEW_MOUNT_REQUIRED")
    if any(not isinstance(x, dict) or x.get("read_only") is not True
           for x in mounts):
        deny("TRUST_MOUNTS_MUST_STAY_READONLY")
    return {"ready": True, "claimPermitted": False, "releasePermitted": False}

def validate_host():
    for path, mode, uid, gid in (
        (Path("/etc/ai-task"), 0o750, 0, 0),
        (ROOT, 0o750, 0, 1000),
        (OVERRIDE, 0o600, 0, 0),
    ):
        s = os.lstat(path)
        if (s.st_uid != uid or s.st_gid != gid
            or stat.S_IMODE(s.st_mode) != mode
            or (not stat.S_ISDIR(s.st_mode) if path != OVERRIDE
                else not stat.S_ISREG(s.st_mode) or s.st_nlink != 1)):
            deny("ROOT_CUSTODY_REQUIRED")
    if OVERRIDE.read_text() != EXPECTED:
        deny("EXACT_ON_ONLY_OVERRIDE_REQUIRED")

def main():
    try:
        validate_host()
        report = validate(json.load(sys.stdin), SOURCE.read_bytes())
        if report["ready"] is not True or report["claimPermitted"] is not False:
            deny("NONAUTHORIZING_ONLY")
        print("B00106_DEV_CONSENT_HTTP_ACTIVATION_PREFLIGHT=PASS")
        print("B00106_CLAIM_WORKER_ACK_PROD=NO_GO")
        print("SECRETS_NOT_PRINTED=TRUE")
        return 0
    except Exception:
        print("B00106_DEV_CONSENT_HTTP_ACTIVATION_PREFLIGHT=NO_GO")
        return 2

if __name__ == "__main__":
    sys.exit(main())
