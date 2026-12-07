import test, { after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const requireApi = createRequire(pathToFileURL(join(root,"artifacts/api-server/package.json")));
const { build } = requireApi("esbuild");
const express = requireApi("express");
const temp = mkdtempSync(join(root,"artifacts/api-server/.issue1968-qa-"));
const entry = join(temp,"entry.mjs");
process.env.APP_ENV = "development";
process.env.SESSION_SECRET = "synthetic-ephemeral-session-secret-long-1234567890";
process.env.CST_DEV_ISSUE1968_OWNER_READINESS_ENABLED = "true";
const UID = "11111111-1111-4111-8111-111111111111";
process.env.CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS = UID;

await build({
  stdin: {
    contents: 'export { default as router } from "./routes/issue1968-release-readiness"; export { extractUser, signToken } from "./middleware/auth"; export { GetIssue1968ReleaseReadinessResponse } from "@workspace/api-zod"; export { issue1968ReadOnlyPacket } from "./lib/issue1968-release-readiness";',
    resolveDir: join(root,"artifacts/api-server/src"),
    sourcefile: "qa-entry.ts",
    loader: "ts",
  },
  outfile: entry, bundle:true, platform:"node", format:"esm",
  packages:"external", logLevel:"silent",
  plugins:[{ name:"qa-bundle-generated-workspace-zod", setup(build){
    build.onResolve({filter:new RegExp("^@workspace/api-zod$")}, () => ({path:join(root,"lib/api-zod/src/index.ts")}));
    build.onResolve({filter:new RegExp("^zod$")}, () => ({path:join(root,"lib/api-zod/node_modules/zod/index.js")}));
  }}],
});
const { router, extractUser, signToken, GetIssue1968ReleaseReadinessResponse, issue1968ReadOnlyPacket } = await import(pathToFileURL(entry).href);
const app = express();
app.use(express.json());
app.use(extractUser);
app.use(router);
const server=app.listen(0,"127.0.0.1");
await once(server,"listening");
const endpoint=`http://127.0.0.1:${server.address().port}/system/issue1968-release-readiness`;
const owner=(extra={})=>({
  id:1,email:"test@example.invalid",role:"super_admin",
  companyId:"synthetic",name:"Synthetic Super Admin",
  authSource:"supabase_google_identity",authSupabaseId:UID,
  authVerifiedAt:Date.now()-1000,...extra,
});
async function probe(user=owner(), method="GET",headers={},body) {
  const h={...headers};
  if(user)h.Authorization="Bearer "+signToken(user);
  const res=await fetch(endpoint,{method,headers:h,body,signal:AbortSignal.timeout(5000)});
  const txt=await res.text();
  let value;
  try{value=JSON.parse(txt)}catch{value=null}
  return {status:res.status,headers:res.headers,value};
}
after(async()=>{await new Promise(resolve=>server.close(resolve));rmSync(temp,{recursive:true,force:true});});

test("real signed JWT GET returns digest-only NO_GO",async()=>{
 const r=await probe();assert.equal(r.status,200);
 assert.equal(r.headers.get("cache-control"),"no-store");
 assert.equal(r.value.issue,1968);
 assert.equal(r.value.environment,"CST-DEV");
 assert.equal(r.value.archiveSha256,"640ea0e7e1af6ca1ff10cd63c77ec3b1235c16521c439e14ba311ae60860673c");
 for(const k of ["ownerDecisionRecorded","ownerOtpIssued","signatureVerified","independentReleaseReviewVerified","releaseAuthorized","workerDispatchAuthorized","canApprove"])assert.equal(r.value[k],false,k);
 assert.equal(r.value.releaseDecision,"NO_GO");
 assert.equal(JSON.stringify(r.value).includes(UID),false);
});
test("no JWT returns HTTP401",async()=>{assert.equal((await probe(null)).status,401);});
test("fake Bearer returns HTTP401",async()=>{assert.equal((await probe(null,"GET",{Authorization:"Bearer forged"})).status,401);});
test("passwordless dashboard Super Admin returns HTTP403",async()=>{
 assert.equal((await probe(owner({authSource:undefined,authVerifiedAt:undefined}))).status,403);
});
test("non-Super Admin returns HTTP403",async()=>{
 assert.equal((await probe(owner({role:"owner"}))).status,403);
});
test("stale Google assertion returns HTTP403",async()=>{
 assert.equal((await probe(owner({authVerifiedAt:Date.now()-11*60000}))).status,403);
});
test("spoofing release headers never alters NO_GO",async()=>{
 const r=await probe(owner(),"GET",{"x-release-approved":"true","x-ai-core-job-id":"difficult-engineering"});
 assert.equal(r.status,200);assert.equal(r.value.releaseAuthorized,false);
});
test("feature OFF gives HTTP404",async()=>{
 process.env.CST_DEV_ISSUE1968_OWNER_READINESS_ENABLED="false";
 try{assert.equal((await probe()).status,404)}finally{process.env.CST_DEV_ISSUE1968_OWNER_READINESS_ENABLED="true"}
});
test("production gives HTTP404",async()=>{
 process.env.APP_ENV="production";
 try{assert.equal((await probe()).status,404)}finally{process.env.APP_ENV="development"}
});
test("POST approval unavailable",async()=>{
 assert.equal((await probe(owner(),"POST",{"Content-Type":"application/json"},JSON.stringify({decision:"APPROVE"}))).status,404);
});
test("PATCH release unavailable",async()=>{
 assert.equal((await probe(owner(),"PATCH",{"Content-Type":"application/json"},JSON.stringify({releaseAuthorized:true}))).status,404);
});
test("malformed trusted UID allowlist rejected",async()=>{
 process.env.CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS=UID+",fake";
 try{assert.equal((await probe()).status,403)}finally{process.env.CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS=UID}
});

test("generated Zod forbids forged approval, digest drift and missing required fields",()=>{
  const packet=issue1968ReadOnlyPacket();
  assert.equal(GetIssue1968ReleaseReadinessResponse.safeParse(packet).success,true);
  for(const field of ["ownerDecisionRecorded","ownerOtpIssued","signatureVerified","independentReleaseReviewVerified","releaseAuthorized","workerDispatchAuthorized","canApprove"]){
    assert.equal(GetIssue1968ReleaseReadinessResponse.safeParse({...packet,[field]:true}).success,false,field);
  }
  for(const field of ["releaseDecision","archiveSha256","baselineSha","candidateSha"]){
    assert.equal(GetIssue1968ReleaseReadinessResponse.safeParse({...packet,[field]:"FORGED_APPROVED"}).success,false,field);
  }
  assert.equal(GetIssue1968ReleaseReadinessResponse.safeParse({...packet,readOnly:false}).success,false);
  assert.equal(GetIssue1968ReleaseReadinessResponse.safeParse({...packet,archiveSha256:undefined}).success,false);
});
