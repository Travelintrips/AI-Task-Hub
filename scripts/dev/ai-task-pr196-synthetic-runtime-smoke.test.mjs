import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { googleOauthFragmentIsClearedBeforeExchange } from "./ai-task-dev-cutover-config-gate.mjs";

// This executes the actual built API and Vite bundle with deliberately fake
// credentials and an unreachable synthetic DB. Never connect to CST-DEV/PROD.
const appRoot = resolve(import.meta.dirname, "../..");
const entrypoint = resolve(appRoot, "artifacts/api-server/dist/index.mjs");

async function allocateLoopbackPort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const port = address.port;
  await new Promise((resolveClose) => server.close(resolveClose));
  return port;
}

test("PR196 built DEV API + Google login bundle run safely without live services", { timeout: 35000 }, async () => {
  const port = await allocateLoopbackPort();
  const origin = "http://127.0.0.1:" + port;
  const env = {
    PATH: process.env.PATH || "/usr/bin:/bin",
    HOME: process.env.HOME || "/tmp",
    NODE_ENV: "development",
    APP_ENV: "development",
    PORT: String(port),
    HOST: "127.0.0.1",
    SESSION_SECRET: "synthetic-test-only-pr196-never-used-for-real-sessions-20261115",
    // Exercise the DEV-only email-login policy without actually routing to the real site.
    PUBLIC_APP_BASE_URL: "https://dev-ai-task.cstlogistic.co.id",
    DEV_PASSWORDLESS_LOGIN: "true",
    CORS_ALLOWED_ORIGINS: origin,
    SUPABASE_DATABASE_URL_DEV: "postgresql://fake:fake@127.0.0.1:65432/smoke",
    DB_SSL: "false",
    DB_CONNECTION_TIMEOUT_MS: "500",
    SUPABASE_URL_DEV: "https://synthetic.invalid",
    AI_CORE_JOB_WA_ENABLED: "false",
    AI_TASK_DEV_SOURCE_RECONCILE_ENABLED: "false",
    AI_TASK_BRIDGE_TOKEN: "synthetic-bridge-test-pr196-not-real-20261115",
    AI_TASK_BRIDGE_ACK_TOKEN: "synthetic-ack-test-pr196-not-real-20261115",
    GPT02_CORE_PREPARATION_ENABLED: "false",
    DISABLE_BACKGROUND_SCHEDULERS: "true",
    DISABLE_STORAGE_BUCKET_AUTO_CREATE: "true",
    VPS_STORAGE_INVENTORY_READONLY_ENABLED: "false",
    RUN_STARTUP_MIGRATIONS: "false",
    LOG_LEVEL: "error",
  };
  assert.equal(env.AI_CORE_JOB_WA_ENABLED, "false");
  assert.equal(env.DISABLE_BACKGROUND_SCHEDULERS, "true");
  assert.equal(env.RUN_STARTUP_MIGRATIONS, "false");
  assert.equal(env.SUPABASE_URL_DEV, "https://synthetic.invalid");
  const child = spawn(process.execPath, ["--enable-source-maps", entrypoint], {
    cwd: appRoot, env, stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let spawnError = null;
  child.on("error", error => { spawnError = error; });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", chunk => { output = (output + chunk.toString()).slice(-12000); });
  }
  try {
    let health = null;
    for (let i = 0; i < 60; i++) {
      if (spawnError || child.exitCode !== null || child.signalCode !== null) {
        throw new Error("Synthetic API failed to start: " + String(spawnError || output));
      }
      try {
        const response = await fetch(origin + "/api/healthz", {
          signal: AbortSignal.timeout(750),
        });
        if (response.ok) { health = response; break; }
      } catch { /* retry only the loopback endpoint */ }
      await delay(250);
    }
    assert.ok(health, "Synthetic API health failed: " + output);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, "ok");

    for (const emailLoginBody of [
      { email: "nonexistent-readonly-fixture@example.invalid" },
      { email: "nonexistent-readonly-fixture@example.invalid", password: "fixture-not-real" },
    ]) {
      const loginReply = await fetch(origin + "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(emailLoginBody),
        redirect: "manual",
        signal: AbortSignal.timeout(3000),
      });
      assert.equal(loginReply.status, 403, "DEV email login must fail before any DB request or JWT minting");
      const body = await loginReply.json();
      assert.equal(body.error, "Verified Google login required on DEV");
      assert.equal("token" in body, false, "No JWT may be issued");
    }
    const googleStart = await fetch(origin + "/api/auth/google/start", {
      redirect: "manual", signal: AbortSignal.timeout(3000),
    });
    assert.equal(googleStart.status, 302, "Existing Google OAuth remains available");
    const loginRedirect = new URL(googleStart.headers.get("location"));
    assert.equal(loginRedirect.hostname, "synthetic.invalid", "Never contact real OAuth during test");
    assert.equal(loginRedirect.searchParams.get("provider"), "google");

    for (const endpoint of ["/api/system/onboarding-status", "/api/system/whatsapp-health",
      "/api/ai-tasks/194/execution?observeOnly=1&companyId=default"]) {
      const response = await fetch(origin + endpoint, {
        signal: AbortSignal.timeout(3000),
      });
      assert.equal(response.status, 401, endpoint + " must require authentication");
    }

    // Recovery aliases must require the ordinary producer credential and remain
    // closed when the single-command pin/project interlock is not provisioned.
    const auditCommand = "11111111-1111-4111-8111-111111111111";
    const auditJob = "22222222-2222-4222-8222-222222222222";
    const ext = "bridge-command:" + auditCommand;
    for (const [endpoint, body] of [
      ["/api/bridge/dev-passive-recovery/jobs", { source: "AI_CORE", externalId: ext, idempotencyKey: ext, title: "AI Core bridge command 11111111" }],
      ["/api/bridge/dev-passive-recovery/jobs/" + auditJob + "/source-event", { eventId: "ai-core:" + ext + ":COMPLETED:terminal", status: "COMPLETED" }],
      ["/api/bridge/dev-passive-sync/jobs", { source: "AI_CORE", externalId: ext, idempotencyKey: ext, title: "AI Core bridge command 11111111" }],
      ["/api/bridge/dev-passive-sync/jobs/" + auditJob + "/source-event", { eventId: "ai-core:" + ext + ":COMPLETED:terminal", status: "COMPLETED" }],
    ]) {
      for (const [token, expected] of [[undefined,401],[env.AI_TASK_BRIDGE_ACK_TOKEN,401],[env.AI_TASK_BRIDGE_TOKEN,403]]) {
        const res = await fetch(origin + endpoint, { method: "POST", headers: {
          "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}),
        }, body: JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(3000) });
        assert.equal(res.status, expected, endpoint + " must fail closed before DB access");
      }
    }

    const page = await fetch(origin + "/", { signal: AbortSignal.timeout(3000) });
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /<!doctype html/i, "Vite UI must be served from the built artifact");
    const scriptPath = html.match(/<script[^>]+src=["']([^"']+\.js(?:\?[^"']*)?)["']/i)?.[1];
    assert.ok(scriptPath, "Built login JS asset missing");
    const jsResponse = await fetch(new URL(scriptPath, origin), {
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(jsResponse.status, 200);
    const js = await jsResponse.text();
    assert.equal(
      googleOauthFragmentIsClearedBeforeExchange(js),
      true,
      "Google OAuth fragment must be cleared before awaiting exchange",
    );
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await Promise.race([once(child, "exit").catch(() => {}), delay(2000)]);
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
});


// JOB-04: exercise the exact new observation handler with in-memory query
// fixtures only. No DB, browser, provider, dispatch or existing job replay.
async function job04ObserverHarness({ task = true, execution = true, verified = true, fail = false, env = {}, hostname = "dev-ai-task.cstlogistic.co.id" } = {}) {
  const { readFileSync } = await import("node:fs");
  const { stripTypeScriptTypes } = await import("node:module");
  const { runInNewContext } = await import("node:vm");
  const source = readFileSync(new URL("../../artifacts/api-server/src/routes/executions.ts", import.meta.url), "utf8");
  const start = source.indexOf('router.get("/ai-tasks/:id/execution", requireAuth');
  const end = source.indexOf("// DEV-only Human review handoff", start);
  assert.ok(start >= 0 && end > start);
  const raw = source.slice(start, end);
  const taskRow = { taskId: 194, companyId: "default", taskNumber: "SYNTH-194", status: "new_inquiry", assignedToId: 7 };
  const executionRow = { id: "exec-194", taskId: 194, companyId: "default", externalId: "ai-task:default:194",
    commandId: "cmd-194", correlationId: "corr-194", status: "waiting_for_session", progress: 5,
    finalAckVerified: false, metadata: { conversationId: "MUST_NOT_LEAK" }, instruction: "MUST_NOT_LEAK" };
  const eventRows = [{ signatureVerified: true, payload: { token: "MUST_NOT_LEAK" } }];
  const schema = (table, columns) => Object.fromEntries(columns.map(c => [c, table + "." + c]));
  const aiTasksTable = schema("task", ["id", "companyId", "taskNumber", "status", "assignedToId"]);
  const aiExecutionJobsTable = schema("execution", ["id", "taskId", "companyId", "source", "createdAt"]);
  const aiExecutionEventsTable = schema("event", ["id", "executionId", "taskId", "companyId", "createdAt"]);
  const queries = [], scheduled = [];
  const db = { select(projection) { return { from(table) {
    const name = table === aiTasksTable ? "task" : table === aiExecutionJobsTable ? "execution" : "event";
    let where, order;
    return { where(v) { where = v; return this; }, orderBy(...args) { order = args; return this; },
      async limit(limit) { queries.push({ name, where, order, limit, projection }); if (fail) throw Error("fixture DB unavailable");
        return name === "task" ? (task ? [taskRow] : []) : name === "execution" ? (execution ? [executionRow] : []) : eventRows; } };
  } }; } };
  let handler;
  const requireAuth = () => {};
  const router = { get(path, auth, fn) { assert.equal(path, "/ai-tasks/:id/execution"); assert.equal(auth, requireAuth); handler = fn; } };
  const context = { router, requireAuth, db, aiTasksTable, aiExecutionJobsTable, aiExecutionEventsTable,
    process: { env: { NODE_ENV: "development", APP_ENV: "development", ...env } },
    eq: (a,b)=>[a,b], and: (...v)=>v, desc: v=>["desc",v],
    verifiedContinuation: rows=>verified && rows.length ? { jobId:"job-194", checkpointId:"CP-194", stepId:"B", sopVersion:"1.1.0", secret:"MUST_NOT_LEAK" } : null,
    getCompanyId: req=>req.user.companyId, TERMINAL_EXECUTION_STATUSES: new Set(["completed","failed","blocked","cancelled"]),
    scheduleChatGptDispatchRetry: id=>scheduled.push(["retry",id]), scheduleExecutionTracking: id=>scheduled.push(["tracking",id]),
    aiCoreBridgeConfigured: ()=>true, logger: { error(){} } };
  runInNewContext(stripTypeScriptTypes(raw), context);
  const invoke = async ({query={observeOnly:"1",companyId:"default"}, params={id:"194"},user={role:"staff",companyId:"default"},host=hostname}={}) => {
    const res = { code:200, headers:{}, body:null, setHeader(k,v){this.headers[k]=v;return this;}, status(x){this.code=x;return this;},
      sendStatus(x){this.code=x;return this;}, json(x){this.body=JSON.parse(JSON.stringify(x));return this;} };
    await handler({query,params,user,hostname:host},res);
    return res;
  };
  return { invoke, queries, scheduled };
}
test("JOB04 observation: exact Task ID and tenant, verified checkpoint, no session dependency or scheduler", async () => {
  const h=await job04ObserverHarness();
  const a=await h.invoke(), b=await h.invoke({query:{observeOnly:"1",companyId:"default",conversationId:"different-session"}});
  assert.equal(a.code,200); assert.equal(a.headers["Cache-Control"],"no-store"); assert.deepEqual(a.body,b.body);
  assert.equal(a.body.task.taskId,194); assert.equal(a.body.execution.commandId,"cmd-194");
  assert.equal(a.body.checkpoint.checkpointId,"CP-194");
  for (const k of ["authorizationGranted","dispatchPermitted","resumeAuthorized","leaseGranted","recoveredResultLedgerIncluded"]) assert.equal(a.body[k],false);
  assert.doesNotMatch(JSON.stringify(a.body),/MUST_NOT_LEAK|conversationId|token|instruction/);
  assert.deepEqual(h.scheduled,[]);
  const q=JSON.parse(JSON.stringify(h.queries.slice(0,3)));
  assert.deepEqual(q[0].where,[["task.id",194],["task.companyId","default"]]);
  assert.deepEqual(q[1].where,[["execution.taskId",194],["execution.companyId","default"],["execution.source","AI_TASK"]]);
  assert.deepEqual(q[2].where,[["event.executionId","exec-194"],["event.taskId",194],["event.companyId","default"]]);
  assert.equal(q[2].limit,100);
});
test("JOB04 observation: task without execution remains a durable task, no fabricated completion or dispatch",async()=>{
  const h=await job04ObserverHarness({execution:false});
  const r=await h.invoke();
  assert.equal(r.code,200);assert.equal(r.body.task.status,"new_inquiry");assert.equal(r.body.execution,null);assert.equal(r.body.checkpoint,null);
  assert.equal(r.body.verifiedCheckpointPresent,false);assert.equal(h.queries.length,2);assert.equal(h.scheduled.length,0);
});
test("JOB04 observation: fail closed before DB for invalid mode, tenant, role, host, environment and authentication",async()=>{
  const cases=[
    [{},{query:{observeOnly:"2",companyId:"default"}},400],
    [{},{query:{observeOnly:["1"],companyId:"default"}},400],
    [{},{query:{observeOnly:"1"}},400],
    [{},{query:{observeOnly:"1",companyId:["default"]}},400],
    [{},{params:{id:"0"}},400],
    [{},{params:{id:"9007199254740992"}},400],
    [{},{user:null},401],
    [{},{user:{role:"staff",companyId:"other"}},403],
    [{},{user:{role:"customer",companyId:"default"}},403],
    [{},{host:"ai-task.cstlogistic.co.id"},404],
    [{env:{NODE_ENV:"production"}},{},404],
    [{env:{APP_ENV:"production"}},{},404],
    [{env:{APP_ENV:"staging"}},{},404],
  ];
  for(const [cfg,req,code] of cases){const h=await job04ObserverHarness(cfg);const r=await h.invoke(req);assert.equal(r.code,code,JSON.stringify([cfg,req]));assert.equal(h.queries.length,0);assert.equal(h.scheduled.length,0);}
});
test("JOB04 observation: nonexistent task / unverified checkpoint / DB failure with no retries",async()=>{
  const missing=await job04ObserverHarness({task:false});assert.equal((await missing.invoke()).code,404);assert.equal(missing.queries.length,1);
  const unverified=await job04ObserverHarness({verified:false});const r=await unverified.invoke();assert.equal(r.body.checkpoint,null);assert.equal(r.body.verifiedCheckpointPresent,false);
  const failed=await job04ObserverHarness({fail:true});assert.equal((await failed.invoke()).code,503);
  for(const h of [missing,unverified,failed])assert.equal(h.scheduled.length,0);
});
test("JOB04 observation: legacy GET without observeOnly still keeps existing tracking behavior",async()=>{
  const h=await job04ObserverHarness();const r=await h.invoke({query:{}});
  assert.equal(r.code,200);assert.equal(r.body.execution.id,"exec-194");assert.deepEqual(h.scheduled,[["tracking","exec-194"]]);
});
