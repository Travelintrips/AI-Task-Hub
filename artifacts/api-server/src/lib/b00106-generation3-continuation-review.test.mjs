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
