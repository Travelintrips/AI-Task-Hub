import test from 'node:test';
import assert from 'node:assert/strict';
import {G3_R11_DISPOSITION_PIN,buildGeneration3ReservationManifest,buildGeneration3ConsentArtifact} from './b00106-generation3-reservation-manifest.mjs';
import {generation3Identity} from './b00106-generation3-identity.mjs';
import {B006_RECLAIM_CALLBACK} from './b00106-noeffect-reclaim.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
import {buildGeneration3AtomicParameters} from './b00106-generation3-atomic-reservation.mjs';
import {CLICK_KIND} from './b00106-generation3-click-review.mjs';
const i=generation3Identity(),h='a'.repeat(64),now=Date.parse('2026-12-22T15:00:00.000Z'),iso=t=>new Date(t).toISOString();
const ng={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const review={prNumber:560,candidateSha:'1'.repeat(40),mergeSha:'2'.repeat(40),reviewEvidenceSha256:h};
const config={releaseId:'g3-test',model:'qa-model',node:'C:\\qa\\node.exe',provider:'openai',sourceCommit:review.candidateSha};
const settings={review:{prNumber:560,candidateSha:review.candidateSha,expectedMergeSha:review.mergeSha},consent:{deployedSha:'3'.repeat(40),consentBaseSha:'4'.repeat(40),deadline:iso(now+3600000)}};
function specimen(){
 const projection={kind:'B00106_GENERATION3_DISPOSITION_DB_PROJECTION_V1',environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',generation:3,
 parentId:i.parentBridgeId,priorId:i.archivedSuccessorId,nextId:i.bridgeJobId,...G3_R11_DISPOSITION_PIN,priorStatus:'FAILED',priorEventCount:3,priorSessionCount:0,
 priorApprovalPr:549,priorConsumptionCount:1,nextLedgerRowCount:0,nextCollisionCount:0,nextReservationEventCount:0,nextSessionCount:0,parentStatus:'BLOCKED',
 batchB006:'PENDING',batchB007:'PENDING',callbackAbsent:true,resultVerifiedAbsent:true,leaseExpiresAt:'2026-12-22T12:16:17.265Z',observedAt:iso(now-100),...ng};
 const parentFacts={id:i.parentBridgeId,batchStatus:'PENDING',bridgeStatus:'BLOCKED',source:'OPENCLAW',externalId:'batch:'+i.batchId+':job:'+i.jobKey,owner:'gpt02-dev',
 expectedCallbackId:B006_RECLAIM_CALLBACK,hasCallback:false,hasResult:false,leaseExpired:true,eventCount:13,claimCount:3,terminalCount:0,activeSessions:0,
 outboxStatus:'DELIVERED',parentRowSha256:h,historySha256:projection.parentHistorySha256,oldFenceSha256:'b'.repeat(64)};
 const custody={kind:'B00106_G3_RECOVERY_CUSTODY_READBACK_V1',exclusionSha256:'c'.repeat(64),currentObservationSha256:h,
 observedAt:iso(now-1000),expiresAt:iso(now-1000+900000),...ng};
 return {projection,parentFacts,custody,config:{...config},review:{...review},now};
}
test('manifest and consent proposal are deterministic, bound to reviewed configuration and actual disposition, no grant',()=>{
 const a=specimen(),p=buildGeneration3ReservationManifest(a);
 assert.equal(p.authorityAuthenticated,false);assert.equal(p.grantsReservation,false);assert.equal(p.manifest.configSha256,evidenceHash(config));
 const refreshed=specimen();Object.assign(refreshed.custody,{currentObservationSha256:'d'.repeat(64),observedAt:iso(now-500),expiresAt:iso(now-500+900000)});
 assert.equal(buildGeneration3ReservationManifest(refreshed).manifestSha256,p.manifestSha256);
 const statement=buildGeneration3ConsentArtifact({proposal:p,settings,now});
 assert.equal(statement.kind,CLICK_KIND);assert.equal(statement.manifestSha256,p.manifestSha256);assert.equal(statement.priorDispositionEventId,G3_R11_DISPOSITION_PIN.dispositionEventId);
 const checkpoint={...a.projection,kind:'B00106_GENERATION3_DISPOSITION_READBACK_V3',globalWorkers:false,productionChanges:false,
 manifestSha256:p.manifestSha256,exclusionSha256:p.manifest.exclusionSha256,reviewEvidenceSha256:review.reviewEvidenceSha256,mergeSha:review.mergeSha,
 parentRowSha256:p.manifest.parentRowSha256,parentFenceSha256:p.manifest.parentFenceSha256,configSha256:p.manifest.configSha256};
 const proof={kind:CLICK_KIND,proofSha256:h,approvalHead:'5'.repeat(40),prNumber:561,ownerId:343134351,reviewId:'561',reviewedAt:iso(now-500)};
 const params=buildGeneration3AtomicParameters({statement,proof,checkpoint,manifest:p.manifest,now});
 assert.equal(params.payload.configSha256,evidenceHash(config));assert.equal(params.payload.archivedJobSha256,G3_R11_DISPOSITION_PIN.archivedJobSha256);
 assert.equal(params.liveApplyAllowed,false);
 for(const k of ['archivedJobSha256','parentRowSha256','parentFenceSha256','configSha256'])assert.throws(()=>buildGeneration3AtomicParameters({statement,proof,checkpoint:{...checkpoint,[k]:'f'.repeat(64)},manifest:p.manifest,now}));
});
test('manifest denies historical R11 drift, collisions, old consent, stale custody, incorrect config and new authority',()=>{
 for(const change of [x=>x.projection.priorApprovalPr=548,x=>x.projection.nextLedgerRowCount=1,x=>x.projection.dispositionSha256=h,
 x=>x.projection.archivedJobSha256=h,x=>x.projection.observedAt=iso(now-5001),x=>x.parentFacts.batchStatus='PASS',
 x=>x.custody.expiresAt=iso(now),x=>x.custody.grantsClaim=true,x=>x.config.sourceCommit='f'.repeat(40),x=>x.review.prNumber=555]){
  const x=specimen();change(x);assert.throws(()=>buildGeneration3ReservationManifest(x));
 }
 const p=buildGeneration3ReservationManifest(specimen());
 assert.throws(()=>buildGeneration3ConsentArtifact({proposal:{...p,authorityAuthenticated:true},settings,now}));
 assert.throws(()=>buildGeneration3ConsentArtifact({proposal:p,settings:{...settings,consent:{...settings.consent,deadline:iso(now+14400001)}},now}));
});

test('root reservation checkpoint recomputes manifest and rejects changed independent evidence',async()=>{
 const {inspectGeneration3ReservationCheckpoint}=await import('./b00106-generation3-reservation-checkpoint.mjs');
 const a=specimen();a.projection.scopePolicyVerified=true;Object.assign(a.custody,{rootCustodyVerified:true,structuralOnly:false});
 const p={kind:'B00106_G3_RESERVATION_CHECKPOINT_V1',projection:a.projection,parentFacts:a.parentFacts,custody:a.custody,
 proposal:buildGeneration3ReservationManifest(a),independentDbAuthenticated:true,databaseFenceVerified:true,reviewVerified:true,...ng};
 const inspect=x=>inspectGeneration3ReservationCheckpoint(x,settings,config,h,now);
 const v=inspect(p);assert.equal(v.statement.manifestSha256,p.proposal.manifestSha256);assert.equal(v.grantsReservation,false);
 for(const mutate of [x=>x.independentDbAuthenticated=false,x=>x.projection.scopePolicyVerified=false,x=>x.custody.rootCustodyVerified=false,
 x=>x.parentFacts.oldFenceSha256='f'.repeat(64),x=>x.proposal.manifestSha256='f'.repeat(64),x=>x.projection.nextSessionCount=1,x=>x.grantsReservation=true]){
  const x=structuredClone(p);mutate(x);assert.throws(()=>inspect(x));
 }
});

test('writer candidate rejects caller authority and changed locked manifest or predecessor without connecting',async()=>{
 const {assertGeneration3LockedReservation,reserveGeneration3Once}=await import('./b00106-generation3-reservation-writer.mjs');
 await assert.rejects(()=>reserveGeneration3Once({client:{query(){throw Error('must not query')}}}),/CALLER_AUTHORITY/);
 const a=specimen(),p=buildGeneration3ReservationManifest(a),statement=buildGeneration3ConsentArtifact({proposal:p,settings,now});
 const state={proposal:p,statement},pred={originalPredecessorProofMatched:true,acceptanceSha256:p.manifest.predecessorAcceptanceSha256};
 assert.equal(assertGeneration3LockedReservation(state,state,a.parentFacts,pred),true);
 for(const change of [x=>x.proposal.manifestSha256='f'.repeat(64),x=>x.statement.deadline=iso(now+2000)]){
  const changed=structuredClone(state);change(changed);assert.throws(()=>assertGeneration3LockedReservation(state,changed,a.parentFacts,pred));
 }
 assert.throws(()=>assertGeneration3LockedReservation(state,state,{...a.parentFacts,oldFenceSha256:'f'.repeat(64)},pred));
 assert.throws(()=>assertGeneration3LockedReservation(state,state,a.parentFacts,{...pred,originalPredecessorProofMatched:false}));
});
