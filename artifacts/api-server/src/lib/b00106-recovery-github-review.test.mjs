import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectB00106RecoveryGithubReview as inspect} from './b00106-recovery-github-review.mjs';
const sha='a'.repeat(40),repo={full_name:'Travelintrips/AI-Task-Hub'};
function fixture(){
 const review={id:42,user:{login:'bizportal',type:'User'},state:'APPROVED',commit_id:sha,
  submitted_at:'2026-12-13T10:00:00Z',author_association:'COLLABORATOR'};
 return {prNumber:432,candidateSha:sha,pr:{number:432,head:{sha,repo},base:{ref:'develop',repo},
  user:{login:'Travelintrips'},draft:false,merged:true,merge_commit_sha:'b'.repeat(40)},
  reviews:[review],checks:{total_count:2,check_runs:['AI Task DEV test, typecheck, build',
   'B00106 actual Linux OS and PostgreSQL 17 composition'].map((name,i)=>({name,head_sha:sha,
   app:{slug:'github-actions'},status:'completed',conclusion:'success',
   details_url:'https://github.com/Travelintrips/AI-Task-Hub/actions/runs/1/job/'+(i+1)}))}};
}
test('exact merged DEV source, distinct collaborator approval and required CI',()=>{
 assert.deepEqual(inspect(fixture()),{headSha:sha,ciHeadSha:sha,author:'Travelintrips',
 reviewer:'bizportal',reviewId:'42',state:'APPROVED',ciConclusion:'success',reviewedAt:'2026-12-13T10:00:00.000Z'});
});
for(const [name,mutate] of [
 ['wrong SHA',x=>x.pr.head.sha='c'.repeat(40)],
 ['wrong branch',x=>x.pr.base.ref='main'],
 ['not merged',x=>x.pr.merged=false],
 ['self review',x=>x.reviews[0].user.login='travelintrips'],
 ['stale approval',x=>x.reviews[0].commit_id='c'.repeat(40)],
 ['bot review',x=>x.reviews[0].user.type='Bot'],
 ['unrelated reviewer',x=>x.reviews[0].author_association='NONE'],
 ['dismissed approval',x=>x.reviews.push({...x.reviews[0],id:43,state:'DISMISSED'})],
 ['changes requested',x=>x.reviews.push({...x.reviews[0],id:43,state:'CHANGES_REQUESTED'})],
 ['incomplete CI',x=>x.checks.check_runs.pop()],
 ['failed CI',x=>x.checks.check_runs[0].conclusion='failure'],
 ['pending CI',x=>x.checks.check_runs[0].status='in_progress'],
 ['foreign check',x=>x.checks.check_runs[0].app.slug='other'],
 ['wrong check SHA',x=>x.checks.check_runs[0].head_sha='c'.repeat(40)],
 ['duplicate check',x=>{x.checks.check_runs.push(x.checks.check_runs[0]);x.checks.total_count++}],
]){
 test('rejects '+name,()=>{const x=fixture();mutate(x);assert.throws(()=>inspect(x),/B00106_RECOVERY_GITHUB_/);});
}

import {evidenceHash} from './b00106-openai-solution.mjs';
test('archival code approval alone identifies the missing evidence without requesting another code review',()=>{
 const x=archival();
 x.reviews.pop();
 assert.throws(()=>inspect(x),/GITHUB_ARCHIVAL_EVIDENCE_REVIEW_REQUIRED/);
 x.reviews=[];
 assert.throws(()=>inspect(x),/GITHUB_DISTINCT_EXACT_APPROVAL_REQUIRED/);
});
function archival(){
 const x=fixture();
 x.pr.number=x.prNumber=447;
 // Synthetic selector input only. Not a valid evidence attestation.
 const stub={kind:'CST_B00106_ARCHIVAL_EVIDENCE_REVIEW_V1',testOnly:true};
 x.reviewStatementSha256=evidenceHash(stub);
 x.reviews.push({...x.reviews[0],id:52,user:{login:'alternate-human',type:'User'},
  body:JSON.stringify(stub,null,2)});
 return x;
}
test('archival selection follows the pinned body across reviewers and ordering',()=>{
 const x=archival();
 assert.equal(inspect(x).reviewer,'alternate-human');
 x.reviews.reverse();
 assert.equal(inspect(x).reviewId,'52');
 x.reviews[0].user.login='different-human';
 assert.equal(inspect(x).reviewer,'different-human');
});
for(const [label,change] of [
 ['missing digest',x=>delete x.reviewStatementSha256],
 ['wrong digest',x=>x.reviewStatementSha256='0'.repeat(64)],
 ['empty',x=>x.reviews[1].body=''],
 ['malformed',x=>x.reviews[1].body='{'],
 ['oversized',x=>x.reviews[1].body+=' '.repeat(8193)],
 ['author',x=>x.reviews[1].user.login=x.pr.user.login],
 ['bot',x=>x.reviews[1].user.type='Bot'],
 ['wrong commit',x=>x.reviews[1].commit_id='d'.repeat(40)],
 ['other reviewer veto',x=>x.reviews[0].state='CHANGES_REQUESTED'],
 ['superseded',x=>x.reviews.push({...x.reviews[1],id:53,body:''})],
 ['dismissed',x=>x.reviews.push({...x.reviews[1],id:53,state:'DISMISSED'})],
 ['failed CI',x=>x.checks.check_runs[0].conclusion='failure']
])test('archival selection rejects '+label,()=>{
 const x=archival();change(x);assert.throws(()=>inspect(x),/B00106_RECOVERY_GITHUB_/);
});

