import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectRefreshManifestBinding,readRefreshConsumptionInTransaction} from './b00106-refresh-consumption.mjs';
import {requireAuthenticatedReplacementRefreshReview} from './b00106-replacement-refresh-review.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
import {inspectPersistedReplacementRefreshReservation} from './b00106-replacement-reservation.mjs';
import {replacementIdentity,REPLACEMENT_ACTION} from './b00106-replacement-generation.mjs';
const manifest={candidateSha:'a'.repeat(40),exclusionSha256:'b'.repeat(64),reviewEvidenceSha256:'c'.repeat(64),parentHistorySha256:'d'.repeat(64),archivedHistorySha256:'e'.repeat(64),predecessorAcceptanceSha256:'f'.repeat(64)};
const checkpoint={replacementAbsenceVerified:true,mergeSha:'0'.repeat(40)};
const statement={kind:'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1',intent:'AUTHORIZE_ONE_BLOCKED_REPLACEMENT_AND_ONE_RECOVERY_TO_FINAL_ACK',authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false,replacementJobId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',deployedSha:'9'.repeat(40),consentBaseSha:'8'.repeat(40),candidateSha:manifest.candidateSha,mergeSha:checkpoint.mergeSha,manifestSha256:evidenceHash(manifest),exclusionSha256:manifest.exclusionSha256,reviewEvidenceSha256:manifest.reviewEvidenceSha256,parentHistorySha256:manifest.parentHistorySha256,archiveHistorySha256:manifest.archivedHistorySha256,predecessorAcceptanceSha256:manifest.predecessorAcceptanceSha256,priorConfirmationRecordSha256:'1'.repeat(64)};
const current={manifest,checkpoint,manifestSha256:evidenceHash(manifest)};
test('exact refreshed manifest binds history without claim, execution or ACK authority',()=>{const p=inspectRefreshManifestBinding(statement,current);assert.equal(p.authorizationManifestSha256,statement.manifestSha256);assert.equal(p.grantsClaim,false);assert.equal(p.grantsExecution,false);assert.equal(p.grantsAck,false);assert.equal(p.authorizationScope,statement.authorizationScope);assert.equal(p.maxInitialClaims,1);assert.equal(p.maxRecoveryClaims,1);assert.equal(p.maxFinalAcks,1);assert.equal(p.globalWorkers,false);assert.equal(p.productionChanges,false);for(const k of ['deployedSha','consentBaseSha','candidateSha','mergeSha','manifestSha256','exclusionSha256','reviewEvidenceSha256','parentHistorySha256','archiveHistorySha256','predecessorAcceptanceSha256'])assert.throws(()=>inspectRefreshManifestBinding({...statement,[k]:'wrong'},current));assert.throws(()=>inspectRefreshManifestBinding(statement,{...current,checkpoint:{...checkpoint,replacementAbsenceVerified:false}}));for(const [k,v] of [['maxReservations',2],['maxInitialClaims',2],['maxRecoveryClaims',2],['maxFinalAcks',2],['globalWorkers',true],['productionChanges',true],['authorizationScope','UNBOUNDED']])assert.throws(()=>inspectRefreshManifestBinding({...statement,[k]:v},current));});
test('caller cannot mint authenticated review by setting booleans',()=>assert.throws(()=>requireAuthenticatedReplacementRefreshReview({statement,githubReadAuthenticated:true}),/AUTHENTICATED_REVIEW_REQUIRED/));

const identity=replacementIdentity();
const scope={authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
 maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,
 maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false};
const persistedManifest={kind:'B00106_REPLACEMENT_AUTHORIZATION_MANIFEST',version:1,...identity,action:REPLACEMENT_ACTION,
 archivedReceiptId:'11111111-1111-4111-8111-111111111111',candidateSha:'a'.repeat(40),
 archiveScopeSha256:'1'.repeat(64),archivedReceiptSha256:'2'.repeat(64),archivedJobSha256:'3'.repeat(64),
 archivedHistorySha256:'4'.repeat(64),originalEventsSha256:'5'.repeat(64),parentRowSha256:'6'.repeat(64),
 parentHistorySha256:'7'.repeat(64),parentFenceSha256:'8'.repeat(64),predecessorAcceptanceSha256:'9'.repeat(64),
 reviewEvidenceSha256:'b'.repeat(64),exclusionSha256:'c'.repeat(64)};
const persistedManifestSha256=evidenceHash(persistedManifest);
const eventId='22222222-2222-4222-8222-222222222222';
const event={id:eventId,eventId:identity.reservationEventId,kind:'B00106_SUCCESSOR_RESERVED',sender:'cst-dev-successor-producer',
 receivedAt:'2026-12-21T10:01:00.000Z',payload:{...persistedManifest,...identity,kind:'B00106_SUCCESSOR_RESERVED',version:2,
 scope:'CST-DEV-B00106-REPLACEMENT-REFRESH',refreshProofDomain:'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1',
 refreshProofSha256:'d'.repeat(64),refreshReviewedAt:'2026-12-21T10:00:00.000Z',refreshDeadline:'2026-12-21T10:20:00.000Z',
 refreshDeployedSha:'9'.repeat(40),refreshConsentBaseSha:'8'.repeat(40),refreshApprovalHead:'e'.repeat(40),refreshApprovalPr:507,refreshReviewId:1234,refreshOwnerId:343134351,mergeSha:'f'.repeat(40),
 authorizationManifestSha256:persistedManifestSha256,priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',
 ...scope,parentRowSha256:persistedManifest.parentRowSha256,historySha256:persistedManifest.parentHistorySha256,oldFenceSha256:persistedManifest.parentFenceSha256,
 grantsClaim:false,grantsExecution:false,grantsAck:false}};
const consumption={replacementId:identity.bridgeJobId,receiptId:eventId,proofSha256:event.payload.refreshProofSha256,
 manifestSha256:persistedManifestSha256,priorConfirmationRecordSha256:event.payload.priorConfirmationRecordSha256,candidateSha:persistedManifest.candidateSha,
 mergeSha:event.payload.mergeSha,approvalHead:event.payload.refreshApprovalHead,approvalPr:507,reviewId:1234,ownerId:343134351,
 reviewedAt:event.payload.refreshReviewedAt,deadline:event.payload.refreshDeadline,...scope,consumedAt:'2026-12-21T10:01:00.000Z',
 independentReadback:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
test('persisted V2 replacement requires exact one-time ledger and fixed one-job scope',()=>{
 const result=inspectPersistedReplacementRefreshReservation({manifest:persistedManifest,manifestSha256:persistedManifestSha256,event,refreshConsumption:consumption});
 assert.equal(result.receiptId,eventId);assert.equal(result.refreshConsumption.independentReadback,true);
 assert.equal(result.payload.maxReservations,1);assert.equal(result.payload.globalWorkers,false);
 assert.equal(result.grantsClaim,false);assert.equal(result.grantsExecution,false);assert.equal(result.grantsAck,false);
 assert.throws(()=>inspectPersistedReplacementRefreshReservation({manifest:persistedManifest,manifestSha256:persistedManifestSha256,event}));
 assert.throws(()=>inspectPersistedReplacementRefreshReservation({manifest:persistedManifest,manifestSha256:persistedManifestSha256,event,refreshConsumption:{...consumption,proofSha256:'0'.repeat(64)}}));
 assert.throws(()=>inspectPersistedReplacementRefreshReservation({manifest:persistedManifest,manifestSha256:persistedManifestSha256,event,refreshConsumption:{...consumption,maxRecoveryClaims:2}}));
 assert.throws(()=>inspectPersistedReplacementRefreshReservation({manifest:persistedManifest,manifestSha256:persistedManifestSha256,event,refreshConsumption:{...consumption,consumedAt:'2026-12-21T10:02:00.000Z'}}));
 assert.throws(()=>inspectPersistedReplacementRefreshReservation({manifest:persistedManifest,manifestSha256:persistedManifestSha256,event:{...event,payload:{...event.payload,globalWorkers:true}},refreshConsumption:consumption}));
});

test('independent ledger reader normalizes bigint and timestamp fields under read-only RLS',async()=>{
 const expected={receiptId:eventId,proofSha256:event.payload.refreshProofSha256,manifestSha256:persistedManifestSha256,
  priorConfirmationRecordSha256:event.payload.priorConfirmationRecordSha256,candidateSha:persistedManifest.candidateSha,
  mergeSha:event.payload.mergeSha,approvalHead:event.payload.refreshApprovalHead,approvalPr:507,reviewId:1234,
  ownerId:343134351,reviewedAt:event.payload.refreshReviewedAt,deadline:event.payload.refreshDeadline,...scope};
 const dbrow={replacementId:identity.bridgeJobId,receiptId:eventId,proofSha256:expected.proofSha256,
  manifestSha256:expected.manifestSha256,priorConfirmationRecordSha256:expected.priorConfirmationRecordSha256,
  candidateSha:expected.candidateSha,mergeSha:expected.mergeSha,approvalHead:expected.approvalHead,
  approvalPr:'507',reviewId:'1234',ownerId:'343134351',reviewedAt:new Date(expected.reviewedAt),
  deadline:new Date(expected.deadline),...scope,consumedAt:new Date('2026-12-21T10:01:00.000Z')};
 const client={query:async(sql)=>{
  if(sql.includes('current_user AS actor'))return {rowCount:1,rows:[{actor:'ai_task_b00106_observer_dev',
   login:'ai_task_b00106_observer_dev',ro:'on',scoped:true,rls:true,sel:true,extra:false}]};
  return {rowCount:1,rows:[dbrow]};
 }};
 const result=await readRefreshConsumptionInTransaction({client,expected});
 assert.equal(result.approvalPr,507);assert.equal(result.reviewId,1234);assert.equal(result.ownerId,343134351);
 assert.equal(result.reviewedAt,expected.reviewedAt);assert.equal(result.deadline,expected.deadline);
 assert.equal(result.independentReadback,true);assert.equal(result.grantsClaim,false);
 await assert.rejects(readRefreshConsumptionInTransaction({client,expected,principalRole:'ai_task_b00106_owner_approval_reader_dev'}),/READ_ONLY_PRINCIPAL/);
});

test('NEW consent V2 persisted window and independent ledger require exact domain',async()=>{
 const domain='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2';
 const payload={...event.payload,refreshProofDomain:domain,refreshDeadline:'2026-12-21T14:00:00.000Z'};
 const ev={...event,receivedAt:'2026-12-21T13:00:00.000Z',payload};
 const c={...consumption,proofDomain:domain,deadline:payload.refreshDeadline,consumedAt:ev.receivedAt};
 const args={manifest:persistedManifest,manifestSha256:persistedManifestSha256,event:ev,refreshConsumption:c};
 assert.equal(inspectPersistedReplacementRefreshReservation(args).refreshConsumption.proofDomain,domain);
 for(const proofDomain of [undefined,'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1','unknown']){
  assert.throws(()=>inspectPersistedReplacementRefreshReservation({...args,refreshConsumption:{...c,proofDomain}}));
 }
 const {refreshConsumptionExpectedFromReservation}=await import('./b00106-refresh-consumption.mjs');
 const expected=refreshConsumptionExpectedFromReservation(ev);
 assert.equal(expected.proofDomain,domain);
 const client={query:async(sql,params)=>{
  if(sql.includes('current_user AS actor')){
   assert.equal(params[1],true);
   return {rowCount:1,rows:[{actor:'ai_task_b00106_observer_dev',login:'ai_task_b00106_observer_dev',ro:'on',scoped:true,rls:true,sel:true,extra:false}]};
  }
  assert.match(sql,/proof_domain/);return {rowCount:1,rows:[c]};
 }};
 assert.equal((await readRefreshConsumptionInTransaction({client,expected})).proofDomain,domain);
 c.proofDomain=undefined;
 await assert.rejects(readRefreshConsumptionInTransaction({client,expected}),/EXACT_READBACK/);
 c.proofDomain=domain;c.consumedAt=c.deadline;
 await assert.rejects(readRefreshConsumptionInTransaction({client,expected}),/EXACT_READBACK/);
});

test('V2 atomic pair builder pins exact identity, review and scope without granting authority',async()=>{
 const {v2AtomicReservationParameters,insertV2ReservationAndConsumption}=await import('./b00106-refresh-consumption.mjs');
 const domain='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2';
 const payload={...event.payload,refreshProofDomain:domain,refreshDeadline:'2026-12-21T14:00:00.000Z'};
 const st={...statement,kind:domain,manifestSha256:payload.authorizationManifestSha256,priorConfirmationRecordSha256:payload.priorConfirmationRecordSha256,candidateSha:payload.candidateSha,mergeSha:payload.mergeSha,deployedSha:payload.refreshDeployedSha,consentBaseSha:payload.refreshConsentBaseSha,deadline:payload.refreshDeadline};
 const proof={proofSha256:payload.refreshProofSha256,approvalHead:payload.refreshApprovalHead,prNumber:payload.refreshApprovalPr,reviewId:payload.refreshReviewId,ownerId:payload.refreshOwnerId,reviewedAt:payload.refreshReviewedAt};
 const plan={identity,payload,reservationSha256:evidenceHash(payload)};
 const args=v2AtomicReservationParameters({statement:st,proof,plan});
 assert.equal(args.length,28);assert.equal(args[0],identity.bridgeJobId);assert.equal(args[5],proof.proofSha256);assert.equal(args[27],domain);
 for(const patch of [{refreshProofSha256:'0'.repeat(64)},{refreshApprovalPr:123},{grantsExecution:true},{refreshDeadline:'2026-12-21T15:00:00.000Z'}]){
  const changed={...payload,...patch};assert.throws(()=>v2AtomicReservationParameters({statement:st,proof,plan:{...plan,payload:changed,reservationSha256:evidenceHash(changed)}}),/ATOMIC_PAIR_BINDING/);
 }
 assert.throws(()=>v2AtomicReservationParameters({statement:st,proof,plan:{...plan,identity:{...identity,bridgeJobId:'forged'}}}),/ATOMIC_PAIR_BINDING/);
 let n=0;await assert.rejects(insertV2ReservationAndConsumption({client:{query:async()=>{n++}},proof,authority:{},plan}));assert.equal(n,0);
});
