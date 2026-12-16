#!/usr/bin/env bash
# Run only the isolated candidate image, never a Compose service or a host network.
set -euo pipefail
image=${1:?supply image ID}
sha=${2:?supply build SHA}
[[ $image =~ ^sha256:[a-f0-9]{64}$ && $sha =~ ^[a-f0-9]{40}$ ]] || exit 2
cid=""
cleanup() {
  if [[ -n "$cid" ]]; then docker rm -fv "$cid" >/dev/null; cid=""; fi
}
trap cleanup EXIT
for mode in off synthetic; do
  args=()
  if [[ $mode == synthetic ]]; then
    args+=(-e B00106_RECOVERY_PLAN_ENABLED=true
      -e SESSION_SECRET=local-synthetic-plan-only-no-live-identity-123456
      -e SUPABASE_ANON_KEY_DEV=disposable-placeholder
      -e SUPABASE_URL_DEV=https://xssrfshdrtdfupgqwfdw.supabase.co
      -e 'SUPABASE_DATABASE_URL_DEV=postgresql://fixture:fixture@db.xssrfshdrtdfupgqwfdw.supabase.co:5432/postgres?sslmode=verify-full')
  fi
  cid=$(docker run -d --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
    --pids-limit 96 --memory 512m --pull never -e NODE_ENV=development -e APP_ENV=development \
    -e B00106_PLAN_EXPECTED_SHA="$sha" -e PUBLIC_APP_BASE_URL=https://dev-ai-task.cstlogistic.co.id \
    -e DISABLE_BACKGROUND_SCHEDULERS=true -e AI_CORE_JOB_WA_ENABLED=false -e RUN_STARTUP_MIGRATIONS=false \
    -e GPT02_CORE_PREPARATION_ENABLED=false -e AI_TASK_DEV_B00106_WORKER_EXECUTE=false \
    -e AI_TASK_DEV_B00106_EXECUTE=false -e AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED=false \
    -e B00106_SUCCESSOR_COORDINATOR_ENABLED=false -e B00106_SUCCESSOR_RECEIVER_EXECUTE=false \
    -e AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED=false "${args[@]}" "$image")
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}} {{.HostConfig.ReadonlyRootfs}} {{len .Mounts}}' "$cid")" = "none true 0"
  test -z "$(docker port "$cid")"
  for i in $(seq 1 30); do
    test "$(docker inspect --format '{{.State.Running}}' "$cid")" = true || { echo "Startup failed ($mode)"; exit 1; }
    if docker exec "$cid" node -e 'fetch("http://127.0.0.1:8080/healthz").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then break; fi
    sleep 1
  done
  docker exec -i "$cid" node --input-type=module - "$mode" <<'NODE'
import { request } from "node:http";
import assert from "node:assert/strict";
const enabled=process.argv[2]==="synthetic";
const host="dev-ai-task.cstlogistic.co.id", api="/api/auth/gpt02/b00106-recovery-plan";
function check(path, status, method="GET", authority=host) {
  return new Promise((resolve,reject)=>{
    const req=request({hostname:"127.0.0.1",port:8080,path,method,headers:{Host:authority},
      signal:AbortSignal.timeout(5000)},res=>{
      if(res.statusCode!==status) return reject(Error(method+" "+path+" expected "+status+" got "+res.statusCode));
      let body="";res.setEncoding("utf8");res.on("data",chunk=>body+=chunk);res.on("end",()=>resolve(body));
    });
    req.on("error",reject);req.end();
  });
}
const health=JSON.parse(await check("/healthz",200));
assert.deepEqual(health,{service:"recovery-plan",enabled,decision:"HOLD"});
const page="/gpt02/b00106-owner-otp?action=recovery-plan";
const html=await check(page,enabled?200:404);
await check(page,404,"GET","wrong.invalid");
await check(api+"/status",enabled?401:404);
await check(api+"/approve",enabled?401:404,"POST");
await check(api+"/status?other=1",404);
for(const path of ["/api/bridge/execute","/api/bridge/ack","/api/auth/gpt02/b00106-owner-otp/issue",
  "/api/auth/gpt02/b00106-successor-otp/confirm","/api/auth/google","/api/ledger"])
  await check(path,404,"POST");
if(enabled){
  for(const p of ["/","/login"]) assert.equal(await check(p,200),html);
  const asset=html.match(/src="(\/b00106-plan-assets\/[\w.-]+\.js)"/)?.[1];
  assert.ok(asset);
  const bundle=await check(asset,200);
  assert.ok(bundle.includes("Setujui rencana pemulihan B001-06"));
  assert.ok(bundle.includes("/api/auth/gpt02/b00106-recovery-plan"));
  await check(asset+".map",404);
}
console.log("PLAN_ONLY_HTTP_OK",process.argv[2],"no dispatch, no login, no decision");
NODE
  if [[ $mode == synthetic ]]; then
    # Parse only. Model the workspace DB pool options without opening a socket.
    docker exec -i -w /app/artifacts/api-server "$cid" node - <<'NODE'
const {Client}=require("pg");
const assert=require("node:assert/strict");
const client=new Client({connectionString:process.env.SUPABASE_DATABASE_URL_DEV,ssl:{rejectUnauthorized:false}});
assert.ok(client.ssl && client.ssl.rejectUnauthorized!==false);
assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED,"0");
console.log("PLAN_ONLY_PG_VERIFY_FULL_OPTIONS_OK");
NODE
  fi
  cleanup
done
