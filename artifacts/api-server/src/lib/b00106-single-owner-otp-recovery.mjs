// CST-DEV B001-06: source-only preparation of an append-only recovery generation.
// No database writer, OTP ticket issuance, claim or Owner approval is provided.
// This does NOT authenticate a caller-supplied prior row or OpenClaw manifest.
import {createHash,randomBytes} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {inspectB00106SimplifiedOwnerPolicy} from './b00106-simple-owner-review-policy.mjs';
export const B00106_RECOVERY_ACTION='REQUEST_FRESH_B00106_OWNER_OTP_AFTER_FAILED_ATTEMPT';
const fail=x=>{throw Error('B00106_OWNER_OTP_RECOVERY_'+x)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
export function prepareB00106OwnerOtpRecovery({
  user,review,nowMs,env=process.env,explicitAction,generation,
  previousAttempt,ownerStepupEvidence
}={}){
 if(explicitAction!==B00106_RECOVERY_ACTION)fail('EXPLICIT_FRESH_OWNER_ACTION_REQUIRED');
 const policy=inspectB00106SimplifiedOwnerPolicy({user,review,nowMs,env});
 if(!Number.isSafeInteger(user.authVerifiedAt)||
   nowMs-user.authVerifiedAt>60000||user.authVerifiedAt>nowMs+5000)
  fail('FRESH_OWNER_GOOGLE_STEPUP_REQUIRED');
 if(![2,3].includes(generation)||!previousAttempt||
   previousAttempt.jobId!==B006_RECLAIM_BRIDGE||
   previousAttempt.generation!==generation-1||
   !hex(previousAttempt.ticketJtiSha256)||
   !Number.isSafeInteger(previousAttempt.recordedAtMs)||
   previousAttempt.recordedAtMs>nowMs||
   previousAttempt.recordedAtMs<nowMs-86400000)
  fail('PREVIOUS_FAILED_ATTEMPT_READBACK_REQUIRED');
 // This evidence MUST be derived by the authenticated server after a fresh
 // Google step-up; its presence is NOT itself proof of an authenticated event.
 if(!ownerStepupEvidence||
   ownerStepupEvidence.kind!=='B00106_RECOVERY_OWNER_STEPUP_SOURCE_PRECHECK'||
   ownerStepupEvidence.ownerId!==String(user.id)||
   ownerStepupEvidence.googleAuthVerifiedAt!==user.authVerifiedAt||
   !hex(ownerStepupEvidence.sourceReviewSha256)||
   ownerStepupEvidence.sourceReviewSha256!==policy.reviewDigestSha256)
  fail('OWNER_STEPUP_EVIDENCE_MISMATCH');
 const fields=Object.freeze({
  job_id:B006_RECLAIM_BRIDGE,generation,
  previous_attempt_sha256:previousAttempt.ticketJtiSha256,
  owner_stepup_sha256:hash(canonicalJson(ownerStepupEvidence)),
  review_sha256:policy.reviewDigestSha256,
  nonce_sha256:hash(randomBytes(32)),
  ticket_jti_sha256:hash(randomBytes(16))
 });
 return Object.freeze({
  kind:'B00106_APPEND_ONLY_OWNER_OTP_RECOVERY_SOURCE_PRECHECK',
  generation,fields,
  priorAttemptAuthenticatedByThisModule:false,
  ownerGoogleStepupAuthenticatedByThisModule:false,
  openclawReviewAuthenticatedByThisModule:false,
  databaseReservationRecorded:false,otpEmailSent:false,
  ownerApprovalRecorded:false,
  grantsClaim:false,grantsLease:false,grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_AUTHENTICATED_RECOVERY_DB_AND_OWNER_OTP_REQUIRED'
 });
}
