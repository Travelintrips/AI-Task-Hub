#!/usr/bin/env python3
"""DEV-only admission for reusing existing B001-06 root-owned OTP/HMAC/SMTP.
Never prints credential values, calls providers, writes DB or enables features.
"""
import base64
import hashlib
import json
import os
import re
import stat
import sys
from pathlib import Path

STAGE = Path("/etc/ai-task/b00106-owner-otp/compose-otp-disabled-stage.yml")
SECRET_DIR = Path("/etc/ai-task/b00106-owner-otp-server-secrets")
REVIEW_DIR = Path("/etc/ai-task/b00106-owner-otp")
SOURCE = Path("artifacts/api-server/src/lib/b00106-owner-otp-http-router.mjs")
FILES = ("runtime-credentials.raw.env", "runtime-ca.env", "consent-disabled.raw.env")
FLAGS = ("B00106_OWNER_OTP_ISSUE_ENABLED", "B00106_OWNER_OTP_HTTP_BINDING_ENABLED",
         "B00106_CONFIRMED_CONSENT_STAGE_ENABLED",
         "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED")
ROLES = {
    "ISSUER": "ai_task_b00106_v2_owner_issuer_dev",
    "RATE": "ai_task_b00106_owner_rate_dev",
    "APPROVAL_READER": "ai_task_b00106_owner_approval_reader_dev",
    "APPROVAL_WRITER": "ai_task_b00106_owner_approval_writer_dev",
}
REQUIRED = (
    "B00106_OWNER_CSRF_SECRET_BASE64URL", "B00106_OTP_SECRET_BASE64URL",
    "B00106_REVIEW_SECRET_BASE64URL", "B00106_REVIEW_SOURCE_SHA256",
    *[f"B00106_{name}_DB_{field}" for name in ROLES
      for field in ("HOST", "PORT", "USER", "PASSWORD")],
    "B00106_DB_CA_PEM", "B00106_DB_CA_SHA256",
    "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_FROM", "SMTP_PASS",
)
KEYS = ("B00106_OWNER_CSRF_SECRET_BASE64URL", "B00106_OTP_SECRET_BASE64URL",
        "B00106_REVIEW_SECRET_BASE64URL")

def reject(code):
    raise ValueError(code)

