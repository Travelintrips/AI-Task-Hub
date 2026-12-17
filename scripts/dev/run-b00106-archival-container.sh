#!/usr/bin/env bash
# CST-DEV only. Does not create Owner decisions, review windows or renew access.
set -euo pipefail
trap 'echo "ARCHIVAL_CONTAINER_FAILED line=$LINENO" >&2' ERR
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
test "$(id -u)" = 0
test "$(hostname)" = srv1792369
test "$#" = 1
mode=$1
case "$mode" in prepare|archival-preflight|archival-apply) ;; *) exit 2;; esac
original='sha256:4f7a27c1d57edfc45d14a2509c2920900f3b5619ed9c047fd96f75c8ae194910'
image='sha256:0215f93be3a767e6834806bb04fb55bddede959fde7862a7b9ef4a86cd971e9e'
stage=/opt/ai-task/review-tools/b00106-464/stage
source=$stage/source
root=/etc/ai-task/b00106-successor-activation
ca=/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt
test "$(docker inspect ai-task-development --format '{{.Image}}')" = "$original"
test "$(docker image inspect b00106-qa-journal:4f7a27c1d57e --format '{{.Id}}')" = "$image"
# Temporary network-disabled holder prevents ordinary unused-image pruning.
test "$(docker inspect b00106-archival-image-hold --format '{{.State.Running}}')" = true
test "$(docker inspect b00106-archival-image-hold --format '{{.Image}}')" = "$image"
test "$(docker inspect b00106-archival-image-hold --format '{{.HostConfig.NetworkMode}}')" = none
test "$(docker exec ai-task-development cat /app/artifacts/api-server/dist/build-sha)" = 769e9f685705f41cbda203d9ebb6300cd1000e12
test -s "$root/archival-reconciliation/source-manifest.json"
test "$(systemctl show b00106-automated-review.path -p ActiveState --value)" = inactive
test -d "$stage/node_modules/pg"
test -f "$ca"
python3 - "$original" "$image" <<'PY'
import json,subprocess,sys
def layers(name):
    return json.loads(subprocess.check_output(['docker','image','inspect',name,'--format','{{json .RootFS.Layers}}']))
a,b=map(layers,sys.argv[1:])
if not a or len(b)<=len(a) or b[:len(a)]!=a: raise SystemExit('IMAGE_LAYER_MISMATCH')
PY
network=none
extra=()
if [ "$mode" != prepare ]; then
  # Only a named transient systemd unit with its existing encrypted observer
  # credential may run the actual reviewed entrypoint. No raw DSN file.
  cred=/run/credentials/b00106-archival-admin-once.service
  test "${CREDENTIALS_DIRECTORY:-}" = "$cred"
  test -s "$cred/ai-task-b00106-observer-dev-dsn"
  test -s "$root/archival-reconciliation/approval.json"
  test -s "$root/automated-review/window.json"
  network=host
  extra=(--mount "type=bind,source=$cred,target=$cred,readonly")
fi
# Explicit allowlist: no production DSN, service-role key, OTP-reader password,
# Docker socket, app environment dump, command-line secret, or persistent env.
# Pipe directly between local processes, never display or save its contents.
docker exec ai-task-development node -e '
const keys=[
 "NODE_ENV","APP_ENV","PUBLIC_APP_BASE_URL",
 "AI_TASK_BRIDGE_TOKEN","AI_TASK_BRIDGE_ACK_TOKEN",
 "AI_TASK_DEV_B00106_ENABLED","AI_TASK_DEV_B00106_PROJECT_REF","AI_TASK_DEV_B00106_RELEASE_ID",
 "AI_TASK_DEV_B00106_SOURCE_COMMIT","AI_TASK_DEV_B00106_OPENAI_MODEL","AI_TASK_DEV_B00106_NODE_BIN",
 "B00106_SUCCESSOR_RELEASE_ENABLED","B00106_SUCCESSOR_RUNTIME_ENABLED","B00106_SUCCESSOR_OTP_HTTP_ENABLED",
 "B00106_SUCCESSOR_LIFECYCLE_ENABLED","B00106_SUCCESSOR_REVIEW_PR","B00106_SUCCESSOR_REVIEW_HEAD",
 "B00106_SUCCESSOR_REVIEW_MERGE","B00106_RECOVERY_OTP_HTTP_ENABLED","AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED",
 "AI_TASK_DEV_B00106_POSTNATIVE_ENABLED","AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED","AI_TASK_DEV_B00106_RETRY1_ENABLED",
 "B00106_OWNER_IDENTITY_OTP_ENABLED","B00106_REVIEW_RENEWAL_ENABLED","AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED",
 "AI_TASK_DEV_B00106_WORKER_EXECUTE","AI_TASK_DEV_B00106_EXECUTE","B00106_SUCCESSOR_COORDINATOR_ENABLED",
 "B00106_SUCCESSOR_RECEIVER_EXECUTE"
];
if(process.argv[1]==="archival-apply") keys.push("SUPABASE_DATABASE_URL_DEV","B00106_DB_CA_PEM");
const out=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
process.stdout.write(JSON.stringify(out));
' "$mode" |
docker run --rm -i --network "$network" --read-only --cap-drop ALL \
  --security-opt no-new-privileges --user 0:0 \
  --mount "type=bind,source=$stage,target=$stage,readonly" \
  --mount "type=bind,source=$root,target=$root,readonly" \
  --mount "type=bind,source=$ca,target=$ca,readonly" \
  --mount type=bind,source=/etc/machine-id,target=/etc/machine-id,readonly \
  --mount type=bind,source=/var/log/journal,target=/var/log/journal,readonly \
  --mount type=bind,source=/run/log/journal,target=/run/log/journal,readonly \
  "${extra[@]}" --entrypoint node "$image" -e '
