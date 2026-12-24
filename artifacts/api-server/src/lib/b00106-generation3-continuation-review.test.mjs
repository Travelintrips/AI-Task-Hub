import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {G3_REPAIR} from './b00106-generation3-repair.mjs';
import {G3_REVIEWED_FORWARD_SOURCE as f} from './b00106-generation3-forward-source.mjs';
import {G3_CONTINUATION_SCOPE,G3_CONTINUATION_SCOPE_FILE,continuationScopeBytes,generation3ContinuationReviewSettings,inspectGeneration3ContinuationReview,readGeneration3ContinuationReview} from './b00106-generation3-continuation-review.mjs';
const head='e'.repeat(40),merge='f'.repeat(40),now=Date.parse('2026-12-23T12:30:00Z'),at=new Date(now-1000).toISOString();
const env={B00106_GENERATION3_CONTINUATION_REVIEW_PR:'574',B00106_GENERATION3_CONTINUATION_REVIEW_HEAD:head,B00106_GENERATION3_CONTINUATION_REVIEW_MERGE:merge,
 B00106_GENERATION3_RUNTIME_REVIEW_HEAD:G3_REPAIR.priorHead,B00106_GENERATION3_CONSENT_HEAD:G3_REPAIR.consentHead,B00106_GENERATION3_CONSENT_DEADLINE:G3_REPAIR.deadline,
 B00106_GENERATION3_REPAIR_REVIEW_PR:'572'};
const repo={full_name:'Travelintrips/AI-Task-Hub'};
function fixture(){
 const settings=generation3ContinuationReviewSettings(env),p={number:574,draft:false,merged:true,head:{sha:head,repo},base:{sha:f.merge,ref:'develop',repo},merge_commit_sha:merge,changed_files:2};
 const review={headSha:head,ciHeadSha:head,ciConclusion:'success',state:'APPROVED',reviewer:'bizportal',reviewId:'1234',reviewedAt:at};
 const correctedReview={headSha:f.head,ciConclusion:'success',reviewer:'bizportal'};
 const ownerReview={id:1234,user:{id:343134351,login:'bizportal',type:'User'},state:'APPROVED',commit_id:head,author_association:'OWNER',submitted_at:at};
 const b=Buffer.from(continuationScopeBytes()),digest=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
 const files=[{filename:G3_CONTINUATION_SCOPE_FILE,status:'added',sha:digest,additions:1,deletions:0,changes:1,patch:'@@ -0,0 +1 @@\n+'+b.toString().slice(0,-1)},{filename:'scripts/dev/example.mjs'}];
 return {settings,pr:p,review,correctedReview,ownerReview,files,now};
}
test('same PR exact scope preserves historical one-claim limit, zero new reservations and one no-effect continuation',async()=>{
 const v=fixture(),p=inspectGeneration3ContinuationReview(v);
 assert.equal(await readFile(new URL('../../../../'+G3_CONTINUATION_SCOPE_FILE,import.meta.url),'utf8'),continuationScopeBytes());
 assert.equal(G3_CONTINUATION_SCOPE.originalMaxInitialClaims,1);assert.equal(G3_CONTINUATION_SCOPE.maxAdditionalReservations,0);assert.equal(G3_CONTINUATION_SCOPE.maxNoEffectContinuations,1);
 assert.equal(p.githubReadAuthenticated,false);assert.equal(p.grantsClaim,false);
});
test('deny stale, unreviewed, wrong owner, altered scope, wrong merge and missing configuration',()=>{
 const v=fixture();
 for(const patch of [{now:Date.parse(G3_REPAIR.deadline)},{pr:{...v.pr,draft:true}},{pr:{...v.pr,base:{...v.pr.base,sha:G3_REPAIR.priorMerge}}},
 {ownerReview:{...v.ownerReview,user:{...v.ownerReview.user,id:1}}},{review:{...v.review,ciConclusion:'failure'}},{files:[{...v.files[0],sha:'a'.repeat(40)},v.files[1]]}])
  assert.throws(()=>inspectGeneration3ContinuationReview({...v,...patch}),/B00106_/);
 assert.equal(generation3ContinuationReviewSettings({}),null);assert.equal(generation3ContinuationReviewSettings({...env,B00106_GENERATION3_CONSENT_DEADLINE:new Date(now+3600000).toISOString()}),false);
});
test('review reader default-off refuses injected inputs',async()=>{
 await assert.rejects(readGeneration3ContinuationReview(),/DEFAULT_OFF/);
 await assert.rejects(readGeneration3ContinuationReview({settings:fixture().settings}),/DEFAULT_OFF/);
});

