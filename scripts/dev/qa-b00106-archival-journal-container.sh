#!/usr/bin/env bash
# QA only. No database connection, credentials, new review window, or apply.
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
expected='sha256:4f7a27c1d57edfc45d14a2509c2920900f3b5619ed9c047fd96f75c8ae194910'
merge='769e9f685705f41cbda203d9ebb6300cd1000e12'
original='b00106-qa-original:4f7a27c1d57e'
derived='b00106-qa-journal:4f7a27c1d57e'
test "$(id -u)" = 0
test "$(hostname)" = srv1792369
test "$(docker inspect ai-task-development --format '{{.Image}}')" = "$expected"
test "$(docker exec ai-task-development cat /app/artifacts/api-server/dist/build-sha)" = "$merge"
test "$(docker exec ai-task-development stat -c '%a:%u' /app/artifacts/api-server/dist/build-sha)" = '444:0'
test -f /etc/machine-id
test -d /var/log/journal
test -d /run/log/journal
for tag in "$original" "$derived"; do
  if docker image inspect "$tag" >/dev/null 2>&1; then
    echo 'QA_TAG_ALREADY_EXISTS; stop for review' >&2
    exit 1
  fi
done
work=$(mktemp -d /run/b00106-journal-qa-XXXXXXXX)
trap 'rm -f "$work/Dockerfile"; rmdir "$work"' EXIT
docker tag "$expected" "$original"
cat > "$work/Dockerfile" <<'DOCKERFILE'
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends systemd git && rm -rf /var/lib/apt/lists/*
DOCKERFILE
docker build --pull=false --build-arg BASE_IMAGE="$original" -t "$derived" "$work"
python3 - "$expected" "$derived" <<'PY'
import json, subprocess, sys
def layers(name):
    return json.loads(subprocess.check_output(
        ['docker','image','inspect',name,'--format','{{json .RootFS.Layers}}']))
a,b=map(layers,sys.argv[1:])
if not a or len(b)<=len(a) or b[:len(a)]!=a:
    raise SystemExit('ORIGINAL_IMAGE_LAYERS_MISMATCH')
print('ORIGINAL_IMAGE_LAYERS=PASS')
PY
docker run --rm -i --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --user 0:0 \
  --mount type=bind,source=/etc/machine-id,target=/etc/machine-id,readonly \
  --mount type=bind,source=/var/log/journal,target=/var/log/journal,readonly \
  --mount type=bind,source=/run/log/journal,target=/run/log/journal,readonly \
  --entrypoint node "$derived" - <<'JS'
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const path='/app/artifacts/api-server/dist/build-sha';
const s=fs.lstatSync(path);
if (!s.isFile() || s.uid!==0 || (s.mode&0o222)!==0 ||
    fs.readFileSync(path,'utf8')!=='769e9f685705f41cbda203d9ebb6300cd1000e12\n')
  throw Error('ORIGINAL_BUILD_MISMATCH');
if (Object.keys(process.env).some(k=>/DATABASE_URL|SUPABASE_SERVICE_ROLE|BRIDGE_TOKEN|BRIDGE_ACK_TOKEN|APPROVAL_READER_DB_PASSWORD|CREDENTIALS_DIRECTORY/.test(k)))
  throw Error('UNEXPECTED_CREDENTIAL_ENV');
const unit='b00106-automated-review.service';
const cmd=['--boot','--no-pager','--quiet','--output=json',
  '--since=2026-12-17 10:10:00 UTC','--until=2026-12-17 10:31:00 UTC',
  '_SYSTEMD_UNIT='+unit,'_TRANSPORT=stdout','_UID=0'];
const raw=execFileSync('/usr/bin/journalctl',cmd,{encoding:'utf8',timeout:5000,
  maxBuffer:65536,stdio:['ignore','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C'}});
let matches=0;
for (const line of raw.trim().split('\n').filter(Boolean)) {
  const e=JSON.parse(line);
  if(e._SYSTEMD_UNIT!==unit || e._TRANSPORT!=='stdout'||e._UID!=='0') continue;
  if(!/^[a-f0-9]{32}$/.test(e._SYSTEMD_INVOCATION_ID||'') ||
     !/^\d{16}$/.test(e.__REALTIME_TIMESTAMP||'')) continue;
  let m;try{m=JSON.parse(e.MESSAGE)}catch{continue}
  if(m.kind==='CST_B00106_AUTOMATED_READ_ONLY_RESULT_V3' &&
     m.verification==='MATCH' && m.decision==='HOLD' &&
     m.environment==='CST-DEV' &&
     m.sourceCommit==='66683111136caf40320198fab2cca640a489f779' &&
     m.liveApplyAuthorized===false) matches++;
}
if(matches!==1) throw Error('HISTORICAL_MATCH_COUNT_'+matches);
console.log('ORIGINAL_BUILD=PASS');
console.log('HISTORICAL_JOURNAL_MATCH=PASS');
console.log('ISOLATED_JOURNAL_QA=PASS');
JS
# Derived image/tag is retained only for review; not a deployment.
