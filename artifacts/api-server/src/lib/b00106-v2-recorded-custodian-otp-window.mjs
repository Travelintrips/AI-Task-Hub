// B001-06 V2: LOCAL FIRST, source-only time separation. Never writes OTP, DB or
// event13; returns NO authorization. Caller MUST supply the exact RLS-read-only
// PostgreSQL snapshot, including database-assigned event13 received_at and
// independently sampled database clock. Raw browser evidence is forbidden.
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {inspectPostnativeV2} from './b00106-postnative-v2-contract.mjs';
import {inspectB00106V2SignedCustodianForOwnerOtp}
 from './b00106-postnative-v2-signed-consent.mjs';

const FIVE_MINUTES=300000, TEN_MINUTES=600000;
const deny=code=>{throw Error('B00106_V2_RECORDED_OTP_WINDOW_'+code)};
const millis=(value,name)=>{
 if(typeof value!=='string'||!Number.isFinite(Date.parse(value))||
    new Date(value).toISOString()!==value)
  deny(name);
 return Date.parse(value);
};
// Existing signer check remains strict (expires at the original 90 seconds).
// Replay that verifier ONLY at PostgreSQL's immutable received_at, not at
// OTP entry time. No expiry of a signature or transport nonce is renewed.
function verifiedAsRecorded({row,events,trustRoot,trustOwnerUid}={}){
 if(!Array.isArray(events)||events.length!==13)
  deny('EXACT_THIRTEENTH_EVENT_REQUIRED');
 const received=millis(events[12]?.received_at,'DATABASE_RECEIPT_TIME_REQUIRED');
 const receipt=inspectB00106V2SignedCustodianForOwnerOtp({
  row,events,now:received,
  ...(trustRoot===undefined?{}:{trustRoot}),
  ...(trustOwnerUid===undefined?{}:{trustOwnerUid})
 });
 if(receipt.signedCustodianSourceVerified!==true||
    receipt.grantsClaim!==false||receipt.grantsAck!==false)
  deny('SIGNED_RECEIPT_INVALID');
 return {received,receipt};
}
/**
 * A stored signed event13 can only serve as INPUT to later Owner OTP issue
 * within five minutes of its database-assigned receipt. Source-only check:
 * does not authenticate the database connection or the Owner.
 */
export function inspectB00106V2RecordedCustodianForOwnerOtp({
 row,events,dbObservedAt,trustRoot,trustOwnerUid
}={}){
 const observed=millis(dbObservedAt,'DATABASE_CLOCK_REQUIRED');
 const {received,receipt}=verifiedAsRecorded({row,events,trustRoot,trustOwnerUid});
 if(observed<received||observed-received>FIVE_MINUTES)
  deny('RECORDED_CUSTODIAN_ISSUE_WINDOW_EXPIRED');
 return Object.freeze({
  kind:'B00106_V2_RECORDED_CUSTODIAN_OTP_ISSUE_SOURCE_ONLY',
  bridgeJobId:receipt.bridgeJobId,sourceCommit:receipt.sourceCommit,
  custodianReceiptId:receipt.custodianReceiptId,
  custodianReceiptSha256:receipt.custodianReceiptSha256,
  custodianSigningPayloadSha256:receipt.custodianSigningPayloadSha256,
  trustManifestSha256:receipt.trustManifestSha256,
  custodianNonce:receipt.custodianNonce,
  custodianReceiptReceivedAt:receipt.custodianReceiptReceivedAt,
  custodianSignatureExpiresAt:receipt.custodianSignatureExpiresAt,
  signedCustodianSourceVerified:true,
  receiptReceivedAt:events[12].received_at,receiptVerifiedAtRecordedTime:true,
  signerTransportReopened:false,signerSignatureExpiryExtended:false,
  ownerOtpMaxAgeMs:FIVE_MINUTES,
  livePostgresReaderAuthenticatedByThisModule:false,
  ownerGoogleAuthenticatedByThisModule:false,
  ownerOtpIssued:false,ownerConsentRecorded:false,event13Written:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_RECORD_ONLY_OWNER_AUTH_LEDGER_REQUIRED'
 });
}
/**
 * A future confirmation may occur up to 10 minutes after event13: up to
 * five minutes to issue the OTP, then five minutes to enter it. Ticket
 * HMAC, OTP code, Google session and atomic ledger consumption are all
 * separate mandatory checks, never supplied by this source-only helper.
 */
