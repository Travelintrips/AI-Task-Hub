// CST-DEV B001-06: proposed single-Owner + OpenClaw-review policy.
// Design-gate ONLY: never substitutes advisory reviewer text for custody,
// a verified signed JWT, purpose-specific OTP, or durable DB authorization.
// No old two-party runtime gate is weakened or replaced by this module.
import {createHash} from 'node:crypto';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {hasRecentVerifiedGpt02DevGoogleOperator} from './gpt02-google-auth-gate.mjs';
export const B00106_SIMPLE_OWNER_POLICY='CST_DEV_B00106_SINGLE_OWNER_OPENCLAW_REVIEW_V1';
const deny=x=>{throw Error('B00106_SIMPLE_OWNER_'+x)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{8,128}$/.test(x);
const validReview=x=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===
 ['reviewer','sourceCommit','reviewRunId','scope','verdict'].sort().join('|')&&
 x.reviewer==='cst-engineering-reviewer'&&
 x.scope==='SOURCE_ONLY'&&x.verdict==='PASS_SCOPED_SOURCE_ONLY'&&
 id(x.reviewRunId)&&hex(x.sourceCommit);
const sha=s=>createHash('sha256').update(s).digest('hex');
/** Honest readiness inventory, not an authorization engine. */
export function inspectB00106SimplifiedOwnerPolicy({
 environment='CST-DEV',bridgeJobId=B006_RECLAIM_BRIDGE,
 user,review,nowMs,env=process.env
}={}){
 if(environment!=='CST-DEV'||bridgeJobId!==B006_RECLAIM_BRIDGE)
  deny('EXACT_DEV_BRIDGE_REQUIRED');
 if(!Number.isSafeInteger(nowMs)||nowMs<=0)deny('SERVER_CLOCK_REQUIRED');
 if(!hasRecentVerifiedGpt02DevGoogleOperator(user,env,nowMs)||
    user?.companyId!==null&&user?.companyId!=='default')
  deny('VERIFIED_OWNER_GOOGLE_SESSION_REQUIRED');
 if(!validReview(review))deny('SCOPED_OPENCLAW_REVIEW_REQUIRED');
 // Callers must not infer a signed identity, reviewed PR approval, one-shot
 // OTP or database event from this source-only reviewer manifest.
 return Object.freeze({
  kind:'B00106_SIMPLIFIED_OWNER_REVIEW_SOURCE_PRECHECK',
  policy:B00106_SIMPLE_OWNER_POLICY,
  bridgeJobId,reviewDigestSha256:sha(JSON.stringify(review)),
  ownerGoogleClaimsPresent:true,reviewerSourceClaimsPresent:true,
  ownerJwtCryptographicallyVerifiedHere:false,
  reviewerIdentityCryptographicallyVerifiedHere:false,
  ownerPurposeOtpAuthenticated:false,
  ownerOneShotNonceConsumed:false,
  independentDbReadbackVerified:false,
  producerCasAuthenticated:false,
  custodianSignatureRequiredByNewDesign:false,
  legacyTwoPartyRuntimeUnchanged:true,
  ownerApprovalRecorded:false,grantsClaim:false,
  grantsLease:false,grantsExecution:false,grantsAck:false,
  writesPerformed:0,
  releaseDecision:'NO_GO_SINGLE_OWNER_OTP_DB_AND_REVIEW_PROVENANCE_NOT_BOUND'
 });
}
