"""Specific CST-DEV #534 NO_EFFECT disposition. No DB writes, dispatch, or retries.
Only on an exact separately reviewed forward merge, with the previous
activation already closed and all action switches OFF. Root operator only.
"""
import argparse
import datetime
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import stat
import subprocess
import sys

ID = "6e65c1b6-1881-4d1d-9804-ad9a188bfe0a"
OLD_RELEASE = "1bac7e7fdb5811ed89ba22dcec656196c675c862"
OLD_HEAD = "a53ef7bda8b704476b3a59c55292bd2558f16655"
OLD_JOURNAL = "1cc74ee9fbaeff8fb419bdbd143c86b39684b436e42f9f21cd52701322380565"
OLD_MANIFEST = "88c7a13ebbe52bfa0ba90bbd8268918d589d7d2996472296194913c0a8be8463"
OLD_CHECKPOINT = "2343061fdb8de2a4cdfc79dc999c5a5244e3d8e80d09805c4140ba6993b59888"
PLAN_HASH = "2f9fdfb1d43dcbf4cb5b2d22b730f98a65e0d66eb914cd5f6accc375922bd7b2"
INPUT_HASH = "1500faa0f944668062ad7e5f082dc162650f2d1468d1a11c637486c449f434c7"

def need(ok, label):
    if not ok:
        raise RuntimeError("B00106_REJECTED_INTENT_" + label)

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def validate_journal(raw):
    need(digest(raw) == OLD_JOURNAL, "JOURNAL_HASH")
    x = json.loads(raw)
    need(x == {"version":1,"planHash":PLAN_HASH,"steps":{"reserve":{
        "intent":True,"inputHash":INPUT_HASH,"requestedAt":"2026-12-22T07:01:09.820Z",
        "error":"B00106_SUCCESSOR_COORDINATOR_HTTP_409"}}}, "JOURNAL_SHAPE")
    return x

def validate_absence(cp, now):
    required = ("rootCustodyVerified","historicalExclusionVerified","reviewVerified",
                "independentDbAuthenticated","scopePolicyVerified","databaseFenceVerified",
                "replacementAbsenceVerified")
    need(cp.get("kind") == "B00106_REPLACEMENT_BLOCKED_RESERVATION_CHECKPOINT_V1"
         and cp.get("environment") == "CST-DEV" and cp.get("successorId") == ID
         and cp.get("candidateSha") == "48bc5c8ed817c1b44bf28226c0f99fedd574a093"
         and cp.get("manifestSha256") == "df435c3fa92a2f13de95da74722061c16c0b1dd5cbf0857a2643ea6f09ec979e"
         and all(cp.get(k) is True for k in required) and "reservation" not in cp
         and all(cp.get(k) is False for k in ("grantsClaim","grantsExecution","grantsAck")), "ABSENCE")
    at = datetime.datetime.fromisoformat(cp["dbObservedAt"].replace("Z","+00:00"))
    need(0 <= (now-at).total_seconds() <= 30, "CHECKPOINT_FRESHNESS")

def validate_closed(pr):
    need(pr.get("number") == 534 and pr.get("state") == "closed" and pr.get("merged") is False
         and pr.get("draft") is False and pr.get("head",{}).get("sha") == OLD_HEAD
         and pr.get("base",{}).get("ref") == "develop"
         and pr.get("base",{}).get("repo",{}).get("full_name") == "Travelintrips/AI-Task-Hub"
         and pr.get("head",{}).get("repo",{}).get("full_name") == "Travelintrips/AI-Task-Hub", "CONSENT_NOT_RETIRED")

def run(*args, inp=None, env=None, timeout=40):
    return subprocess.check_output(args,input=inp,env=env,stderr=subprocess.DEVNULL,timeout=timeout)

def app_node(code):
    return json.loads(run("docker","exec","-i","ai-task-development","node","--input-type=module","-",inp=code.encode()))

def sync_dir(path):
    fd=os.open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try: os.fsync(fd)
    finally: os.close(fd)