export function inspectB00106V2RecordedOwnerOtpConfirmationWindow({
 row,events,dbObservedAt,ticketIssuedAt,ticketExpiresAt,
 trustRoot,trustOwnerUid
}={}){
 const observed=millis(dbObservedAt,'DATABASE_CLOCK_REQUIRED');
 const issued=millis(ticketIssuedAt,'TICKET_ISSUED_TIME_REQUIRED');
 const expires=millis(ticketExpiresAt,'TICKET_EXPIRY_REQUIRED');
 const {received,receipt}=verifiedAsRecorded({row,events,trustRoot,trustOwnerUid});
 if(issued<received||issued-received>FIVE_MINUTES||
    expires<=issued||expires-issued>FIVE_MINUTES||
    observed<issued||observed>=expires||
    observed<received||observed-received>TEN_MINUTES)
  deny('OWNER_OTP_WINDOW_EXPIRED_OR_UNBOUND');
 return Object.freeze({
  kind:'B00106_V2_RECORDED_OWNER_OTP_TIME_SOURCE_ONLY',
  custodianReceiptSha256:receipt.custodianReceiptSha256,
  custodianReceiptId:receipt.custodianReceiptId,
  custodianSigningPayloadSha256:receipt.custodianSigningPayloadSha256,
  trustManifestSha256:receipt.trustManifestSha256,
  sourceCommit:receipt.sourceCommit,custodianNonce:receipt.custodianNonce,
  custodianReceiptReceivedAt:receipt.custodianReceiptReceivedAt,
  custodianSignatureExpiresAt:receipt.custodianSignatureExpiresAt,
  signedCustodianSourceVerified:true,
  receiptVerifiedAtRecordedTime:true,
  signerTransportReopened:false,signerSignatureExpiryExtended:false,
  ticketTimeWindowOnlyVerified:true,
  ticketMacVerified:false,otpCodeVerified:false,
  ownerSessionAuthenticated:false,independentDbAuthenticated:false,
  nonceConsumed:false,ownerApprovalRecorded:false,event13Written:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_OWNER_OTP_CRYPTO_DB_ATOMIC_CONSUMPTION_REQUIRED'
 });
}

/**
 * Read-only reconciliation of an exhausted V2 attempt. This is a planning
 * checkpoint, NOT a new approval, receipt, grant, or generation reservation.
 * Both the historical signature and current no-result/no-new-claim lineage
 * must pass. A future authorized attempt needs its own independently reviewed
 * generation and current consent; never reuse the old event or nonce.
 */
export function inspectB00106ExpiredV2RecoveryCheckpoint({
 row,events,dbObservedAt,trustRoot,trustOwnerUid
}={}){
 const observed=millis(dbObservedAt,'DATABASE_CLOCK_REQUIRED');
 const {received,receipt}=verifiedAsRecorded({row,events,trustRoot,trustOwnerUid});
 if(observed-received<=TEN_MINUTES)
  deny('EXISTING_V2_WINDOW_NOT_EXHAUSTED');
 const current=inspectPostnativeV2({row,events,now:observed});
 if(current.readiness!=='V2_RECEIPT_WINDOW_EXPIRED'||current.grantsClaim!==false||
    current.grantsAck!==false||row.batch_status!=='PENDING'||row.bridge_status!=='RUNNING'||
    row.callback_id!==null||row.callback_received_at!==null||row.result_verified_at!==null||
    millis(row.lease_until,'DATABASE_LEASE_TIME_REQUIRED')>=observed||
    events.filter(e=>e.kind==='JOB_CLAIMED').length!==3)
  deny('CURRENT_STATE_RECONCILIATION_REQUIRED');
 // Hash the exact observed row/event snapshot; do not expose the old fence,
 // signed payloads, Owner identities or credential material in the checkpoint.
 const snapshotSha256=createHash('sha256').update(canonicalJson({row,events})).digest('hex');
 return Object.freeze({
  kind:'B00106_EXPIRED_V2_RECOVERY_CHECKPOINT_SOURCE_ONLY',
  bridgeJobId:receipt.bridgeJobId,sourceCommit:receipt.sourceCommit,
  historicalCustodianReceiptId:receipt.custodianReceiptId,
  historicalCustodianReceiptSha256:receipt.custodianReceiptSha256,
  trustManifestSha256:receipt.trustManifestSha256,
  historicalSignatureVerifiedAtReceipt:true,eventCount:13,historicalClaimCount:3,
  snapshotSha256,dbObservedAt,
  oldReceiptReusableForOtp:false,oldReceiptReusableForExecution:false,
  requiresNewReviewedGeneration:true,requiresFreshOwnerConsent:true,
  databaseTransportAuthenticatedByThisModule:false,
  generationReserved:false,ownerApprovalRecorded:false,ownerOtpIssued:false,
  grantsClaim:false,grantsLease:false,grantsWorker:false,grantsAck:false,
  writesPerformed:0,releaseDecision:'NO_GO_NEW_GENERATION_AND_FRESH_CONSENT_REQUIRED'
 });
}
