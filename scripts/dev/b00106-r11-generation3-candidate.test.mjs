import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCandidateProjection,candidateGenerationIdentity,r11CandidateScope} from './b00106-r11-generation3-candidate.mjs';
const s=r11CandidateScope();
const h='f'.repeat(64);
function fixture(){return {environment:s.environment,projectRef:s.projectRef,parentId:s.parentId,archivedId:s.historicalArchivedId,r11Id:s.r11Id,nextId:s.nextId,
 parentStatus:'BLOCKED',archivedStatus:'FAILED',r11Status:'RUNNING',batchB006:'PENDING',batchB007:'PENDING',eventCount:2,activeSessions:0,nextCollisionCount:0,
 callbackAbsent:true,resultAbsent:true,leaseExpiresAt:s.leaseExpiresAt,observedAt:'2026-12-22T12:30:00.000Z',
 reservationReceiptId:s.reservationReceiptId,reservationSha256:s.reservationSha256,refreshProofSha256:s.refreshProofSha256,consentPr:s.consentPr,
 consumed:true,consumptionCount:1,initialClaimCount:1,claimReceiptId:'11111111-1111-4111-8111-111111111111',r11RowSha256:h,r11EventsSha256:h,parentHistorySha256:h,
 archivedHistorySha256:h,leaseFenceSha256:h,ledgerRowSha256:h,predecessorAcceptanceSha256:h,
 nativeFiles:s.nativeFiles,absentFiles:s.absentFiles,nativeOutcome:s.nativeOutcome,commandExecuted:false,dellObservedAt:s.dellObservedAt,
 holdMergeSha:s.holdMergeSha,flagsOff:9,globalWorkers:false,productionChanges:false};}
test('structural plan yields distinct identity without any authority',()=>{
 const p=inspectCandidateProjection(fixture()),n=candidateGenerationIdentity(p);
 assert.notEqual(n.jobId,s.r11Id);assert.notEqual(n.jobId,s.historicalArchivedId);
 assert.equal(n.priorConsentReusable,false);assert.equal(n.newConsentRequired,true);
 for(const x of [p,n])for(const k of ['grantsClaim','grantsExecution','grantsResult','grantsAck','liveApplyAllowed'])assert.equal(x[k],false);
});
test('reject active lease, replay, result, session, extra event or collision',()=>{
 for(const patch of [{observedAt:s.leaseExpiresAt},{r11Status:'FAILED'},{resultAbsent:false},{callbackAbsent:false},{activeSessions:1},{eventCount:3},{nextCollisionCount:1},{initialClaimCount:2},{consumptionCount:2}])
 assert.throws(()=>inspectCandidateProjection({...fixture(),...patch}),/B00106_R11_GENERATION3_/);
});
test('reject changed ledger, native bytes, QA artifact or consent identity',()=>{
 for(const patch of [{refreshProofSha256:h},{reservationReceiptId:'11111111-1111-4111-8111-111111111111'},{consentPr:540},{nativeFiles:{}},{absentFiles:[]},{commandExecuted:true},{ledgerRowSha256:'not-hash'},{nativeOutcome:'PASS'}])
 assert.throws(()=>inspectCandidateProjection({...fixture(),...patch}),/B00106_R11_GENERATION3_/);
});
test('reject wrong project, old/new identity alias, active flags, and escalation',()=>{
 for(const patch of [{environment:'PROD'},{nextId:s.r11Id},{globalWorkers:true},{productionChanges:true},{flagsOff:8},{batchB007:'PASS'}])
 assert.throws(()=>inspectCandidateProjection({...fixture(),...patch}),/B00106_R11_GENERATION3_/);
 const p=inspectCandidateProjection(fixture());
 for(const patch of [{grantsClaim:true},{liveApplyAllowed:true},{authenticatedEvidence:true},{r11Id:s.parentId}])
 assert.throws(()=>candidateGenerationIdentity({...p,...patch}),/B00106_R11_GENERATION3_/);
});