test('automated window requires distinct technical approval, exact commit and CI',()=>{
 const x=archival();
 x.reviews.pop();
 delete x.reviewStatementSha256;
 x.reviewWindowSha256='c'.repeat(64);
 assert.equal(inspect(x).reviewId,'42');
 for(const change of [
  y=>y.reviewWindowSha256='bad',y=>y.reviewStatementSha256='d'.repeat(64),
  y=>y.reviews[0].user.login=y.pr.user.login,y=>y.reviews[0].commit_id='b'.repeat(40),
  y=>y.checks.check_runs[0].conclusion='failure',y=>y.pr.merged=false,
  y=>y.reviews[0].state='DISMISSED',y=>y.reviews[0].author_association='NONE'
 ]){
  const y=structuredClone(x);change(y);
  assert.throws(()=>inspect(y),/B00106_RECOVERY_GITHUB_/);
 }
});

 test('PR 464 needs its own exact V2 window review and CI',()=>{
 const x=fixture();x.prNumber=x.pr.number=464;
 assert.throws(()=>inspect(x),/ARCHIVAL_WINDOW_INVALID/);
 x.reviewWindowSha256='c'.repeat(64);assert.equal(inspect(x).reviewId,'42');
 x.prNumber=x.pr.number=465;assert.throws(()=>inspect(x),/ARCHIVAL_WINDOW_INVALID/);
});