def valid_key(text):
    if not isinstance(text, str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", text):
        return False
    try:
        data = base64.urlsafe_b64decode(text + "=")
        return len(data) == 32 and base64.urlsafe_b64encode(data).rstrip(b"=").decode() == text
    except ValueError:
        return False

def validate(config, source_bytes):
    app = config.get("services", {}).get("app", {})
    env = app.get("environment", {})
    if not isinstance(env, dict):
        reject("APP_ENV_FORMAT")
    if any(not isinstance(env.get(k), str) or not env[k] for k in REQUIRED):
        reject("REQUIRED_EXISTING_CONFIG_INCOMPLETE")
    if any(env.get(k) != "false" for k in FLAGS):
        reject("DEV_FEATURE_FLAG_MUST_REMAIN_OFF")
    if env.get("NODE_ENV") != "development" or env.get("APP_ENV") != "development":
        reject("DEV_ENV_ONLY")
    if env["B00106_REVIEW_SOURCE_SHA256"] != hashlib.sha256(source_bytes).hexdigest():
        reject("REVIEW_SOURCE_PIN_DRIFT")
    if len(set(env[k] for k in KEYS)) != 3 or any(not valid_key(env[k]) for k in KEYS):
        reject("THREE_SEPARATE_32BYTE_KEYS_REQUIRED")
    ca = env["B00106_DB_CA_PEM"]
    if ("-----BEGIN CERTIFICATE-----" not in ca or
        "-----END CERTIFICATE-----" not in ca or
        hashlib.sha256(ca.encode()).hexdigest() != env["B00106_DB_CA_SHA256"]):
        reject("DATABASE_TLS_CA_HASH_DRIFT")
    passwords = []
    for name, login in ROLES.items():
        prefix = f"B00106_{name}_DB_"
        if (env[prefix+"HOST"] != "db.xssrfshdrtdfupgqwfdw.supabase.co"
            or env[prefix+"PORT"] != "5432"
            or env[prefix+"USER"] != login
            or len(env[prefix+"PASSWORD"]) < 16):
            reject("SCOPED_DATABASE_ROLE_MISMATCH")
        passwords.append(env[prefix+"PASSWORD"])
    if len(set(passwords)) != 4:
        reject("DATABASE_CREDENTIAL_REUSE_CROSS_ROLES")
    sender = env["SMTP_USER"]
    if (env["SMTP_HOST"] != "smtp.hostinger.com" or env["SMTP_PORT"] != "465"
        or not isinstance(sender, str)
        or not re.fullmatch(r"[^\s@]+@cstlogistic\.co\.id", sender)
        or env["SMTP_FROM"] != sender or not env["SMTP_PASS"]):
        reject("APPROVED_CORPORATE_SMTP_REUSE_REQUIRED")
    volumes = app.get("volumes", [])
    matches = [v for v in volumes if v.get("target") == str(REVIEW_DIR)]
    if (len(matches) != 1 or matches[0].get("source") != str(REVIEW_DIR)
        or matches[0].get("read_only") is not True):
        reject("B00106_READONLY_REVIEW_MOUNT_REQUIRED")
    if any(v.get("read_only") is not True for v in volumes):
        reject("EXISTING_TRUST_MOUNTS_MUST_STAY_READONLY")
    return {"fields": len(REQUIRED), "old_features_off": True, "claim_off": True}

def secure_path(path, kind, mode, uid=0, gid=0):
    st = os.lstat(path)
    if (kind == "file" and not stat.S_ISREG(st.st_mode)
        or kind == "dir" and not stat.S_ISDIR(st.st_mode)
        or st.st_uid != uid or st.st_gid != gid
        or stat.S_IMODE(st.st_mode) != mode
        or kind == "file" and st.st_nlink != 1):
        reject("HOST_ROOT_CUSTODY_UNSAFE")

def validate_host():
    secure_path(Path("/etc/ai-task"), "dir", 0o750)
    secure_path(SECRET_DIR, "dir", 0o700)
    secure_path(REVIEW_DIR, "dir", 0o750, uid=0, gid=1000)
    secure_path(STAGE, "file", 0o600)
    for name in FILES:
        secure_path(SECRET_DIR / name, "file", 0o600)
    # Stage file may only express the existing OFF-only mode.
    stage_text = STAGE.read_text()
    if "B00106_OWNER_OTP_ISSUE_ENABLED: \"false\"" not in stage_text:
        reject("STAGE_ON_MUST_BE_OFF")
    if "B00106_OWNER_OTP_HTTP_BINDING_ENABLED: \"false\"" not in stage_text:
        reject("STAGE_HTTP_MUST_BE_OFF")
    if "B00106_CONFIRMED_CONSENT_STAGE_ENABLED: \"false\"" not in stage_text:
        reject("STAGE_CONSENT_MUST_BE_OFF")

def main():
    try:
        validate_host()
        planned = json.load(sys.stdin)
        report = validate(planned, SOURCE.read_bytes())
        print(f"B00106_REUSE_EXISTING_DEV_PREFLIGHT=PASS_{report['fields']}_FIELDS")
        print("B00106_FEATURE_FLAGS_OFF=TRUE")
        print("B00106_NO_SECRETS_PRINTED=TRUE")
        return 0
    except Exception as err:
        # Do not echo exceptions from parsers or external tools; they may
        # contain YAML values or credential-bearing paths.
        print("B00106_REUSE_EXISTING_DEV_PREFLIGHT=NO_GO")
        print("B00106_PRECHECK_CLASS="+type(err).__name__)
        return 2

if __name__ == "__main__":
    sys.exit(main())