def write_exclusive(path, data):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"wb") as f:
        f.write(data);f.flush();os.fsync(f.fileno())
    sync_dir(path.parent)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--reviewed-merge",required=True)
    p.add_argument("--reviewed-head",required=True)
    p.add_argument("--reviewed-pr",type=int,required=True)
    p.add_argument("--archive-once",action="store_true",required=True)
    a=p.parse_args()
    need(os.geteuid()==0 and sys.platform=="linux","ROOT")
    need(Path.cwd().joinpath("scripts/dev/b00106-rejected-intent-disposition.py").resolve()==Path(__file__).resolve(),"CHECKOUT")
    spec=importlib.util.spec_from_file_location("planner","scripts/dev/hostinger-dev-compose.py")
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    need(m.SHA.fullmatch(a.reviewed_merge) and m.SHA.fullmatch(a.reviewed_head) and a.reviewed_pr>535
         and run("git","rev-parse","HEAD").decode().strip()==a.reviewed_merge
         and not run("git","status","--porcelain=v1","--untracked-files=no").strip(),"REVIEWED_SOURCE")
    m.verify_hold_review({"prNumber":a.reviewed_pr,"candidateSha":a.reviewed_head},a.reviewed_merge)
    prior=m.HOLD_ROOT/("release-"+OLD_RELEASE)
    for name,sha in [("release.json",OLD_MANIFEST),("post-reserve-409.json",OLD_CHECKPOINT)]:
        q=prior/name;m.protected_hold(q);need(digest(q.read_bytes())==sha,"OLD_EVIDENCE")
    # Exact effective local container, not caller-supplied QA proof.
    live,=m.docker("inspect","--type","container","ai-task-development")
    need(live["State"]["Running"] and live["State"]["Health"]["Status"]=="healthy","DEV_HEALTH")
    keys=sorted(set(m.HOLD_OFF)|set(m.JOB08_OFF)|{m.B00106_CLICK_FLAG,m.HOLD_MARKER,m.B00106_SOURCE_MERGE})
    code="const k="+json.dumps(keys)+";console.log(JSON.stringify(Object.fromEntries(k.map(x=>[x,process.env[x]??null]))))"
    before=json.loads(run("docker","exec",live["Id"],"node","-e",code))
    current=before[m.B00106_SOURCE_MERGE]
    need(m.SHA.fullmatch(current or "") and current!=OLD_RELEASE and current!=a.reviewed_merge
         and all(before[k]=="false" for k in set(m.HOLD_OFF)|set(m.JOB08_OFF)|{m.B00106_CLICK_FLAG})
         and before[m.HOLD_MARKER]=="true" and live["Config"]["Image"]=="ai-task-hub:dev-hold-"+current[:12],"DEV_NOT_OFF")
    m.check_core_off()
    authority=m.hold_authority(m.env(live["Config"]["Env"]))
    manifest,_,_,_=m.hold_manifest(current,authority)
    need(manifest["prNumber"]==535 and manifest["priorMergeSha"]==OLD_RELEASE
         and manifest["b00106DisableOnly"]["kind"]=="CST_DEV_B00106_DISABLE_ONLY_V2"
         and "b00106RefreshActivation" not in manifest,"DISABLE_ONLY")
    m.verify_hold_review(manifest,current)
    need(run("git","merge-base","--is-ancestor",current,a.reviewed_merge)==b"","FORWARD")
    # Authenticate closed status with the existing read-only App. No old
    # consent can be reused; no GitHub write occurs.
    clean={k:v for k,v in os.environ.items() if not k.startswith("B00106_GITHUB_APP_") and k!="CREDENTIALS_DIRECTORY"}
    clean.update(m.AUTH_ENV,APP_ENV="development",NODE_ENV="development",CREDENTIALS_DIRECTORY=m.AUTH_ROOT_DIR)
    js="""import {readB00106GithubAppReviewToken} from './artifacts/api-server/src/lib/b00106-github-app-review-auth.mjs';
const token=await readB00106GithubAppReviewToken();
if(!token)throw Error('APP_REQUIRED');const r=await fetch('https://api.github.com/repos/Travelintrips/AI-Task-Hub/pulls/534',{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(8000)});
if(!r.ok)throw Error('READ_DENIED');const j=await r.json();console.log(JSON.stringify(j));"""
    validate_closed(json.loads(run("node","--input-type=module","-e",js,env=clean)))
    # Scoped existing approval reader: direct TLS, exact login, readonly txn,
    # no writer or active OTP ports.
    reader="""import {connectB00106ApprovalReader} from './artifacts/api-server/src/lib/b00106-owner-approval-reader-tls-client.mjs';
const e=process.env; const c=await connectB00106ApprovalReader({settings:{host:e.B00106_APPROVAL_READER_DB_HOST,port:Number(e.B00106_APPROVAL_READER_DB_PORT),database:'postgres',user:e.B00106_APPROVAL_READER_DB_USER,password:e.B00106_APPROVAL_READER_DB_PASSWORD,caPem:e.B00106_DB_CA_PEM,tlsServerName:e.B00106_APPROVAL_READER_DB_HOST,caSha256:e.B00106_DB_CA_SHA256}});
try{await c.query('BEGIN READ ONLY');const q=await c.query("SELECT current_user AS actor,session_user AS login,coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls,(SELECT count(*)::int FROM ai_task_bridge.b00106_replacement_refresh_consumption) AS count");await c.query('ROLLBACK');console.log(JSON.stringify(q.rows[0]));}finally{await c.end()}"""
    evidence=app_node(reader)
    need(evidence=={"actor":"ai_task_b00106_owner_approval_reader_dev","login":"ai_task_b00106_owner_approval_reader_dev","tls":True,"count":0},"CONSUMPTION")
    root=m.ROOT/"coordinator"/ID
    need(root.resolve()==root and root.stat().st_uid==0 and stat.S_IMODE(root.stat().st_mode)==0o700,"CUSTODY")
    path=root/"state.json";archive=root/("retired-pr534-"+OLD_JOURNAL+".json");receipt=root/("disposition-pr534-"+OLD_JOURNAL+".json")
    lock=root/"coordinator.lock"
    fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
    try:
        stamp=m.protected(path);raw=path.read_bytes();validate_journal(raw);need(stamp==m.protected(path),"STATE_CHANGED")
        need(set(x.name for x in root.iterdir())=={"state.json","coordinator.lock"},"UNEXPECTED_JOURNAL_FILES")
        # Independent root observer, fresh immediately before the one-time disposition.
        cpraw=run("curl","-fsS","--max-time","30","--unix-socket","/run/cst-b00106-recovery/read.sock","http://localhost/v1/replacement-blocked-reservation")
        validate_absence(json.loads(cpraw),datetime.datetime.now(datetime.timezone.utc))
        nowlive,=m.docker("inspect","--type","container","ai-task-development")
        need(nowlive["Id"]==live["Id"] and nowlive["Image"]==live["Image"] and stamp==m.protected(path),"STATE_CHANGED")
        need(not os.path.lexists(archive) and not os.path.lexists(receipt),"ALREADY_DISPOSED")
        obj={"kind":"B00106_REJECTED_RESERVATION_NO_EFFECT_DISPOSITION_V1","oldConsentPr":534,"oldConsentHead":OLD_HEAD,
             "reviewedMerge":a.reviewed_merge,"reviewedHead":a.reviewed_head,"reviewedPr":a.reviewed_pr,
             "disabledRuntime":current,"journalSha256":OLD_JOURNAL,"checkpointSha256":digest(cpraw),
             "consumptionCount":0,"replacementAbsent":True,"checkpoint":json.loads(cpraw),"approvalReader":evidence,
             "grantsClaim":False,"grantsExecution":False,"grantsAck":False,
             "recordedAt":datetime.datetime.now(datetime.timezone.utc).isoformat()}
        # Preserve original bytes in a new immutable pathname, no deletion or rewrite.
        # A crash after writing the receipt fails closed on subsequent invocation.
        write_exclusive(receipt,(json.dumps(obj,sort_keys=True)+"\n").encode())
        os.rename(path,archive);os.chmod(archive,0o400);sync_dir(root)
        need(digest(archive.read_bytes())==OLD_JOURNAL and not path.exists(),"ARCHIVE_READBACK")
        print("REJECTED_JOURNAL_ARCHIVED_NO_EFFECT; NO_RESERVATION; NO_GRANTS")
    finally:
        original=os.fstat(fd);os.close(fd);s=lock.lstat()
        need(s.st_dev==original.st_dev and s.st_ino==original.st_ino,"LOCK_CHANGED")
        os.unlink(lock);sync_dir(root)

if __name__=="__main__":
    main()
