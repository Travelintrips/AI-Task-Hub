import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {G3_REVIEWED_FORWARD_SOURCE as p,inspectGeneration3ForwardSource,generation3ContinuationNamespace} from '../../artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs';
const worker='scripts/dev/b00106-openai-solution-worker.mjs';
function source(){
 const manifest={kind:'B00106_SOURCE_MANIFEST',sourceCommit:p.historicalHead,files:Object.entries(p.reservedHashes).map(([path,sha256])=>({path,sha256}))};
 const originalFiles={...p.reservedHashes,...p.dependencyHashes},correctedFiles={...originalFiles,[worker]:p.correctedWrapperSha256};
 return {reservationSha256:G3_REPAIR.reservationSha256,receiptId:G3_REPAIR.receiptId,manifest,manifestSha256:evidenceHash(canonicalJson(manifest)+'\n'),originalFiles,correctedFiles};
}
test('forward wrapper reference keeps reviewed historical manifest unchanged',()=>{
 const input=source(),before=structuredClone(input),v=inspectGeneration3ForwardSource(input);
 assert.deepEqual(input,before);assert.equal(v.sourceCommit,G3_REPAIR.priorHead);assert.equal(v.correctedReviewPr,573);
 assert.notEqual(v.originalRoot,v.correctedReferenceRoot);
 for(const k of ['grantsReservation','grantsClaim','grantsExecution','grantsAck','independentOriginAuthenticated'])assert.equal(v[k],false);
 assert.equal(v.manifestSha256,'7af229d68ec0fd8a563bf88186fc84cb4609eb85b279fbbe42a0ccebafb8c65d');
});
test('forward source rejects replacement of any reserved or corrected file and wrong reservation',()=>{
 for(const field of ['originalFiles','correctedFiles'])for(const path of Object.keys(source()[field])){
  const v=source();v[field][path]='f'.repeat(64);assert.throws(()=>inspectGeneration3ForwardSource(v),/EXACT_SOURCE_PAIR/);
 }
 for(const patch of [{receiptId:randomUUID()},{reservationSha256:'a'.repeat(64)},{manifestSha256:'b'.repeat(64)}])assert.throws(()=>inspectGeneration3ForwardSource({...source(),...patch}),/EXACT_SOURCE_PAIR/);
 const wrong=source();wrong.manifest.sourceCommit=p.head;wrong.manifestSha256=evidenceHash(canonicalJson(wrong.manifest)+'\n');assert.throws(()=>inspectGeneration3ForwardSource(wrong),/EXACT_SOURCE_PAIR/);
});
test('continuation namespace is deterministic, distinct from original native attempt and non-authorizing',()=>{
 const v={reservationSha256:G3_REPAIR.reservationSha256,receiptId:G3_REPAIR.receiptId,oldClaimReceiptId:randomUUID(),newClaimReceiptId:randomUUID(),
  oldLeaseFenceHash:'a'.repeat(64),newLeaseFenceHash:'b'.repeat(64),noEffectReceiptSha256:'c'.repeat(64)};
 const n=generation3ContinuationNamespace(v);assert.deepEqual(generation3ContinuationNamespace(v),n);
 assert.notEqual(n.sessionKey,n.oldSessionKey);
 assert.equal(new Set(Object.values(n.filePaths)).size,5);
 for(const path of Object.values(n.filePaths))assert.match(path,/\\initial-continuation-/);
 assert.equal(n.grantsExecution,false);assert.equal(n.grantsClaim,false);
 assert.notEqual(generation3ContinuationNamespace({...v,newClaimReceiptId:randomUUID()}).sessionKey,n.sessionKey);
 for(const patch of [{newClaimReceiptId:v.oldClaimReceiptId},{newLeaseFenceHash:v.oldLeaseFenceHash},{noEffectReceiptSha256:'unknown'},{receiptId:randomUUID()}])
  assert.throws(()=>generation3ContinuationNamespace({...v,...patch}),/EXACT_CONTINUATION_IDENTITY/);
});

