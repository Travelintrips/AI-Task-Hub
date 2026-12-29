import { test } from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {checkPlanService, planDestination} from "../../artifacts/api-server/src/lib/recovery-plan-service-policy.ts";

const host="dev-ai-task.cstlogistic.co.id", api="/api/auth/gpt02/b00106-recovery-plan";
const sha="1".repeat(40), build=sha+"\n";
const env={
  APP_ENV:"development", NODE_ENV:"development", PUBLIC_APP_BASE_URL:"https://"+host,
  DISABLE_BACKGROUND_SCHEDULERS:"true", B00106_PLAN_EXPECTED_SHA:sha,
  AI_TASK_DEV_B00106_WORKER_EXECUTE:"false", AI_TASK_DEV_B00106_EXECUTE:"false",
  AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:"false", B00106_SUCCESSOR_COORDINATOR_ENABLED:"false",
  B00106_SUCCESSOR_RECEIVER_EXECUTE:"false", AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:"false",
  RUN_STARTUP_MIGRATIONS:"false", GPT02_CORE_PREPARATION_ENABLED:"false", AI_CORE_JOB_WA_ENABLED:"false",
};
const on={...env,B00106_RECOVERY_PLAN_ENABLED:"true"};

test("start OFF and require the DEV build and every explicit stop flag",()=>{
  assert.equal(checkPlanService(env,build),false);
  assert.equal(checkPlanService({...env,B00106_RECOVERY_PLAN_ENABLED:"false"},build),false);
  assert.equal(checkPlanService(on,build),true);
  for(const k of Object.keys(env)){
    const missing={...on};delete missing[k];
    assert.throws(()=>checkPlanService(missing,build),undefined,k);
    assert.throws(()=>checkPlanService({...on,[k]:on[k]==="false"?"true":"other"},build),undefined,k);
  }
  for(const b of [sha,"",build+"\n","2".repeat(40)+"\n"])
    assert.throws(()=>checkPlanService(on,b));
  assert.throws(()=>checkPlanService({...on,B00106_RECOVERY_PLAN_ENABLED:"1"},build));
});

test("no operational environment, service role, OTP, messaging or production settings",()=>{
  for(const k of ["NODE_TLS_REJECT_UNAUTHORIZED","AI_TASK_BRIDGE_TOKEN","AI_TASK_BRIDGE_ACK_TOKEN","SUPABASE_SERVICE_ROLE_KEY_DEV",
    "OPENAI_API_KEY","SMTP_HOST","FONNTE_TOKEN","SUPABASE_DATABASE_URL","SUPABASE_URL",
    "B00106_SUCCESSOR_RUNTIME_ENABLED","B00106_OWNER_IDENTITY_OTP_ENABLED",
    "B00106_ARCHIVAL_ADMIN_APPLY_ENABLED","B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED",
    "ISSUE1947_PHASE0_PRECONSENT_ENABLED","ISSUE1968_PANEL_HOLD_ENABLED"]){
    assert.throws(()=>checkPlanService({...on,[k]:"true"},build),undefined,k);
  }
});

test("only two exact authenticated API destinations on DEV",()=>{
  assert.equal(planDestination("GET",api+"/status",host),"api");
  assert.equal(planDestination("POST",api+"/approve",host+":443"),"api");
  for(const [method,path] of [["POST",api+"/status"],["GET",api+"/approve"],
    ["HEAD",api+"/status"],["GET",api+"/status?x=1"],["POST",api+"/approve/"],
    ["POST","/api/auth/google"],["GET","/api/auth/me"],["GET","/api/auth/google/start"],
    ["POST","/api/auth/gpt02/b00106-owner-otp/issue"],["POST","/api/bridge/execute"],
    ["POST","/api/bridge/ack"],["GET","/api/ledger"],["GET","/api/healthz"]])
    assert.equal(planDestination(method,path,host),null,path);
  for(const other of [undefined, "localhost", "ai-task.cstlogistic.co.id",host+".invalid"])
    assert.equal(planDestination("GET",api+"/status",other),null);
});

test("canonical Google landing, explicit plan and dedicated hashed assets only",()=>{
  for(const p of ["/","/login","/login?error=denied","/gpt02/b00106-owner-otp?action=recovery-plan"])
    assert.equal(planDestination("GET",p,host),"page");
  assert.equal(planDestination("GET","/b00106-plan-assets/index-v1.js",host),"asset");
  for(const path of ["/assets/index.js","/b00106-plan-assets/main.js.map","/b00106-plan-assets/../index.js",
    "/gpt02/b00106-owner-otp","/gpt02/b00106-owner-otp?action=successor",
    "/gpt02/b00106-owner-otp?action=recovery-plan&action=successor"])
    assert.equal(planDestination("GET",path,host),null);
});

test("dedicated Router, session guard and existing Owner proof remain mandatory",()=>{
  const src=p=>readFileSync(new URL("../../artifacts/api-server/src/"+p,import.meta.url),"utf8");
  const entry=src("recovery-plan-service.ts"), binding=src("recovery-plan-bindings.ts");
  assert.match(entry,/planConfigured\(process.env\)[\s\S]*await import\("\.\/recovery-plan-bindings"\)/);
  assert.match(entry,/registerRecoveryPlan\(router\)/);
  assert.match(entry,/app.use\("\/api", extractUser,[^\n]+router\)/);
  assert.doesNotMatch(entry,/from ["']\.\/(app|index|routes)["']|signToken\(/);
  assert.match(binding,/import "\.\/lib\/runtime-session-secret";/);
  assert.match(src("routes/auth.ts"),/function registerRecoveryPlan\(router: IRouter\)[\s\S]+?attachRecoveryPlanRoutes\(router,[\s\S]+?verifyB00106HttpOwner\([\s\S]+?identityScope: "B00106_RECOVERY_PLAN"/);
});