// Transport-level tests use only synthetic key/token and a blocked/mock fetch.
// Every evidence read must still use all three exact authenticated GETs.
import fs from 'node:fs/promises';
import {generateKeyPairSync,verify} from 'node:crypto';
import {readB00106RecoveryGithubReview as read,requireB00106RecoveryGithubReview as requireReview} from './b00106-recovery-github-review.mjs';
const pair=generateKeyPairSync('rsa',{modulusLength:2048});
const fakePem=pair.privateKey.export({type:'pkcs8',format:'pem'});
const fakeToken='ghs_SYNTHETIC_ONLY_TEST_TOKEN_0123456789';
const envKeys=['APP_ENV','NODE_ENV','B00106_GITHUB_APP_REVIEW_AUTH_ENABLED','B00106_GITHUB_APP_ID','B00106_GITHUB_APP_INSTALLATION_ID','CREDENTIALS_DIRECTORY'];
let nextId=100;
function authTest(t,{enabled='true',appEnv='development',badMode=false,tokenChange,denyMint=false,getStatus,missingConfig=false}={}){
 const prior=Object.fromEntries(envKeys.map(k=>[k,process.env[k]]));
 t.after(()=>{for(const [k,v] of Object.entries(prior))v===undefined?delete process.env[k]:process.env[k]=v});
 Object.assign(process.env,{APP_ENV:appEnv,NODE_ENV:appEnv,B00106_GITHUB_APP_REVIEW_AUTH_ENABLED:enabled,
  B00106_GITHUB_APP_ID:String(++nextId),B00106_GITHUB_APP_INSTALLATION_ID:'12345'});
 delete process.env.CREDENTIALS_DIRECTORY;
 if(missingConfig)delete process.env.B00106_GITHUB_APP_ID;
 let opens=0,posts=0,gets=0;
 t.mock.method(fs,'open',async(path)=>{
  opens++;assert.equal(path,'/run/credentials/b00106-github-review-app-key');
  return {stat:async()=>({isFile:()=>true,uid:process.geteuid(),nlink:1,mode:badMode?0o644:0o400,size:Buffer.byteLength(fakePem)}),
   readFile:async()=>Buffer.from(fakePem),close:async()=>{}};
 });
 const data=fixture(),urls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');
  urls.push(url);
  if(opts.method==='POST'){
   posts++;assert.equal(url,'https://api.github.com/app/installations/12345/access_tokens');
   assert.deepEqual(JSON.parse(opts.body),{repositories:['AI-Task-Hub'],permissions:{pull_requests:'read',checks:'read',metadata:'read'}});
   const [header,payload,sig]=opts.headers.Authorization.slice('Bearer '.length).split('.');
   assert.deepEqual(JSON.parse(Buffer.from(header,'base64url')),{alg:'RS256',typ:'JWT'});
   const claims=JSON.parse(Buffer.from(payload,'base64url'));
   assert.equal(claims.iss,process.env.B00106_GITHUB_APP_ID);
   assert.equal(claims.exp-claims.iat,600);
   assert.ok(verify('RSA-SHA256',Buffer.from(header+'.'+payload),pair.publicKey,Buffer.from(sig,'base64url')));
   if(denyMint)return new Response('{}',{status:403});
   const response={token:fakeToken,expires_at:new Date(Date.now()+3600000).toISOString(),
    permissions:{pull_requests:'read',checks:'read',metadata:'read'},repositories:[repo]};
   tokenChange?.(response);
   return new Response(JSON.stringify(response),{status:201});
  }
  gets++;assert.equal(opts.method,'GET');
  if(enabled==='true')assert.equal(opts.headers.Authorization,'Bearer '+fakeToken);
  else assert.equal(opts.headers.Authorization,undefined);
  if(getStatus)return new Response('{}',{status:getStatus,headers:{'x-ratelimit-remaining':'0'}});
  let body;
  if(url.endsWith('/pulls/432'))body=data.pr;
  else if(url.endsWith('/pulls/432/reviews?per_page=100'))body=data.reviews;
  else if(url.endsWith('/commits/'+sha+'/check-runs?per_page=100&filter=latest'))body=data.checks;
  else assert.fail('Unexpected URL');
  return new Response(JSON.stringify(body));
 });
 return {counts:()=>({opens,posts,gets}),urls,data};
}
const settings={prNumber:432,candidateSha:sha,expectedMergeSha:'b'.repeat(40)};
test('default-off transport reads exact public review without credentials',async t=>{
 const a=authTest(t,{enabled:'false'});
 const proof=await read(settings);requireReview(proof,settings);
 assert.deepEqual(a.counts(),{opens:0,posts:0,gets:3});
});
test('DEV GitHub App signs JWT, pins token scope and caches credential only',async t=>{
 const a=authTest(t);
 const [x,y]=await Promise.all([read(settings),read(settings)]);
 requireReview(x,settings);requireReview(y,settings);
 assert.notEqual(x,y);
 assert.deepEqual(a.counts(),{opens:1,posts:1,gets:6});
 // A previously issued token cannot make a dismissed review pass.
 a.data.reviews.push({...a.data.reviews[0],id:99,state:'DISMISSED'});
 await assert.rejects(read(settings),/DISTINCT_EXACT_APPROVAL_REQUIRED/);
 assert.deepEqual(a.counts(),{opens:1,posts:1,gets:9});
});
for(const [name,opts,error] of [
 ['PROD blocked',{appEnv:'production'},/APP_CONFIG_DENIED/],
 ['missing config',{missingConfig:true},/APP_CONFIG_DENIED/],
 ['insecure key',{badMode:true},/APP_KEY_CUSTODY_DENIED/],
 ['token endpoint denied',{denyMint:true},/APP_TOKEN_UNAVAILABLE/],
 ['extra write scope',{tokenChange:x=>x.permissions.contents='write'},/APP_TOKEN_SCOPE_DENIED/],
 ['wrong repo',{tokenChange:x=>x.repositories=[{full_name:'Other/Repo'}]},/APP_TOKEN_SCOPE_DENIED/],
 ['missing repo binding',{tokenChange:x=>delete x.repositories},/APP_TOKEN_SCOPE_DENIED/],
 ['expired token',{tokenChange:x=>x.expires_at=new Date(Date.now()-1).toISOString()},/APP_TOKEN_SCOPE_DENIED/],
 ['missing checks read',{tokenChange:x=>delete x.permissions.checks},/APP_TOKEN_SCOPE_DENIED/]
]){
 test('auth fails closed: '+name,async t=>{
  const a=authTest(t,opts);await assert.rejects(read(settings),error);assert.equal(a.counts().gets,0);
 });
}
test('rate limit stops without unauthenticated fallback or new token retries',async t=>{
 const a=authTest(t,{getStatus:403});
 await assert.rejects(read(settings),/GITHUB_RATE_LIMITED/);
 assert.deepEqual(a.counts(),{opens:1,posts:1,gets:3});
});

