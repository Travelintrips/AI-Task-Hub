import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {randomUUID} from "node:crypto";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {rmSync} from "node:fs";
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

async function withTempSocket(handler,exercise){
  // On Windows Node uses a named pipe; on Linux this is a real AF_UNIX socket.
  // The production socketPath is never injectable outside NODE_ENV=test.
  const path=process.platform==="win32"?
    "\\\\.\\pipe\\cst1947-qa-"+randomUUID():
    join(tmpdir(),"cst1947-"+randomUUID()+".sock");
  const server=createServer(handler);
  await new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.listen(path,()=>resolve());
  });
  try{return await exercise(path)}
  finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(()=>resolve()));
    if(process.platform!=="win32")rmSync(path,{force:true});
  }
}
test("truncated Unix HTTP body rejects immediately, never hangs or approves",async()=>{
  await withTempSocket((_req,res)=>{
    res.writeHead(200,{"Content-Type":"application/json","Content-Length":"100"});
    res.flushHeaders();
    res.write('{"partial":');
    setTimeout(()=>res.socket?.destroy(),25);
  },async socketPath=>{
    const ctrl=new AbortController();
    const lastResort=setTimeout(()=>ctrl.abort(),1750);
    const started=Date.now();
    try{
      const fetcher=createRootGithubReadOnlyFetcher({socketPath});
      await assert.rejects(fetcher(CORE+"/pulls/1972",{
        ...request(),signal:ctrl.signal
      }),/ISSUE1947_PROXY_(?:INCOMPLETE_RESPONSE|RESPONSE_ERROR|TRANSPORT_ERROR|CONNECTION_CLOSED)/);
      assert.ok(Date.now()-started<1200,"truncated response must fail before abort fallback");
    }finally{clearTimeout(lastResort)}
  });
});
test("caller AbortSignal is propagated to a stalled root socket",async()=>{
  await withTempSocket((_req,_res)=>{},async socketPath=>{
    const ctrl=new AbortController();
    const timeout=setTimeout(()=>ctrl.abort(),60);
    try{
      const fetcher=createRootGithubReadOnlyFetcher({socketPath});
      await assert.rejects(fetcher(CORE+"/pulls/1972",{
        ...request(),signal:ctrl.signal
      }),/ISSUE1947_PROXY_TRANSPORT_ERROR/);
    }finally{clearTimeout(timeout)}
  });
});
test("complete Unix response with Link returns valid bounded JSON",async()=>{
  const body='{"id":28858616,"bypass_actors":[]}';
  const link='<https://api.github.com/repos/Travelintrips/Core-AI-Foundation/pulls/1972/files?per_page=10&page=2>; rel="next"';
  await withTempSocket((_req,res)=>{
    res.writeHead(200,{"Content-Type":"application/json",
      "Content-Length":String(Buffer.byteLength(body)),"Link":link});
    res.end(body);
  },async socketPath=>{
    const fetcher=createRootGithubReadOnlyFetcher({socketPath});
    const response=await fetcher(CORE+"/rulesets/28858616",request());
    assert.equal(response.status,200);
    assert.equal(response.headers.get("Link"),link);
    assert.deepEqual(await response.json(),{id:28858616,bypass_actors:[]});
  });
});
