#!/usr/bin/env python3
"""DEV-only root-owned renewal flag admission; no secrets or database writes."""
import json
import os
import re
import stat
import sys
from pathlib import Path

ROOT = Path("/etc/ai-task/b00106-owner-otp")
OVERLAY = ROOT / "compose-review-renewal-dev.yml"
REVIEW = ROOT / "review.json"
EXPECTED = ('services:\n  app:\n    environment:\n'
            '      B00106_REVIEW_RENEWAL_ENABLED: "true"\n')
JOB = "978fd789-c82f-487a-8a6c-ba5039f0bf5c"
HOST = "db.xssrfshdrtdfupgqwfdw.supabase.co"
ROLES = {
    "APPROVAL_READER": "ai_task_b00106_owner_approval_reader_dev",
    "APPROVAL_WRITER": "ai_task_b00106_owner_approval_writer_dev",
}
EXECUTION_FLAGS = (
    "AI_TASK_DEV_B00106_WORKER_EXECUTE",
    "AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED",
    "AI_TASK_DEV_B00106_POSTNATIVE_WORKER_EXECUTE",
    "AI_TASK_DEV_B00106_POSTNATIVE_ACK_HOST_EXECUTE",
    "AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED",
    "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_CAPTURE_ENABLED",
)
def deny(s):
    raise ValueError(s)

def check_custody(stat_data, uid, gid, mode, is_dir):
    return (stat_data.st_uid == uid and stat_data.st_gid == gid
            and stat.S_IMODE(stat_data.st_mode) == mode
            and (is_dir or stat_data.st_nlink == 1)
            and (stat.S_ISDIR(stat_data.st_mode) if is_dir
                 else stat.S_ISREG(stat_data.st_mode)))

def validate_host():
    parent=Path("/etc/ai-task")
    if not check_custody(os.lstat(parent),0,0,0o750,True):
        deny("ROOT_PARENT_CUSTODY")
    if not check_custody(os.lstat(ROOT),0,1000,0o750,True):
        deny("ROOT_REVIEW_DIR_CUSTODY")
    if not check_custody(os.lstat(OVERLAY),0,0,0o600,False):
        deny("ROOT_OVERLAY_CUSTODY")
    if OVERLAY.read_text() != EXPECTED:
        deny("EXACT_RENEWAL_OVERRIDE_REQUIRED")
    if not check_custody(os.lstat(REVIEW),0,1000,0o640,False):
        deny("ROOT_HISTORICAL_REVIEW_CUSTODY")
    review=json.loads(REVIEW.read_text())
    if review.get("review",{}).get("scope") != "SOURCE_ONLY":
        deny("HISTORICAL_REVIEW_SCOPE_REQUIRED")
    return review.get("review",{}).get("sourceCommit")

def validate(config, root_review_source):
    if not isinstance(config,dict) or config.get("name")!="ai-task-development" or set(config.get("services",{}))!={"app"}:
        deny("ONLY_DEV_APP_SERVICE")
    app=config["services"]["app"]
    env=app.get("environment")
    if not isinstance(env,dict):
        deny("APP_ENV_REQUIRED")
    required={
        "NODE_ENV":"development","APP_ENV":"development",
        "B00106_OWNER_OTP_ISSUE_ENABLED":"true",
        "B00106_OWNER_OTP_HTTP_BINDING_ENABLED":"true",
        "B00106_CONFIRMED_CONSENT_STAGE_ENABLED":"true",
        "B00106_REVIEW_RENEWAL_ENABLED":"true",
        "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED":"false",
    }
    if any(env.get(k)!=v for k,v in required.items()):
        deny("DEV_RENEWAL_FLAGS_REQUIRED")
    if any(env.get(k,"false")!="false" for k in EXECUTION_FLAGS):
        deny("WORKER_ACK_MUST_REMAIN_OFF")
    sha=env.get("B00106_REVIEW_SOURCE_SHA256")
    if not isinstance(sha,str) or not re.fullmatch("[0-9a-f]{64}",sha):
        deny("PINNED_SOURCE_DIGEST_REQUIRED")
    if sha!=root_review_source:
        deny("HISTORICAL_REVIEW_SOURCE_PIN_MISMATCH")
    for suffix,role in ROLES.items():
        prefix="B00106_"+suffix+"_DB_"
        if (env.get(prefix+"HOST")!=HOST or env.get(prefix+"PORT")!="5432"
            or env.get(prefix+"USER")!=role
            or not isinstance(env.get(prefix+"PASSWORD"),str)
            or len(env[prefix+"PASSWORD"])<16):
            deny("EXISTING_SCOPED_READER_WRITER_REQUIRED")
    if env["B00106_APPROVAL_READER_DB_PASSWORD"]==env["B00106_APPROVAL_WRITER_DB_PASSWORD"]:
        deny("ROLE_PASSWORD_REUSE")
    mounts=app.get("volumes",[])
    if not isinstance(mounts,list):
        deny("ROOT_MOUNT_REQUIRED")
    original=[v for v in mounts if isinstance(v,dict)
              and v.get("target")==str(ROOT)]
    if len(original)!=1 or original[0].get("source")!=str(ROOT) or original[0].get("read_only") is not True:
        deny("ROOT_REVIEW_MOUNT_READONLY_REQUIRED")
    if any(not isinstance(v,dict) or v.get("read_only") is not True for v in mounts):
        deny("NO_WRITABLE_MOUNTS_AT_RENEWAL_GATE")
    return {"ready":True,"grantsOwnerConsent":False,"grantsWorker":False}

def main():
    try:
        root_source=validate_host()
        report=validate(json.load(sys.stdin),root_source)
        if report["ready"] is not True or report["grantsWorker"] is not False:
            deny("DENY_EXECUTION")
        print("B00106_DEV_RENEWAL_ACTIVATION_PREFLIGHT=PASS")
        print("B00106_OWNER_OTP_WORKER_ACK_PROD=NO_GO")
        print("SECRETS_NOT_PRINTED=TRUE")
        return 0
    except Exception:
        print("B00106_DEV_RENEWAL_ACTIVATION_PREFLIGHT=NO_GO")
        return 2

if __name__=="__main__":
    sys.exit(main())
