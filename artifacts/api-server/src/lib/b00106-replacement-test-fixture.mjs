import {readFileSync} from 'node:fs';
import {evidenceHash,B006_RETIRED_OPERATION} from './b00106-openai-solution.mjs';
// Synthetic projection, not VPS readback. Incident constants are from the
// exact reviewed scope file; non-pinned digests and receipt ID are fixtures.
const scope=JSON.parse(readFileSync(new URL('../../../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url),'utf8'));
const h=n=>n.repeat(64);
const base='b00106-successor:'+B006_RETIRED_OPERATION;
export function replacementArchiveFixture(){
 const r={
  kind:'B00106_ARCHIVED_INITIAL_ADMIN_DISPOSITION',
  policyProposalSha256:'50f9fe1e1d07bd4e6cb2b600b6a9382e8d2fda8f07d71af3694f9b9a1c4d3162',
  classification:'ADMINISTRATIVE_DISPOSITION_NOT_NATIVE_WORKER_RESULT',
  fingerprint:h('a'),successorId:scope.successorId,claimReceiptId:scope.originalClaimId,
  reservationReceiptId:scope.reservationId,reservationSha256:scope.originalReservationSha256,
  originalLeaseExpiresAt:scope.oldLeaseExpiresAt,leaseFenceHash:scope.oldLeaseFenceSha256,
  bundleSha256:scope.initialBundleSha256,intentHash:scope.failureIntentSha256,
  archivedArtifactExit:scope.originalFailureExitCode,dbFirstTwoEventsSha256:scope.expectedEventsSha256,
  dbOriginalJobSha256:scope.expectedJobSha256,observedAt:'2026-12-17T13:06:24.000Z',
  recordedAt:'2026-12-17T13:06:40.000Z',fixtureOnly:false,nativeOriginAuthenticated:false,
  independentOriginAuthenticated:false,independentDbAuthenticated:true,scopedFixtureObserverReadback:false,
  originalConsentVerified:true,ownerDecisionAuthorized:true,independentPolicyReviewAccepted:true,
  scopeSha256:evidenceHash(scope),administrativeApprovalSha256:h('b'),reviewedSourceSha256:h('c'),
  independentEvidenceReviewSha256:h('d'),evidenceMode:'AUTOMATED_V3',rootAdministrativeCustodyVerified:true,
  grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false,hold:true};
 const disposition={id:'7610be43-c351-4214-9ccc-fa439bf748c4',kind:'B00106_INITIAL_FAILURE_RECONCILED',
  eventId:'b00106-initial-reconciled:'+scope.originalClaimId,sender:'cst-dev-successor-reconciler',
  payload:{receipt:r},receivedAt:'2026-12-17T13:06:41.000Z'};
 return {scope:structuredClone(scope),
  archive:{id:scope.successorId,source:'OPENCLAW',idempotencyKey:base,externalId:base+':'+scope.successorId,
   status:'FAILED',owner:'gpt02-dev',leaseFenceSha256:scope.oldLeaseFenceSha256,leaseUntil:scope.oldLeaseExpiresAt,
   callbackAbsent:true,resultUnverified:true,eventCount:3,activeSessions:0,
   resultSummary:JSON.stringify({kind:r.kind,receiptId:disposition.id,fingerprint:r.fingerprint}),
   dbJobSha256:h('e'),dbFirstTwoEventsSha256:scope.expectedEventsSha256,dbHistorySha256:h('f'),
   reservation:{id:scope.reservationId,kind:'B00106_SUCCESSOR_RESERVED',
    eventId:'b00106-successor-reserved:'+B006_RETIRED_OPERATION,sender:'cst-dev-successor-producer',
    payloadSha256:scope.originalReservationSha256,parentRowSha256:h('1'),historySha256:h('2'),
    oldFenceSha256:h('3'),predecessorAcceptanceSha256:h('4'),receivedAt:'2026-12-14T08:47:00.000Z'},
   claim:{id:scope.originalClaimId,kind:'JOB_CLAIMED',sender:'gpt02-dev',
    reservationReceiptId:scope.reservationId,reservationSha256:scope.originalReservationSha256,
    confirmationRecordSha256:scope.originalConfirmationRecordSha256,candidateSha:scope.originalCandidateSha,
    leaseFenceHash:scope.oldLeaseFenceSha256,initial:true,receivedAt:'2026-12-14T08:48:29.751Z'},
   disposition,observedAt:'2026-12-17T13:07:00.000Z'},
  review:{candidateSha:'9'.repeat(40),reviewEvidenceSha256:h('5'),exclusionSha256:h('6')}};
}
