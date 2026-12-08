import test from "node:test";
import assert from "node:assert/strict";
import {createRootGithubReadOnlyFetcher} from
  "./issue1947_phase0_root_github_readonly_fetch.mjs";
import {createPhase0CurrentGithubReview} from
  "./issue1947_policy_b_phase0_github_current_source.mjs";
import {
  PHASE0_PROJECT,PHASE0_PURPOSE,PHASE0_SOURCE_SHA,
  PHASE0_MIGRATION_SHA256
} from "./issue1947_policy_b_phase0_bootstrap_intent.mjs";

const CORE="https://api.github.com/repos/Travelintrips/Core-AI-Foundation";
const SHA="d1c294bc29984f4fdfb99ea45240514e5bd785e6";
const originalNode=process.env.NODE_ENV,originalApp=process.env.APP_ENV;
process.env.NODE_ENV="test";process.env.APP_ENV="development";
test.after(()=>{
  if(originalNode===undefined)delete process.env.NODE_ENV;
  else process.env.NODE_ENV=originalNode;
  if(originalApp===undefined)delete process.env.APP_ENV;
  else process.env.APP_ENV=originalApp;
});
const request=(url,supplement={})=>({
  method:"GET",redirect:"error",cache:"no-store",headers:{
    Accept:"application/vnd.github+json",
    "X-GitHub-Api-Version":"2022-11-28",...supplement
  }
});
test("fixed root Unix socket maps only pinned current Github evidence GETs",async()=>{
  const seen=[];
  const fetcher=createRootGithubReadOnlyFetcher({
    readUnix:async(path)=>{
      seen.push(path);
      return new Response(JSON.stringify({status:"unavailable"}),{
        status:503,headers:{"Content-Type":"application/json"}
      });
    }
  });
  const paths=[
    "/pulls/1972","/rulesets/28858616",
    "/pulls/1972/reviews?per_page=100",
    "/commits/"+SHA+"/check-runs?per_page=100",
    "/pulls/1972/files?per_page=10&page=1",
    "/pulls/1972/files?per_page=10&page=10"
  ];
  for(const path of paths)await fetcher(CORE+path,request(CORE+path));
  assert.deepEqual(seen,paths.map(x=>"/v1"+x));
});
test("unsafe URL, method, redirect and bearer are all refused",async()=>{
  let reads=0;
  const fetcher=createRootGithubReadOnlyFetcher({
    readUnix:async()=>{reads++;return new Response("{}")}
  });
  const wrong=[
    ["https://attacker.example/repos/Travelintrips/Core-AI-Foundation/pulls/1972",request()],
    [CORE+"/pulls/1973",request()],
    [CORE+"/pulls/1972/files?per_page=100&page=1",request()],
    [CORE+"/pulls/1972/files?per_page=10&page=11",request()],
    [CORE+"/pulls/1972", {...request(),method:"POST"}],
    [CORE+"/pulls/1972", {...request(),redirect:"follow"}],
    [CORE+"/pulls/1972",request(undefined,{Authorization:"Bearer HOST_TOKEN_SHOULD_NOT_ESCAPE"})],
  ];
  for(const [u,o] of wrong){
    await assert.rejects(fetcher(u,o),/ISSUE1947_ROOT_GITHUB_READ_DENIED/);
  }
  assert.equal(reads,0);
});
test("original source verifier allows pinned socket without a Github token",()=>{
  const verifier=createPhase0CurrentGithubReview({
    enabled:true,trustedRootSocket:true,
    reviewedHeadSha:SHA,builtSourceSha:SHA,prNumber:1972,
    fetcher:createRootGithubReadOnlyFetcher({
      readUnix:async()=>new Response(JSON.stringify({}),{status:503})
    })
  });
  assert.equal(typeof verifier.verifyCurrentGithubReview,"function");
  assert.throws(()=>createPhase0CurrentGithubReview({
    enabled:true,reviewedHeadSha:SHA,builtSourceSha:SHA,prNumber:1972
  }),/PHASE0_CURRENT_SOURCE_VERIFIER_DEFAULT_OFF/);
  assert.throws(()=>createPhase0CurrentGithubReview({
    enabled:true,trustedRootSocket:true,readonlyToken:"x".repeat(60),
    reviewedHeadSha:SHA,builtSourceSha:SHA,prNumber:1972
  }),/PHASE0_CURRENT_SOURCE_VERIFIER_DEFAULT_OFF/);
});
test("missing Github evidence is NO_GO, never owner/cutover authorization",async()=>{
  let counter=0;
  const fetcher=createRootGithubReadOnlyFetcher({
    readUnix:async()=>{counter++;return new Response("{}",{
      status:503,headers:{"Content-Type":"application/json"}
    })}
  });
  const reviewer=createPhase0CurrentGithubReview({
    enabled:true,trustedRootSocket:true,
    reviewedHeadSha:SHA,builtSourceSha:SHA,prNumber:1972,fetcher
  });
  assert.equal(await reviewer.verifyCurrentGithubReview({
    project:PHASE0_PROJECT,purpose:PHASE0_PURPOSE,
    sourceSha:PHASE0_SOURCE_SHA,migrationSha256:PHASE0_MIGRATION_SHA256
  }),false);
  assert.equal(counter,4);
});
test("Github verifier still rejects mismatched scope before contacting root",async()=>{
  let reads=0;
  const fetcher=createRootGithubReadOnlyFetcher({
    readUnix:async()=>{reads++;return new Response("{}")}
  });
  const reviewer=createPhase0CurrentGithubReview({
    enabled:true,trustedRootSocket:true,
    reviewedHeadSha:SHA,builtSourceSha:SHA,prNumber:1972,fetcher
  });
  assert.equal(await reviewer.verifyCurrentGithubReview({
    project:"prod",purpose:PHASE0_PURPOSE,
    sourceSha:PHASE0_SOURCE_SHA,migrationSha256:PHASE0_MIGRATION_SHA256
  }),false);
  assert.equal(reads,0);
});
