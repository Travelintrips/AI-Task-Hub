import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {
  ISSUE1947_DEV_HOST,ISSUE1947_PRECONSENT_PAGE,
  ISSUE1947_PRECONSENT_STEPUP_KEY,ISSUE1947_ACTION,ISSUE1947_PURPOSE,
  ISSUE1947_TARGET_SOURCE_SHA,
  stageIssue1947GoogleStepup,consumeIssue1947GoogleStepup,
  assertIssue1947Status,assertIssue1947Issued,assertIssue1947Confirmed
} from "./issue1947-phase0-preconsent-flow.ts";
const NOW=1796730000000;
const storage=()=>{
  const m=new Map();
  return {m,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),
    removeItem:k=>m.delete(k)};
};
const STATUS={
  kind:"CST_DEV_PHASE0_PRECONSENT_STATUS_V1",
  purpose:ISSUE1947_PURPOSE,action:ISSUE1947_ACTION,
  targetSourceSha:ISSUE1947_TARGET_SOURCE_SHA,
  requiresFreshGoogleStepUp:true,csrf:"a".repeat(64),
  releaseAuthorized:false,devRuntimeActivated:false,prodAuthorized:false
};
const ISSUED={
  code:"CUTOVER_OTP_SENT",cutoverIntentRecorded:false,
  challengeId:"11111111-1111-4111-8111-111111111111",
  expiresAt:new Date(NOW+300_000).toISOString(),
  releaseAuthorized:false,devRuntimeActivated:false,prodAuthorized:false
};
const CONFIRMED={
  code:"CUTOVER_INTENT_RECORDED",cutoverIntentRecorded:true,
  receiptId:"22222222-2222-4222-8222-222222222222",
  receiptSha256:"f".repeat(64),
  releaseAuthorized:false,devRuntimeActivated:false,prodAuthorized:false
};
test("OAuth intent stores only a timestamp; single-use and host-bound",()=>{
  const s=storage();
  stageIssue1947GoogleStepup({host:ISSUE1947_DEV_HOST,storage:s,nowMs:NOW});
  assert.equal(s.m.get(ISSUE1947_PRECONSENT_STEPUP_KEY),String(NOW));
  assert.equal(s.m.size,1);
  assert.equal(consumeIssue1947GoogleStepup({host:ISSUE1947_DEV_HOST,storage:s,nowMs:NOW+1000}),true);
  assert.equal(consumeIssue1947GoogleStepup({host:ISSUE1947_DEV_HOST,storage:s,nowMs:NOW+1000}),false);
});
test("wrong host, stale step-up or changed future time denied",()=>{
  const s=storage();
  assert.throws(()=>stageIssue1947GoogleStepup({host:"prod.example",storage:s,nowMs:NOW}));
  stageIssue1947GoogleStepup({host:ISSUE1947_DEV_HOST,storage:s,nowMs:NOW});
  assert.equal(consumeIssue1947GoogleStepup({host:ISSUE1947_DEV_HOST,storage:s,nowMs:NOW+601000}),false);
  assert.equal(s.m.size,0);
});
test("status response must match exact Issue1947 purpose and NO release",()=>{
  assert.deepEqual(assertIssue1947Status(STATUS),{csrf:"a".repeat(64)});
  for(const v of [
    {...STATUS,purpose:"B00106"},
    {...STATUS,releaseAuthorized:true},
    {...STATUS,devRuntimeActivated:true},
    {...STATUS,targetSourceSha:"0".repeat(40)},
    {...STATUS,csrf:"not-hex"},
  ])assert.throws(()=>assertIssue1947Status(v));
});
test("issued challenge is limited to 5 minutes, never release",()=>{
  const good=assertIssue1947Issued(ISSUED,NOW);
  assert.equal(good.challengeId,ISSUED.challengeId);
  assert.equal(good.expiresAtMs,NOW+300000);
  for(const x of [
    {...ISSUED,releaseAuthorized:true},
    {...ISSUED,cutoverIntentRecorded:true},
    {...ISSUED,expiresAt:new Date(NOW+600000).toISOString()},
    {...ISSUED,challengeId:"fake"}
  ])assert.throws(()=>assertIssue1947Issued(x,NOW));
});
test("confirmed intent rejects missing receipt or any deployment authority",()=>{
  const good=assertIssue1947Confirmed(CONFIRMED);
  assert.equal(good.receiptId,CONFIRMED.receiptId);
  for(const v of [
    {...CONFIRMED,cutoverIntentRecorded:false},
    {...CONFIRMED,releaseAuthorized:true},
    {...CONFIRMED,prodAuthorized:true},
    {...CONFIRMED,receiptId:""},
    {...CONFIRMED,receiptSha256:"0"}
  ])assert.throws(()=>assertIssue1947Confirmed(v));
});
test("UI and OAuth callback use a separate Phase0 intent, never B00106 receipt",()=>{
  const src=dirname(fileURLToPath(import.meta.url));
  const auth=readFileSync(join(src,"../contexts/auth-context.tsx"),"utf8");
  const app=readFileSync(join(src,"../App.tsx"),"utf8");
  const page=readFileSync(join(src,"../pages/issue1947-phase0-preconsent.tsx"),"utf8");
  assert.equal(ISSUE1947_PRECONSENT_PAGE,"/issue1947/phase0-preconsent");
  assert.match(auth,/consumeIssue1947GoogleStepup/);
  assert.match(auth,/ownerStepupRequested && phase0StepupRequested/);
  assert.match(auth,/clearIssue1947PreconsentMemory/);
  assert.match(app,/Issue1947Phase0PreconsentPage/);
  assert.match(page,/Kirim OTP email khusus Phase-0/);
  assert.doesNotMatch(page,/issueB00106OwnerOtp|confirmB00106OwnerOtp/);
});

test("Issue1947 API contract and generated client replace handwritten fetch",()=>{
  const src=dirname(fileURLToPath(import.meta.url));
  const root=join(src,"../../../..");
  const spec=readFileSync(join(root,"lib/api-spec/openapi.yaml"),"utf8");
  const generated=readFileSync(join(root,"lib/api-client-react/src/generated/api.ts"),"utf8");
  const zod=readFileSync(join(root,"lib/api-zod/src/generated/api.ts"),"utf8");
  const client=readFileSync(join(src,"issue1947-phase0-preconsent-client.ts"),"utf8");
  for(const route of [
    "/auth/issue1947/phase0-preconsent/status:",
    "/auth/issue1947/phase0-preconsent/issue:",
    "/auth/issue1947/phase0-preconsent/confirm:"
  ])assert.ok(spec.includes(route),"missing API spec: "+route);
  for(const method of [
    "getIssue1947Phase0PreconsentStatus",
    "issueIssue1947Phase0PreconsentOtp",
    "confirmIssue1947Phase0PreconsentOtp"
  ]){
    assert.ok(generated.includes("export const "+method+" ="),"missing generated "+method);
    assert.ok(client.includes("ops."+method+"("),"client bypassed "+method);
  }
  assert.match(zod,/issue1947Phase0Preconsent/i);
  assert.doesNotMatch(client,/\bfetch\s*\(/);
  assert.doesNotMatch(client,/["']\/api\/auth\/issue1947\//);
});