// Synthetic structure only: this cannot create a live renewal or alter the
// original consent. The release settings must later be authenticated independently.
test('expired G3 historical consent remains immutable in separate continuation renewal contract',async()=>{
 const {generation3ContinuationRenewalStatement,inspectGeneration3ContinuationRenewal,G3_CONTINUATION_RENEWAL_FILE,
 G3_CONTINUATION_RENEWAL_TITLE,G3_CONTINUATION_RENEWAL_BODY}=await import('./b00106-generation3-continuation-review.mjs');
 const {canonicalJson}=await import('./b00106-openai-solution.mjs');
 const clock=Date.parse('2026-12-23T15:00:00.000Z'),deadline=new Date(clock+3600000).toISOString();
 const release={prNumber:575,candidateSha:'a'.repeat(40),mergeSha:'b'.repeat(40),baseSha:'9816e9d72b9813dc452719fbd2d628a772f7415e'};
 const approvalHead='c'.repeat(40),prNumber=576;
 const statement=generation3ContinuationRenewalStatement({release,deadline});
 const bytes=canonicalJson(statement)+'\n',raw=Buffer.from(bytes),digest=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
 const pr={number:prNumber,state:'open',draft:false,merged:false,title:G3_CONTINUATION_RENEWAL_TITLE,body:G3_CONTINUATION_RENEWAL_BODY,
 changed_files:1,user:{id:2,login:'candidate-author'},head:{sha:approvalHead,repo},base:{ref:'develop',sha:release.mergeSha,repo}};
 const file={filename:G3_CONTINUATION_RENEWAL_FILE,status:'added',sha:digest,additions:1,deletions:0,changes:1,patch:'@@ -0,0 +1 @@\n+'+bytes.slice(0,-1)};
 const owner={id:9,user:{id:343134351,login:'bizportal',type:'User'},state:'APPROVED',commit_id:approvalHead,submitted_at:new Date(clock-1000).toISOString(),author_association:'OWNER'};
 const input={release,deadline,prNumber,approvalHead,pr,files:[file],reviews:[owner],now:clock};
 const result=inspectGeneration3ContinuationRenewal(input);
 assert.equal(result.statement.originalDeadline,G3_REPAIR.deadline);
 assert.equal(result.statement.originalConsentHead,G3_REPAIR.consentHead);
 assert.equal(result.statement.reservationSha256,G3_REPAIR.reservationSha256);
 assert.equal(result.statement.maxAdditionalReservations,0);assert.equal(result.statement.maxNoEffectContinuations,1);
 assert.equal(result.githubReadAuthenticated,false);
 for(const name of ['grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck'])assert.equal(result[name],false);
 for(const change of [
  {now:Date.parse(deadline)},{now:Date.parse(G3_REPAIR.deadline)-1},
  {deadline:new Date(clock+5*3600000).toISOString()},
  {release:{...release,baseSha:'d'.repeat(40)}},
  {pr:{...pr,merged:true}},{pr:{...pr,user:owner.user}},{pr:{...pr,base:{...pr.base,sha:release.candidateSha}}},
  {files:[{...file,sha:'d'.repeat(40)}]},{files:[file,file]},
  {reviews:[{...owner,commit_id:release.candidateSha}]},{reviews:[{...owner,user:{...owner.user,id:3}}]},
  {reviews:[owner,{...owner,id:10,state:'DISMISSED',submitted_at:new Date(clock).toISOString()}]},
  {reviews:[owner,{...owner,id:11,user:{id:4},state:'CHANGES_REQUESTED',submitted_at:new Date(clock).toISOString()}]}
 ])assert.throws(()=>inspectGeneration3ContinuationRenewal({...input,...change}),/B00106_G3_CONTINUATION_REVIEW_RENEWAL_/);
});

