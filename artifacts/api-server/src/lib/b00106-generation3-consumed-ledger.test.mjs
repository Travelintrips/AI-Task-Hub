import test from 'node:test';
import assert from 'node:assert/strict';
import {generation3Identity} from './b00106-generation3-atomic-reservation.mjs';
import {CLICK_KIND} from './b00106-generation3-click-review.mjs';
import {inspectGeneration3ConsumedLedger,readGeneration3ConsumptionInTransaction} from './b00106-generation3-consumed-ledger.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
const i=generation3Identity(),g={grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const sha=n=>String(n).repeat(64),id='00000000-0000-4000-8000-000000000001',prior='00000000-0000-4000-8000-000000000002',disp='00000000-0000-4000-8000-000000000003';
function fixture(){
 const row={replacementId:i.bridgeJobId,receiptId:id,proofDomain:CLICK_KIND,proofSha256:sha(1),manifestSha256:sha(2),priorConfirmationRecordSha256:sha(3),
 candidateSha:'a'.repeat(40),mergeSha:'b'.repeat(40),approvalHead:'c'.repeat(40),approvalPr:1000,reviewId:'123',ownerId:343134351,reviewedAt:'2026-12-22T13:00:00.000Z',
 deadline:'2026-12-22T17:00:00.000Z',consumedAt:'2026-12-22T13:01:00.000Z',authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
 maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,
 globalWorkers:false,productionChanges:false,priorDispositionEventId:disp,priorDispositionSha256:sha(4),actualDispositionSha256:sha(4),priorReceiptId:prior,priorProofSha256:sha(5),
 priorLedgerSha256:sha(6),priorApprovalPr:549,priorApprovalHead:'d'.repeat(40),dispositionJobId:i.archivedSuccessorId,dispositionKind:'B00106_R11_ADMIN_NO_EFFECT_DISPOSITION',
 dispositionSender:'cst-dev-successor-reconciler',dispositionPayload:{kind:'B00106_R11_ADMIN_NO_EFFECT_DISPOSITION_V1',r11Id:i.archivedSuccessorId,nextId:i.bridgeJobId,administrativeOnly:true,commandExecuted:false,fixtureOnly:false,...g}};
 const p={...i,kind:'B00106_SUCCESSOR_RESERVED',scope:'CST-DEV-B00106-GENERATION3-REFRESH',generation:3,version:3,refreshProofDomain:CLICK_KIND,
 refreshProofSha256:row.proofSha256,authorizationManifestSha256:row.manifestSha256,priorConfirmationRecordSha256:row.priorConfirmationRecordSha256,candidateSha:row.candidateSha,mergeSha:row.mergeSha,
 refreshApprovalHead:row.approvalHead,refreshApprovalPr:row.approvalPr,refreshReviewId:row.reviewId,refreshOwnerId:row.ownerId,refreshReviewedAt:row.reviewedAt,refreshDeadline:row.deadline,
 priorDispositionEventId:disp,priorDispositionSha256:row.priorDispositionSha256,priorReservationReceiptId:prior,priorRefreshProofSha256:row.priorProofSha256,priorR11LedgerSha256:row.priorLedgerSha256,
 authorizationScope:row.authorizationScope,...Object.fromEntries(Object.entries(row).filter(([k])=>k.startsWith('max'))),globalWorkers:false,productionChanges:false,...g};
 row.reservation={id,eventId:i.reservationEventId,kind:'B00106_SUCCESSOR_RESERVED',sender:'cst-dev-successor-producer',receivedAt:row.consumedAt,payload:p};return row;
}
const inspect=r=>inspectGeneration3ConsumedLedger(r,evidenceHash(r.reservation.payload));
test('structural synthetic envelope is never authenticated or granted',()=>{const p=inspect(fixture());assert.equal(p.proofDomain,CLICK_KIND);assert.equal(p.independentDbAuthenticated,false);assert.equal(p.grantsAck,false);assert.equal(p.structuralOnly,true)});
test('denies old consent, wrong generation, changed historical ledger or disposition',()=>{for(const patch of [{approvalPr:549},{approvalHead:'d'.repeat(40)},{priorLedgerSha256:sha(7)},{actualDispositionSha256:sha(7)},{replacementId:i.archivedSuccessorId}]){assert.throws(()=>inspect(Object.assign(fixture(),patch)),/EXACT_PAIR/)}const r=fixture();r.dispositionPayload.fixtureOnly=true;assert.throws(()=>inspect(r),/EXACT_PAIR/)});
test('denies mismatched pair and expired/oversized window',()=>{const r=fixture();r.manifestSha256=sha(9);assert.throws(()=>inspect(r),/PAYLOAD_DRIFT/);const x=fixture();x.deadline=x.reservation.payload.refreshDeadline='2026-12-22T17:00:01.000Z';assert.throws(()=>inspect(x),/WINDOW_OR_SCOPE/);const y=fixture();y.consumedAt=y.deadline;assert.throws(()=>inspect(y),/WINDOW_OR_SCOPE/)});
test('scoped observer gate rejects missing principal before query',async()=>{await assert.rejects(readGeneration3ConsumptionInTransaction(null,sha(1)),/CLIENT_REQUIRED/)});