import {inspectIndependentDevMergeChecks} from './b00106-recovery-github-review.mjs';
test('independent HOLD requires exact merge CI separately from candidate CI',()=>{
 const x=fixture();const merge=x.pr.merge_commit_sha;
 assert.throws(()=>inspectIndependentDevMergeChecks(merge,x.checks),/DEV_HOLD_MERGE_CI_NOT_PASS/);
 const c=structuredClone(x.checks);for(const [i,item] of c.check_runs.entries()){
  item.head_sha=merge;item.id=100+i;item.started_at='2026-12-13T10:00:00Z';
 }
 assert.equal(inspectIndependentDevMergeChecks(merge,c),true);
 const superseded=structuredClone(c);
 superseded.check_runs[0].conclusion='cancelled';
 superseded.check_runs[0].started_at='2026-12-13T10:00:00Z';
 superseded.check_runs.push({...c.check_runs[0],id:200,started_at:'2026-12-13T10:01:00Z'});
 superseded.total_count++;
 assert.equal(inspectIndependentDevMergeChecks(merge,superseded),true);
 for(const change of [
  v=>v.check_runs[1].conclusion='failure',
  v=>v.check_runs[1].status='in_progress',
  v=>v.check_runs.forEach(c=>c.app.slug='third-party'),
  v=>v.check_runs.forEach(c=>c.head_sha='c'.repeat(40)),
  v=>v.check_runs.pop(),
  v=>{v.check_runs.push({...v.check_runs[0],id:201,started_at:'2026-12-13T10:02:00Z',conclusion:'failure'});v.total_count++},
  v=>{v.check_runs[0].started_at='invalid'}
 ]){const altered=structuredClone(c);change(altered);
  assert.throws(()=>inspectIndependentDevMergeChecks(merge,altered),/DEV_HOLD_MERGE_/);
 }
});

import {refreshExactB00106RecoveryGithubReview as refreshExact} from './b00106-recovery-github-review.mjs';
test('reservation crossing 30 seconds fails old review; exact fresh reread succeeds without widening TTL',async t=>{
 const a=authTest(t,{enabled:'false'});let now=Date.parse('2026-12-22T09:26:00Z');t.mock.method(Date,'now',()=>now);
 const original=await read(settings);now+=31001;
 assert.throws(()=>requireReview(original,settings),/AUTHENTICATED_CURRENT_REVIEW_REQUIRED/);
 const fresh=await refreshExact(original,settings);assert.notEqual(fresh,original);assert.deepEqual(fresh,original);
 assert.equal(requireReview(fresh,settings),fresh);assert.equal(a.counts().gets,6);
 now+=31001;assert.throws(()=>requireReview(fresh,settings),/AUTHENTICATED_CURRENT_REVIEW_REQUIRED/);
 const second=await refreshExact(original,settings);assert.equal(requireReview(second,settings),second);assert.equal(a.counts().gets,9);
});
test('exact refresh fails closed for fabricated, changed, dismissed or unavailable review',async t=>{
 const a=authTest(t,{enabled:'false'});const original=await read(settings);
 await assert.rejects(refreshExact({...original},settings),/AUTHENTICATED_REVIEW_ANCHOR_REQUIRED/);
 await assert.rejects(refreshExact(original,{...settings,expectedMergeSha:'f'.repeat(40)}),/AUTHENTICATED_REVIEW_ANCHOR_REQUIRED/);
 a.data.reviews[0].id=99;await assert.rejects(refreshExact(original,settings),/REVIEW_CHANGED_DURING_REFRESH/);
 a.data.reviews[0].state='DISMISSED';await assert.rejects(refreshExact(original,settings),/DISTINCT_EXACT_APPROVAL_REQUIRED/);
});

import {reconcileBlockedReservationOnce} from './b00106-blocked-reservation-flow.mjs';
test('simulated 46-second reservation refreshes exact review at both locked fences and independent readback',async t=>{
 const a=authTest(t,{enabled:'false'});let now=Date.parse('2026-12-22T09:26:00Z');t.mock.method(Date,'now',()=>now);
 const anchor=await read(settings);let observations=0,writes=0,committed=false;
 const result=await reconcileBlockedReservationOnce({reserve:true,
  observe:async()=>{const review=observations++===0?anchor:await refreshExact(anchor,settings);requireReview(review,settings);return {checkpoint:{replacementAbsenceVerified:!committed}}},
  readConsent:async()=>{now+=12000;return {exact:true}},
  writeOnce:async()=>{writes++;now+=12000;requireReview(await refreshExact(anchor,settings),settings);now+=11000;
   assert.throws(()=>requireReview(anchor,settings),/AUTHENTICATED_CURRENT_REVIEW_REQUIRED/);
   requireReview(await refreshExact(anchor,settings),settings);now+=11000;committed=true;return {receipt:'fixture'}},
  match:({checkpoint},receipt)=>{assert.equal(checkpoint.replacementAbsenceVerified,false);return receipt}});
 assert.deepEqual(result,{receipt:'fixture'});assert.equal(writes,1);assert.equal(observations,2);assert.equal(a.counts().gets,12);
});