test('separate renewal settings and reader default off; no partial flags or injected authority',async()=>{
 const {generation3ContinuationRenewalSettings,readGeneration3ContinuationRenewalReview}=await import('./b00106-generation3-continuation-review.mjs');
 const cfg={...env,B00106_GENERATION3_CONTINUATION_REVIEW_HEAD:'9d2e56791cd4286fe483b491f9ebae2f3ad3e084',
 B00106_GENERATION3_CONTINUATION_REVIEW_MERGE:'9816e9d72b9813dc452719fbd2d628a772f7415e',B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_PR:'575',
 B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_HEAD:'a'.repeat(40),
 B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_MERGE:'b'.repeat(40),
 B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_PR:'576',
 B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_HEAD:'c'.repeat(40),
 B00106_GENERATION3_CONTINUATION_RENEWAL_DEADLINE:'2026-12-23T16:00:00.000Z'};
 assert.equal(generation3ContinuationRenewalSettings(env),null);
 assert.equal(generation3ContinuationRenewalSettings({...env,B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_PR:'575'}),false);
 assert.equal(generation3ContinuationRenewalSettings({...cfg,B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_PR:'575'}),false);
 assert.equal(generation3ContinuationRenewalSettings({...cfg,B00106_GENERATION3_CONSENT_DEADLINE:cfg.B00106_GENERATION3_CONTINUATION_RENEWAL_DEADLINE}),false);
 assert.equal(generation3ContinuationRenewalSettings(cfg).release.baseSha,'9816e9d72b9813dc452719fbd2d628a772f7415e');
 assert.equal(generation3ContinuationRenewalSettings({...cfg,B00106_GENERATION3_CONTINUATION_REVIEW_HEAD:head}),false);
 assert.throws(()=>inspectGeneration3ContinuationReview({...fixture(),now:Date.parse(G3_REPAIR.deadline),renewal:{githubReadAuthenticated:true}}),/EXACT_REVIEW/);
 await assert.rejects(readGeneration3ContinuationRenewalReview(),/RENEWAL_DEFAULT_OFF/);
 await assert.rejects(readGeneration3ContinuationRenewalReview(cfg),/RENEWAL_DEFAULT_OFF/);
});

test('recovery requires a separately approved release scope; structural lookalike cannot authenticate',async()=>{
 const {generation3ContinuationRenewalStatement,G3_TRANSPORT_RECOVERY_BASE,G3_TRANSPORT_RECOVERY_SCOPE,
  requireAuthenticatedGeneration3TransportRecovery}=await import('./b00106-generation3-continuation-review.mjs');
 const release={prNumber:577,candidateSha:'a'.repeat(40),mergeSha:'b'.repeat(40),baseSha:G3_TRANSPORT_RECOVERY_BASE},
  deadline='2026-12-23T22:00:00.000Z';
 const statement=generation3ContinuationRenewalStatement({release,deadline});
 assert.deepEqual(statement.transportRecovery,G3_TRANSPORT_RECOVERY_SCOPE);
 const forward={...release,prNumber:582,baseSha:'f52de22839e7a400b0083b05486c42f342602746'};
 assert.deepEqual(generation3ContinuationRenewalStatement({release:forward,deadline}),{...statement,reviewedReleasePr:582});
 for(const baseSha of [G3_TRANSPORT_RECOVERY_BASE,'885bc464e850de11280624c7b61c61d205c0b1fb'])
  assert.throws(()=>generation3ContinuationRenewalStatement({release:{...forward,baseSha},deadline}),/RENEWAL_STATEMENT/);
 assert.equal(statement.maxAdditionalReservations,0);assert.equal(statement.maxNoEffectContinuations,1);
 assert.throws(()=>generation3ContinuationRenewalStatement({release:{...release,prNumber:575},deadline}),/RENEWAL_STATEMENT/);
 assert.throws(()=>generation3ContinuationRenewalStatement({release:{...release,baseSha:'9816e9d72b9813dc452719fbd2d628a772f7415e'},deadline}),/RENEWAL_STATEMENT/);
 assert.throws(()=>requireAuthenticatedGeneration3TransportRecovery({githubReadAuthenticated:true,renewal:{statement,githubReadAuthenticated:true}},Date.parse('2026-12-23T21:00:00Z')),/TRANSPORT_RECOVERY_AUTHENTICATED_REQUIRED/);
 const {reconcileGeneration3TransportLocked}=await import('../../../../scripts/dev/b00106-generation3-continuation-coordinator.mjs');
 await assert.rejects(reconcileGeneration3TransportLocked({review:{githubReadAuthenticated:true,renewal:{statement}}}),/TRANSPORT_RECOVERY_AUTHENTICATED_REQUIRED/);
});
