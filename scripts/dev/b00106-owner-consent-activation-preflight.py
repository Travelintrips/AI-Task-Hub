#!/usr/bin/env python3
"""CST-DEV explicit consent OTP release admission, fail-closed / zero writes.
The baseline OFF-only custodian check remains unchanged. No OTP, SMTP, DB DML,
worker, claim, ACK, OpenClaw run, or PROD change happens in this validator.
"""
import base64
import importlib.util
import json
import os
import re
import stat
import sys
from pathlib import Path

LEGACY = Path("scripts/dev/b00106-existing-runtime-staging-preflight.py")
SIGNER = Path("/etc/ai-task/b00106-openclaw-review/server-review-hmac.key")
OVERLAY = Path("deploy/hostinger/docker-compose.development.b00106-consent.yml")
EXPECTED = {
 "CONSENT_WRITER": "ai_task_b00106_consent_writer_dev",
 "CONSENT_READER": "ai_task_b00106_consent_reader_dev",
}
FLAGS = ("B00106_OWNER_OTP_ISSUE_ENABLED",
         "B00106_OWNER_OTP_HTTP_BINDING_ENABLED",
         "B00106_CONFIRMED_CONSENT_STAGE_ENABLED")
PROJECT = "db.xssrfshdrtdfupgqwfdw.supabase.co"
def deny(reason):
    raise ValueError("B00106_DEV_CONSENT_"+reason)
def old_module():
    spec=importlib.util.spec_from_file_location("b00106_old_preflight", LEGACY)
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
def validate_activation(config, source_bytes, old=None):
    if old is None: old=old_module()
    app=config.get("services",{}).get("app",{})
    env=app.get("environment",{})
    if not isinstance(env,dict): deny("RESOLVED_ENV_REQUIRED")
    if any(env.get(k)!="true" for k in FLAGS):
        deny("EXPLICIT_THREE_GATES_REQUIRED")
    if env.get("AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED")!="false":
        deny("CLAIM_MUST_REMAIN_OFF")
    for k in (
        "AI_TASK_DEV_B00106_WORKER_EXECUTE",
        "AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED",
        "AI_TASK_DEV_B00106_POSTNATIVE_WORKER_EXECUTE",
        "AI_TASK_DEV_B00106_POSTNATIVE_ACK_HOST_EXECUTE",
        "AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED",
        "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_CAPTURE_ENABLED",
    ):
        if env.get(k,"false")!="false":
            deny("WORKER_ACK_DISPATCH_MUST_REMAIN_OFF")
    # Reuse the complete 27-field baseline policy; turn flags OFF in a
    # *disposable in-memory copy only*. Never modify deployment or disk env.
    safe=json.loads(json.dumps(config))
    se=safe["services"]["app"]["environment"]
    for k in FLAGS: se[k]="false"
    se["AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED"]="false"
    old.validate(safe,source_bytes)
    passwords=[]
    for role, expected in EXPECTED.items():
        prefix="B00106_"+role+"_DB_"
        if (env.get(prefix+"HOST")!=PROJECT or
            env.get(prefix+"PORT")!="5432" or
            env.get(prefix+"USER")!=expected or
            not isinstance(env.get(prefix+"PASSWORD"),str) or
            len(env[prefix+"PASSWORD"])<16):
            deny("SCOPED_CONSENT_ROLE_MISSING")
        passwords.append(env[prefix+"PASSWORD"])
    for role in ("ISSUER","RATE","APPROVAL_READER","APPROVAL_WRITER"):
        passwords.append(env["B00106_"+role+"_DB_PASSWORD"])
    if len(set(passwords))!=6:
        deny("SIX_DISTINCT_DB_ROLE_PASSWORDS")
    # Enforce ONLY the approved root read-only trust mounts inherited from
    # baseline; a new mount, or changing one to writable, is rejected above.
    if not isinstance(app.get("volumes"),list):
        deny("TRUSTED_MOUNTS_REQUIRED")
    return {"fields":len(old.REQUIRED),"consent_roles":2,
            "claim_off":True,"prod_off":True}
def validate_root():
    old=old_module()
    old.validate_host()
    for p in (SIGNER,):
        s=os.lstat(p)
        if (not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or s.st_gid!=0
            or stat.S_IMODE(s.st_mode)!=0o600 or s.st_nlink!=1):
            deny("ROOT_SIGNER_CUSTODY")
    raw=SIGNER.read_text().strip()
    if not re.fullmatch("[A-Za-z0-9_-]{43}",raw):
        deny("SIGNER_KEY_FORMAT")
    if len(base64.urlsafe_b64decode(raw+"="))!=32:
        deny("SIGNER_KEY_LENGTH")
    return raw
def main():
    try:
        if (os.geteuid()!=0 or
            os.environ.get("B00106_OWNER_CONSENT_ACTIVATION_ENABLED")!="true"):
            deny("EXPLICIT_ROOT_OPTIN_REQUIRED")
        if not OVERLAY.is_file():
            deny("REVIEWED_OVERRIDE_MISSING")
        signer=validate_root()
        config=json.load(sys.stdin)
        report=validate_activation(config,Path(
            "artifacts/api-server/src/lib/b00106-owner-otp-http-router.mjs").read_bytes())
        env=config["services"]["app"]["environment"]
        if env.get("B00106_REVIEW_SECRET_BASE64URL")!=signer:
            deny("SIGNER_OTP_VERIFIER_DIFFER")
        print("B00106_DEV_CONSENT_ACTIVATION_PREFLIGHT=PASS")
        print("B00106_REUSED_SCOPE="+str(report["fields"])+"_FIELDS_2_CONSENT_ROLES")
        print("B00106_CLAIM_WORKER_ACK_PROD=OFF")
        print("B00106_NO_SECRETS_PRINTED=TRUE")
    except Exception as e:
        print("B00106_DEV_CONSENT_ACTIVATION_PREFLIGHT=NO_GO")
        print("B00106_DENIAL_CLASS="+type(e).__name__)
        sys.exit(2)
if __name__=="__main__":main()