const fs=require("node:fs");
const {spawnSync}=require("node:child_process");
const mode=process.argv[1],src=process.argv[2];
try {
 const e=JSON.parse(fs.readFileSync(0,"utf8"));
 if(!e||typeof e!=="object"||Array.isArray(e)||Object.values(e).some(v=>typeof v!=="string"))
   throw Error("ENV_INPUT");
 const env={...e,PATH:"/usr/local/bin:/usr/bin:/bin",HOME:"/nonexistent",
   B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED:"true",B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:"true",
   B00106_ARCHIVAL_ADMIN_ENABLED:"true",B00106_ARCHIVAL_ADMIN_APPLY_ENABLED:mode==="archival-apply"?"true":"false",
   B00106_ARCHIVAL_AUTOMATIC_EVIDENCE_ENABLED:mode==="prepare"?"false":"true"};
 if(mode!=="prepare")env.CREDENTIALS_DIRECTORY="/run/credentials/b00106-archival-admin-once.service";
 const preflight=`
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {isB00106SuccessorLifecycleEnabled,successorReviewSettings} from "./artifacts/api-server/src/lib/b00106-successor-runtime-gate.mjs";
import {requireArchivalAdminGates} from "./scripts/dev/b00106-archival-admin-authority.mjs";
import {loadSuccessorRootPlan,readSuccessorRootProtectedFile} from "./scripts/dev/b00106-successor-host-checkpoint.mjs";
import {b006Admission,canonicalJson,evidenceHash} from "./artifacts/api-server/src/lib/b00106-openai-solution.mjs";
import {verifyExpiredInitialReviewedSource} from "./scripts/dev/b00106-expired-initial-reviewed-source.mjs";
try {
 requireArchivalAdminGates(process.env);
 if(!isB00106SuccessorLifecycleEnabled())throw Error("RUNTIME_GATE");
 const p=await loadSuccessorRootPlan(),r=successorReviewSettings();
 if(canonicalJson(b006Admission(process.env))!==canonicalJson(p.config)||
   p.candidateSha!==r.candidateSha||p.mergeSha!==r.expectedMergeSha||r.prNumber!==438)
   throw Error("PLAN_CONFIG");
 const manifestBytes=await readSuccessorRootProtectedFile("/etc/ai-task/b00106-successor-activation/archival-reconciliation/source-manifest.json",8192);
 const manifest=JSON.parse(manifestBytes);
 if(canonicalJson(manifest)+String.fromCharCode(10)!==manifestBytes.toString("utf8"))throw Error("MANIFEST_CANONICAL");
 const q=await verifyExpiredInitialReviewedSource({sourceManifest:manifest,
  approval:{reviewHead:manifest.reviewHead,reviewMerge:manifest.reviewMerge,sourceManifestSha256:evidenceHash(manifest)},
  sourceRoot:process.cwd()});
 createRequire(process.cwd()+"/artifacts/api-server/package.json")("pg");
 console.log("REVIEWED_FILES="+q.filesVerified);
 console.log("SOURCE_MANIFEST_SHA256="+evidenceHash(manifest));
 console.log("ARCHIVAL_CONTAINER_PREPARE=PASS");
} catch(e){console.error(/^[A-Z0-9_]+$/.test(e?.message||"")?e.message:"PREPARE_FAILED");process.exitCode=1}
`;
 const args=mode==="prepare"?["--input-type=module","-e",preflight]:["scripts/dev/b00106-expired-initial-reconcile.mjs",mode];
 const child=spawnSync(process.execPath,args,{cwd:src,env,stdio:["ignore","inherit","inherit"]});
 if(child.error||child.signal||child.status!==0)process.exitCode=1;
} catch(e){console.error("ARCHIVAL_CONTAINER_INPUT_FAILED");process.exitCode=1}
' "$mode" "$source"
# Never retry an uncertain apply. Independently observe the database state.