import {inspectGeneration3ForwardCheckoutBinding} from './b00106-generation3-forward-source-readonly.mjs';

test('reviewed corrected checkout is separate from the immutable historical native manifest',()=>{
 const f=source(),forwardBinding=inspectGeneration3ForwardSource(f),files=f.correctedFiles;
 const review={kind:'B00106_G3_CONTINUATION_REVIEW_BINDING_ONLY',githubReadAuthenticated:true,
 candidateSha:'a'.repeat(40),mergeSha:'b'.repeat(40),grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const v={review,head:review.candidateSha,clean:true,currentFiles:files,candidateFiles:files,mergedFiles:files,forwardBinding};
 const b=inspectGeneration3ForwardCheckoutBinding(v);
 assert.equal(b.sourceCommit,p.historicalHead);assert.equal(b.historicalManifestSha256,f.manifestSha256);assert.equal(b.grantsExecution,false);
 for(const change of [{clean:false},{head:p.head},{review:{...review,githubReadAuthenticated:false}},
 {currentFiles:f.originalFiles},{candidateFiles:{...files,[worker]:'f'.repeat(64)}},{mergedFiles:{...files,[worker]:'f'.repeat(64)}},
 {forwardBinding:{...forwardBinding,sourcePairSha256:'f'.repeat(64)}}])
  assert.throws(()=>inspectGeneration3ForwardCheckoutBinding({...v,...change}),/FORWARD_CHECKOUT_BINDING/);
});

test('renewal selects exact new reviewed checkout while keeping original source manifest immutable',async()=>{
 const {generation3ContinuationRenewalStatement}=await import('../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs');
 const {G3_REPAIR}=await import('../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs');
 const clock=Date.parse('2026-12-23T15:00:00.000Z'),iso=n=>new Date(n).toISOString();
 const release={prNumber:575,candidateSha:'c'.repeat(40),mergeSha:'d'.repeat(40),baseSha:'9816e9d72b9813dc452719fbd2d628a772f7415e'};
 const statement=generation3ContinuationRenewalStatement({release,deadline:iso(clock+3600000)});
 const core={kind:'B00106_G3_CONTINUATION_RENEWAL_REVIEW_BINDING_ONLY',statement,prNumber:576,approvalHead:'e'.repeat(40),reviewId:'5',reviewedAt:iso(clock-1000),artifactSha256:evidenceHash(canonicalJson(statement)+'\n')};
 const ng={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
 const review={kind:'B00106_G3_CONTINUATION_REVIEW_BINDING_ONLY',githubReadAuthenticated:true,candidateSha:'9d2e56791cd4286fe483b491f9ebae2f3ad3e084',mergeSha:release.baseSha,deadline:G3_REPAIR.deadline,...ng,
 renewal:{...core,proofSha256:evidenceHash(core),githubReadAuthenticated:true,...ng}};
 const f=source(),forwardBinding=inspectGeneration3ForwardSource(f),files=f.correctedFiles;
 const v={review,head:release.candidateSha,clean:true,currentFiles:files,candidateFiles:files,mergedFiles:files,forwardBinding,now:clock};
 const b=inspectGeneration3ForwardCheckoutBinding(v);
 assert.equal(b.candidateSha,release.candidateSha);assert.equal(b.mergeSha,release.mergeSha);
 assert.equal(b.historicalContinuationMergeSha,release.baseSha);assert.equal(b.historicalManifestSha256,f.manifestSha256);
 assert.equal(b.grantsExecution,false);
 for(const change of [{head:review.candidateSha},{now:clock+3600000},{mergedFiles:f.originalFiles},{review:{...review,renewal:{...review.renewal,proofSha256:'0'.repeat(64)}}}])
  assert.throws(()=>inspectGeneration3ForwardCheckoutBinding({...v,...change}));
});
