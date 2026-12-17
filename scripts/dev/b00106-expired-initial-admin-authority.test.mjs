import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {ACTUAL_SCOPE_SHA,inspectExpiredInitialAdminAuthority,verifyExpiredInitialScopeBinding,requireExpiredInitialAdminOffGates} from './b00106-expired-initial-admin-authority.mjs';
import {verifyExpiredInitialReviewedSource} from './b00106-expired-initial-reviewed-source.mjs';
import {runExpiredInitialAdmin,requireExactAdminAppend,runDeterministicArchivalReview} from './b00106-expired-initial-reconcile.mjs';
import {requireDeterministicReviewGates,buildDeterministicComparisonReport} from './b00106-deterministic-review-report.mjs';

const scope=JSON.parse(await readFile(new URL('../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url),'utf8'));
const now=Date.parse('2026-12-14T16:12:00.000Z');
const off={grantsClaim:false,grantsExecution:false,grantsAck:false};
const gates={NODE_ENV:'development',APP_ENV:'development',B00106_EXPIRED_INITIAL_ADMIN_ENABLED:'true',
 AI_TASK_DEV_B00106_EXECUTE:'false',AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',
 B00106_SUCCESSOR_COORDINATOR_ENABLED:'false',B00106_SUCCESSOR_RECEIVER_EXECUTE:'false',AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:'false'};
function input(){
 // Deliberately synthetic approval/origin/review inputs, never actual
 // root authority files or independently authenticated Owner receipts.
 const p=structuredClone(scope);
 const sourceManifest={kind:'B00106_EXPIRED_INITIAL_REVIEWED_SOURCE',reviewHead:'1'.repeat(40),reviewMerge:'2'.repeat(40),treeSha:'3'.repeat(40)};
 const origin={kind:'B00106_EXPIRED_INITIAL_ADMIN_ORIGIN',version:1,environment:'CST-DEV',scopeSha256:ACTUAL_SCOPE_SHA,successorId:p.successorId,
  host:'DELL',captureMethod:'INDEPENDENT_ADMINISTRATIVE_DELL_READBACK_V1',observationId:'synthetic-review-origin-only',observedAt:'2026-12-14T16:09:00.000Z',
  initialArchiveFileSha256:p.initialArchiveFileSha256,coordinatorJournalFileSha256:p.coordinatorJournalFileSha256,initialFilesSha256:structuredClone(p.initialFilesSha256),
  relatedProcessCount:0,repairArtifactCount:0,subdirectoryCount:0,...off};
 const approval={kind:'B00106_EXPIRED_INITIAL_ADMIN_APPROVAL',version:1,environment:'CST-DEV',scopeSha256:ACTUAL_SCOPE_SHA,
  decision:'RECONCILE_EXPIRED_INITIAL_ONLY',ownerDecisionRef:'synthetic-owner-decision-only',issuedAt:'2026-12-14T16:10:00.000Z',expiresAt:'2026-12-14T16:20:00.000Z',
  reviewPr:445,reviewHead:sourceManifest.reviewHead,reviewMerge:sourceManifest.reviewMerge,originReceiptSha256:evidenceHash(origin),sourceManifestSha256:evidenceHash(sourceManifest),...off};
 return {scope:p,approval,origin,sourceManifest,rootPlan:{successorId:p.successorId,candidateSha:p.originalCandidateSha,mergeSha:p.originalMergeSha,configSha256:p.originalConfigSha256,exclusionSha256:p.originalExclusionSha256},
  planFileSha256:p.protectedPlanFileSha256,journalFileSha256:p.coordinatorJournalFileSha256,archiveFileSha256:p.initialArchiveFileSha256,now};
}
function binding(a){
 const p=a.scope;
 return {authority:a,snapshot:{j:{id:p.successorId,status:'RUNNING'},dbJobSha256:p.expectedJobSha256,dbFirstTwoEventsSha256:p.expectedEventsSha256,
  events:[{id:p.reservationId,payload:{authorizationManifestSha256:p.originalAuthorizationManifestSha256,candidateSha:p.originalCandidateSha,exclusionSha256:p.originalExclusionSha256}},
   {id:p.originalClaimId,payload:{confirmationRecordSha256:p.originalConfirmationRecordSha256,reservationSha256:p.originalReservationSha256}}]},
  assessment:{successorId:p.successorId,claimReceiptId:p.originalClaimId,reservationReceiptId:p.reservationId,reservationSha256:p.originalReservationSha256,
   leaseFenceHash:p.oldLeaseFenceSha256,originalLeaseExpiresAt:p.oldLeaseExpiresAt,bundleSha256:p.initialBundleSha256,intentHash:p.failureIntentSha256,
   failedRequestAt:p.failedRequestAt,failedRequestError:p.failedRequestError,observedFailureExit:65,observedAt:new Date(now).toISOString()}};
}
test('exact actual scope is a digest, not authority; synthetic administrative bindings validate without granting execution',()=>{
 assert.equal(evidenceHash(scope),ACTUAL_SCOPE_SHA);
 const a=inspectExpiredInitialAdminAuthority(input());
 assert.equal(a.scopeSha256,ACTUAL_SCOPE_SHA);
 assert.equal(a.grantsClaim,false);assert.equal(a.grantsExecution,false);assert.equal(a.grantsAck,false);
 assert.equal(verifyExpiredInitialScopeBinding(binding(a)),true);
});
test('explicit development gate and all five flags OFF; fixture and other environments denied',()=>{
 assert.doesNotThrow(()=>requireExpiredInitialAdminOffGates(gates));
 for(const [k,v] of Object.entries(gates))assert.throws(()=>requireExpiredInitialAdminOffGates({...gates,[k]:v==='false'?'true':'wrong'}),/EXPLICIT_DEV_ADMIN_AND_WORKERS_OFF_REQUIRED/);
 for(const k of ['NODE_TEST_CONTEXT','B00106_INITIAL_RECONCILE_FIXTURE','B00106_SUCCESSOR_DISPOSABLE_REGISTRY'])
  assert.throws(()=>requireExpiredInitialAdminOffGates({...gates,[k]:'true'}));
 assert.throws(()=>requireExpiredInitialAdminOffGates({}));
});
test('changed scope, plan, archive, source manifest and missing administrative approval are rejected',()=>{
 for(const change of [x=>{x.scope.proposedMutation.createClaim=true},x=>{x.scope.expectedEventCount=3},x=>{x.scope.environment='PROD'},
  x=>{x.rootPlan.configSha256='0'.repeat(64)},x=>{x.archiveFileSha256='0'.repeat(64)},x=>{x.journalFileSha256='0'.repeat(64)},
  x=>{x.planFileSha256='0'.repeat(64)},x=>{delete x.approval},x=>{x.approval.reviewPr=438},
  x=>{x.approval.reviewHead=scope.originalCandidateSha},x=>{x.approval.grantsExecution=true},x=>{x.sourceManifest.treeSha='0'.repeat(40)}]){
  const x=input();change(x);assert.throws(()=>inspectExpiredInitialAdminAuthority(x),/B00106_EXPIRED_INITIAL_ADMIN_/);
 }
});
test('root origin receipt must bind all eight files and be bounded; replay of old or overlong authorization denied',()=>{
 for(const change of [x=>{delete x.origin},x=>{x.origin.relatedProcessCount=1},x=>{x.origin.repairArtifactCount=1},
  x=>{x.origin.initialFilesSha256['attempt1.json']='0'.repeat(64)},x=>{x.origin.captureMethod='SELF_ASSERTED'},
  x=>{x.approval.originReceiptSha256='0'.repeat(64)},x=>{x.now=Date.parse(x.approval.expiresAt)},
  x=>{x.approval.expiresAt='2026-12-14T17:00:00.000Z'},x=>{x.approval.issuedAt='2026-12-14T16:13:00.000Z'},
  x=>{x.origin.observedAt='2026-12-14T15:00:00.000Z';x.approval.originReceiptSha256=evidenceHash(x.origin)}]){
  const x=input();change(x);assert.throws(()=>inspectExpiredInitialAdminAuthority(x),/B00106_EXPIRED_INITIAL_ADMIN_/);
 }
});
test('DB row, original events, V4 confirmation, old lease and fresh observation must match the exact scope',()=>{
 const a=inspectExpiredInitialAdminAuthority(input());
 for(const change of [x=>{x.snapshot.dbJobSha256='0'.repeat(64)},x=>{x.snapshot.dbFirstTwoEventsSha256='0'.repeat(64)},
  x=>{x.snapshot.events.push({})},x=>{x.snapshot.events[1].payload.confirmationRecordSha256='0'.repeat(64)},
  x=>{x.assessment.originalLeaseExpiresAt='2026-12-14T16:00:00.000Z'},x=>{x.assessment.intentHash='0'.repeat(64)},
  x=>{x.assessment.observedAt=a.approval.expiresAt},x=>{x.assessment.observedAt='2026-12-14T16:09:59.000Z'}]){
  const x=binding(a);change(x);assert.throws(()=>verifyExpiredInitialScopeBinding(x),/FRESH_EXACT_SCOPE_BINDING_REQUIRED/);
 }
});
test('administrative entrypoints refuse test context, unknown mode and missing live gates before DB or file access',async()=>{
 await assert.rejects(runExpiredInitialAdmin('preflight'),/EXPLICIT_DEV_ADMIN_AND_WORKERS_OFF_REQUIRED/);
 await assert.rejects(runExpiredInitialAdmin('apply'),/ADMIN_APPLY_DEFAULT_OFF|EXPLICIT_DEV_ADMIN_AND_WORKERS_OFF_REQUIRED/);
 await assert.rejects(runExpiredInitialAdmin('reset'),/EXACT_ADMIN_MODE_REQUIRED/);
});
test('review source manifest mismatches fail before Git or DB access',async()=>{
 const x=input();
 await assert.rejects(verifyExpiredInitialReviewedSource({sourceManifest:{...x.sourceManifest,reviewHead:'0'.repeat(40)},approval:x.approval,sourceRoot:'/missing'}),/EXACT_MANIFEST_REQUIRED/);
});
test('root-only actual Git checkout verifies every tracked byte and rejects modified or hidden tracked source',async t=>{
 if(process.platform!=='linux'||process.getuid()!==0)return t.skip('root staging verifier exercised on isolated VPS');
 const root=await mkdtemp(join(tmpdir(),'b00106-reviewed-tree-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','ignore']}).toString().trim();
 git('init','-q');git('config','user.name','Disposable QA');git('config','user.email','fixture@example.invalid');
 await writeFile(join(root,'source.mjs'),'export const x=1;\n');
 git('add','source.mjs');git('commit','-qm','fixture');
 const reviewHead=git('rev-parse','HEAD'),treeSha=git('rev-parse','HEAD^{tree}');
 git('commit','--allow-empty','-qm','merge fixture');const reviewMerge=git('rev-parse','HEAD');git('checkout','-q','--detach',reviewHead);
 const sourceManifest={kind:'B00106_EXPIRED_INITIAL_REVIEWED_SOURCE',reviewHead,reviewMerge,treeSha};
 const a={reviewHead,reviewMerge,sourceManifestSha256:evidenceHash(sourceManifest)};
 const args={sourceManifest,approval:a,sourceRoot:root};
 assert.equal((await verifyExpiredInitialReviewedSource(args)).head,reviewHead);
 git('update-index','--assume-unchanged','source.mjs');
 await writeFile(join(root,'source.mjs'),'export const x=2;\n');
 await assert.rejects(verifyExpiredInitialReviewedSource(args),/REVIEWED_TREE_MISMATCH|TRACKED_SOURCE_BYTES_CHANGED/);
 git('update-index','--no-assume-unchanged','source.mjs');await writeFile(join(root,'source.mjs'),'export const x=1;\n');
 await writeFile(join(root,'untracked.mjs'),'untracked');
 await assert.rejects(verifyExpiredInitialReviewedSource(args),/REVIEWED_TREE_MISMATCH/);
});

test('administrative readback requires exactly three events and the full committed payload',()=>{
 const payload={receipt:{grantsAck:false,scopeSha256:'a'.repeat(64)},proof:{proofHash:'b'.repeat(64)}};
 const result={receiptId:'third',expectedPayloadHash:evidenceHash(payload)};
 const rows=[{id:'first'},{id:'second'},{id:'third',payload}];
 assert.doesNotThrow(()=>requireExactAdminAppend(rows,result));
 for(const mutate of [
  a=>a.push({id:'fourth'}),a=>a.pop(),a=>a[2].id='changed',
  a=>a[2].payload.receipt.grantsAck=true,a=>a[2].payload.proof.proofHash='c'.repeat(64),
  a=>a[2].payload.extra=true,a=>delete a[2].payload.proof
 ]){
  const changed=structuredClone(rows);mutate(changed);
  assert.throws(()=>requireExactAdminAppend(changed,result),/ADMIN_APPEND_READBACK_CHANGED/);
 }
 assert.throws(()=>requireExactAdminAppend(rows,{receiptId:'third'}),/ADMIN_APPEND_READBACK_CHANGED/);
});

test('deterministic factual comparison preserves legacy gate and produces no execution authority',()=>{
 const a=inspectExpiredInitialAdminAuthority(input()),b=binding(a);
 const value={scope:a.scope,snapshot:{...b.snapshot,observedAt:b.assessment.observedAt},assessment:b.assessment,
 sourceCommit:'f'.repeat(40),planFileSha256:scope.protectedPlanFileSha256,journalFileSha256:scope.coordinatorJournalFileSha256,
 archiveFileSha256:scope.initialArchiveFileSha256,now};
 const result=buildDeterministicComparisonReport(value);
 assert.equal(result.report.evidenceMatches,true);assert.equal(result.report.decision,'HOLD');
 assert.equal(result.reportSha256,evidenceHash(result.report));
 assert.deepEqual(result,buildDeterministicComparisonReport(value));
 for(const k of ['independentExaminerAuthenticated','nativeOriginAuthenticated','ownerDecisionAuthorized','liveApplyAuthorized','grantsClaim','grantsExecution','grantsResult','grantsAck'])assert.equal(result.report[k],false);
 for(const mutate of [
  x=>x.snapshot.dbJobSha256='0'.repeat(64),x=>x.snapshot.events.push({}),x=>x.assessment.intentHash='0'.repeat(64),
  x=>x.snapshot.events[1].payload.confirmationRecordSha256='0'.repeat(64),x=>x.sourceCommit='wrong',
  x=>x.archiveFileSha256='0'.repeat(64),x=>x.planFileSha256='0'.repeat(64),x=>x.journalFileSha256='0'.repeat(64),
  x=>x.now+=10001,x=>x.now-=1,x=>x.snapshot.observedAt='2026-12-14T16:00:00.000Z'
 ]){const x=structuredClone(value);mutate(x);assert.throws(()=>buildDeterministicComparisonReport(x),/B00106_/)}
});
test('deterministic review is default OFF, all execution and admin flags OFF, no fixture context',async()=>{
 const env={NODE_ENV:'development',APP_ENV:'development',B00106_DETERMINISTIC_REVIEW_ENABLED:'true',
 B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED:'true',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true',
 AI_TASK_DEV_B00106_WORKER_EXECUTE:'false',AI_TASK_DEV_B00106_EXECUTE:'false',AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',
 B00106_SUCCESSOR_COORDINATOR_ENABLED:'false',B00106_SUCCESSOR_RECEIVER_EXECUTE:'false',AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:'false'};
 assert.doesNotThrow(()=>requireDeterministicReviewGates(env));
 for(const [k,v] of Object.entries(env))assert.throws(()=>requireDeterministicReviewGates({...env,[k]:v==='false'?'true':'wrong'}),/EXPLICIT_READ_ONLY_DEV_GATES_REQUIRED/);
 for(const k of ['B00106_ARCHIVAL_ADMIN_ENABLED','B00106_ARCHIVAL_ADMIN_APPLY_ENABLED','B00106_EXPIRED_INITIAL_ADMIN_ENABLED','B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED','NODE_TEST_CONTEXT','B00106_INITIAL_RECONCILE_FIXTURE','B00106_SUCCESSOR_DISPOSABLE_REGISTRY','B00106_ARCHIVAL_DISPOSITION_FIXTURE','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED','B00106_LINUX_OS_FIXTURE_ENABLED'])assert.throws(()=>requireDeterministicReviewGates({...env,[k]:'true'}),/EXPLICIT_READ_ONLY_DEV_GATES_REQUIRED/);
 await assert.rejects(runDeterministicArchivalReview(),/EXPLICIT_READ_ONLY_DEV_GATES_REQUIRED/);
});
