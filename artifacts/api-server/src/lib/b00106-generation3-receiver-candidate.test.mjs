import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Buffer} from 'node:buffer';
import {inspectClickConsent as verify, readClickConsent,requireAuthenticatedClickConsent,clickConsentStatement,canonicalClickBytes,clickConsentGitBlobSha,CLICK_KIND,CLICK_FILE,CLICK_TITLE,CLICK_BODY} from './b00106-generation3-click-review.mjs';
const now=Date.parse('2026-12-22T13:00:00Z'),head='a'.repeat(40);
const expected={deployedSha:'d'.repeat(40),consentBaseSha:'e'.repeat(40),kind:'CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3',purpose:'master483-job05-b00106',intent:'AUTHORIZE_ONE_BLOCKED_REPLACEMENT_AND_ONE_RECOVERY_TO_FINAL_ACK',authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false,environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',jobKey:'B001-06',parentJobId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',archivedJobId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',replacementJobId:'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',generation:3,priorReplacementJobId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',priorReservationReceiptId:'7699bebd-b27e-4a11-96bd-37bc9094021f',priorRefreshProofSha256:'19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a',priorDispositionEventId:'11111111-1111-4111-8111-111111111111',priorDispositionSha256:'a'.repeat(64),priorR11LedgerSha256:'b'.repeat(64),priorCandidateSha:'52390b9007385ae152372f51cb05b5a50bec763b',priorManifestSha256:'1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a',priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',priorHistoricalReceiptSha256:'d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb',candidateSha:'b'.repeat(40),mergeSha:'c'.repeat(40),manifestSha256:'1'.repeat(64),exclusionSha256:'2'.repeat(64),reviewEvidenceSha256:'3'.repeat(64),parentHistorySha256:'4'.repeat(64),archiveHistorySha256:'5'.repeat(64),predecessorAcceptanceSha256:'6'.repeat(64),deadline:'2026-12-22T16:59:00Z'};

import {inspectGeneration3DispositionBinding as bind} from './b00106-generation3-disposition-binding.mjs';
const c={kind:'B00106_GENERATION3_DISPOSITION_READBACK_V3',environment:'CST-DEV',projectRef:expected.projectRef,generation:3,parentId:expected.parentJobId,priorId:expected.archivedJobId,nextId:expected.replacementJobId,
 priorReservationReceiptId:expected.priorReservationReceiptId,priorRefreshProofSha256:expected.priorRefreshProofSha256,dispositionEventId:expected.priorDispositionEventId,dispositionSha256:expected.priorDispositionSha256,
 legacyLedgerSha256:expected.priorR11LedgerSha256,priorApprovalPr:549,priorConsumptionCount:1,priorStatus:'FAILED',priorEventCount:3,priorSessionCount:0,nextCollisionCount:0,nextReservationEventCount:0,nextLedgerRowCount:0,callbackAbsent:true,resultVerifiedAbsent:true,
 parentStatus:'BLOCKED',batchB006:'PENDING',batchB007:'PENDING',parentHistorySha256:expected.parentHistorySha256,archiveHistorySha256:expected.archiveHistorySha256,predecessorAcceptanceSha256:expected.predecessorAcceptanceSha256,exclusionSha256:expected.exclusionSha256,
 mergeSha:expected.mergeSha,manifestSha256:expected.manifestSha256,reviewEvidenceSha256:expected.reviewEvidenceSha256,leaseExpiresAt:'2026-12-22T12:16:17.265Z',observedAt:new Date(now-1000).toISOString(),globalWorkers:false,productionChanges:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};

import {generation3Identity,buildGeneration3AtomicParameters,V3_ATOMIC_RESERVATION_SQL} from './b00106-generation3-atomic-reservation.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
const manifest={...generation3Identity(),kind:'B00106_GENERATION3_AUTHORIZATION_MANIFEST_V3',
 candidateSha:expected.candidateSha,mergeSha:expected.mergeSha,configSha256:'9'.repeat(64),archivedJobSha256:'8'.repeat(64),exclusionSha256:expected.exclusionSha256,parentHistorySha256:expected.parentHistorySha256,
 archivedHistorySha256:expected.archiveHistorySha256,predecessorAcceptanceSha256:expected.predecessorAcceptanceSha256,reviewEvidenceSha256:expected.reviewEvidenceSha256,
 priorDispositionEventId:expected.priorDispositionEventId,priorDispositionSha256:expected.priorDispositionSha256,priorR11LedgerSha256:expected.priorR11LedgerSha256,
 parentRowSha256:'d'.repeat(64),parentFenceSha256:'e'.repeat(64)};
const statement={...expected,manifestSha256:evidenceHash(manifest)};
const checkpoint={...c,manifestSha256:statement.manifestSha256,archivedJobSha256:manifest.archivedJobSha256,configSha256:manifest.configSha256,parentRowSha256:manifest.parentRowSha256,parentFenceSha256:manifest.parentFenceSha256};
const proof={kind:CLICK_KIND,proofSha256:'f'.repeat(64),approvalHead:'a'.repeat(40),prNumber:600,ownerId:343134351,reviewId:'500',reviewedAt:new Date(now-60000).toISOString()};

import {inspectGeneration3ReceiverReservation,inspectGeneration3FinalAck,inspectGeneration3ReceiverArchive} from '../../../../scripts/dev/b00106-generation3-receiver-candidate.mjs';
import {successorReleaseConfigured} from './b00106-successor-runtime-gate.mjs';
const b=buildGeneration3AtomicParameters({statement,proof,checkpoint,manifest,now});
const i=b.identity,p=b.payload,receiptId='22222222-2222-4222-8222-222222222222',resultReceiptId='33333333-3333-4333-8333-333333333333';
const plan={successorId:i.bridgeJobId,generation:3,environment:'CST-DEV',candidateSha:p.candidateSha,mergeSha:p.mergeSha,exclusionSha256:p.exclusionSha256};
const registry={successorId:i.bridgeJobId,parentBridgeId:i.parentBridgeId,callbackId:i.callbackId,bridgeStatus:'WAITING_FOR_ACK',logicalStatus:'PENDING',eventCount:6,resultReceiptId,
 reservationSha256:b.reservationSha256,authorizationManifestSha256:p.authorizationManifestSha256,candidateSha:p.candidateSha,exclusionSha256:p.exclusionSha256};
const reservation={id:receiptId,kind:p.kind,eventId:i.reservationEventId,sender:'cst-dev-successor-producer',payload:p,receivedAt:new Date(now).toISOString()};
const consumption={replacementId:i.bridgeJobId,receiptId,proofDomain:CLICK_KIND,proofSha256:p.refreshProofSha256,priorDispositionEventId:p.priorDispositionEventId,priorDispositionSha256:p.priorDispositionSha256,
 approvalPr:p.refreshApprovalPr,approvalHead:p.refreshApprovalHead,manifestSha256:p.authorizationManifestSha256,reviewedAt:p.refreshReviewedAt,deadline:p.refreshDeadline,consumedAt:reservation.receivedAt,
 grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const input={plan,registry,reservation,consumption};
test('G3 receiver binds exact reservation and ledger but cannot grant ACK',()=>{
 const r=inspectGeneration3ReceiverReservation(input);assert.equal(r.structuralOnly,true);assert.equal(r.independentDbAuthenticated,false);assert.equal(r.grantsAck,false);
 for(const patch of [{registry:{...registry,successorId:expected.archivedJobId}},{registry:{...registry,eventCount:5}},{consumption:{...consumption,approvalPr:549}},
 {consumption:{...consumption,priorDispositionSha256:'0'.repeat(64)}},{registry:{...registry,callbackId:'wrong'}},{plan:{...plan,generation:2}}])
 assert.throws(()=>inspectGeneration3ReceiverReservation({...input,...patch}));
});
test('G3 receiver/ACK cannot accept caller-fabricated native or terminal evidence',()=>{
 assert.throws(()=>inspectGeneration3ReceiverArchive(input),/EXACT_REGISTRY_REQUIRED/);
 assert.throws(()=>inspectGeneration3FinalAck(input),/EXACT_GENERATION/);
 assert.throws(()=>inspectGeneration3FinalAck({...input,registry:{...registry,bridgeStatus:'COMPLETED',logicalStatus:'PASS',eventCount:8}}),/EXACT_REGISTRY_REQUIRED/);
});
test('V3 never falls through the old live gate even with other valid flags',()=>{
 const env={NODE_ENV:'development',APP_ENV:'development',PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',
 B00106_SUCCESSOR_RELEASE_ENABLED:'true',B00106_SUCCESSOR_RUNTIME_ENABLED:'true',B00106_REPLACEMENT_RUNTIME_ENABLED:'true',
 B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED:'true',B00106_SUCCESSOR_OTP_HTTP_ENABLED:'false',B00106_SUCCESSOR_LIFECYCLE_ENABLED:'true',
 AI_TASK_DEV_B00106_ENABLED:'true',AI_TASK_BRIDGE_TOKEN:'a'.repeat(32),AI_TASK_BRIDGE_ACK_TOKEN:'b'.repeat(32),
 B00106_SUCCESSOR_REVIEW_PR:'555',B00106_SUCCESSOR_REVIEW_HEAD:'a'.repeat(40),B00106_SUCCESSOR_REVIEW_MERGE:'b'.repeat(40)};
 for(const k of ['B00106_RECOVERY_OTP_HTTP_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_ENABLED','AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED','AI_TASK_DEV_B00106_RETRY1_ENABLED','B00106_OWNER_IDENTITY_OTP_ENABLED','B00106_REVIEW_RENEWAL_ENABLED','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'])env[k]='false';
 assert.equal(successorReleaseConfigured(env),true);assert.equal(successorReleaseConfigured({...env,B00106_GENERATION3_RUNTIME_ENABLED:'true'}),false);
 assert.equal(successorReleaseConfigured({...env,B00106_GENERATION3_RUNTIME_ENABLED:'invalid'}),false);
});
