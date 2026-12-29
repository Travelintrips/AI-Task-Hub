// CST-DEV B001-06: source-only atomic issue reservation PostgreSQL adapter.
// Real issuer role remains NOLOGIN. This module has no connection/bootstrap,
// HTTP routes, SMTP credentials, approval, claim, worker or ACK authority.
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {createHash} from 'node:crypto';
import {inspectB00106IssuerDirectConnection} from './b00106-issuer-direct-readiness.mjs';
const fail=x=>{throw Error('B00106_OWNER_ISSUE_DB_'+x)};
const DIGEST=/^[a-f0-9]{64}$/;
const ROLE='ai_task_b00106_v2_owner_issuer_dev';
const KEYS=['bridgeJobId','ownerIdSha256','ownerSessionSha256',
 'reviewDigestSha256','ticketId','nonceSha256','expiresAt'];
export const B00106_OWNER_ISSUE_INSERT_SQL=
 'INSERT INTO ai_task_bridge.b00106_owner_otp_issue_reservations ('+
 'job_id,owner_id_sha256,owner_session_sha256,review_sha256,'+
 'ticket_id_sha256,nonce_sha256,expires_at) '+
 'VALUES($1::uuid,$2,$3,$4,$5,$6,$7::timestamptz) ON CONFLICT DO NOTHING';
export async function reserveB00106OwnerOtpIssueOnce({client,details}={}){
 if(!details||typeof details!=='object'||Array.isArray(details)||
    Object.keys(details).sort().join('|')!==KEYS.slice().sort().join('|')||
    details.bridgeJobId!==B006_RECLAIM_BRIDGE||
    [details.ownerIdSha256,details.ownerSessionSha256,
      details.reviewDigestSha256,details.ticketId,details.nonceSha256]
      .some(v=>typeof v!=='string'||!DIGEST.test(v))||
    typeof details.expiresAt!=='string'||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(details.expiresAt)||
    !Number.isFinite(Date.parse(details.expiresAt))||
    new Date(details.expiresAt).toISOString()!==details.expiresAt)
  fail('EXACT_SCOPED_DIGEST_VALUES_REQUIRED');
 if(!client||typeof client.query!=='function')fail('AUTHENTICATED_CLIENT_REQUIRED');
 // Check effective and login roles, TLS, RLS and the exact one-table
 // INSERT-only grant in the SAME connection immediately before writing.
 // This precheck is necessary but not sufficient proof of server TLS CA pin.
 const admission=await inspectB00106IssuerDirectConnection({client});
 if(admission.eligibleForSeparateAuthenticatedWriter!==true)
  fail('DIRECT_ISSUER_LOGIN_TLS_RLS_REQUIRED');
 const values=[details.bridgeJobId,details.ownerIdSha256,
  details.ownerSessionSha256,details.reviewDigestSha256,
  details.ticketId,details.nonceSha256,details.expiresAt];
 let result;
 try{result=await client.query(B00106_OWNER_ISSUE_INSERT_SQL,values)}
 catch{fail('ATOMIC_INSERT_FAILED')}
 if(result?.command!=='INSERT'||!Number.isInteger(result.rowCount)||
  ![0,1].includes(result.rowCount))fail('UNTRUSTED_INSERT_RESULT');
 return Object.freeze({
  accepted:result.rowCount===1,rowCount:result.rowCount,
  authoritativeDbReadbackByThisModule:false,
  independentOwnerIdentityProvenByThisModule:false,
  issueLimitProofAuthenticatedByThisModule:false,
  emailSent:false,ownerApprovalRecorded:false,grantsClaim:false,
  grantsLease:false,grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_AUTHENTICATED_OWNER_OTP_AND_DB_READBACK_REQUIRED'
 });
}

const sha=x=>createHash('sha256').update(x).digest('hex');
const ISSUE_FIELDS=['bridgeJobId','ownerId','reviewDigestSha256',
 'ownerSessionSha256','ticketId','nonceSha256','expiresAt'];
/** Adapt the exact callback from issueB00106SingleOwnerOtp without altering
 * its runtime contract. No DB write occurs unless a future host provides
 * a real dedicated login-role client (currently NOLOGIN in CST-DEV).
 */
export function makeB00106OwnerIssueReservationPort({client,nowMs=Date.now()}={}){
 if(!Number.isSafeInteger(nowMs)||nowMs<=0)
  fail('TRUSTED_SERVER_CLOCK_REQUIRED');
 return async function reserveIssueOnce(record){
  if(!record||typeof record!=='object'||Array.isArray(record)||
   Object.keys(record).sort().join('|')!==ISSUE_FIELDS.slice().sort().join('|')||
   record.bridgeJobId!==B006_RECLAIM_BRIDGE||
   typeof record.ownerId!=='string'||!record.ownerId.trim()||
   record.ownerId.length>128||
   typeof record.ticketId!=='string'||!/^[a-f0-9]{32}$/.test(record.ticketId)||
   !DIGEST.test(record.reviewDigestSha256)||
   !DIGEST.test(record.ownerSessionSha256)||
   !DIGEST.test(record.nonceSha256)||
   !Number.isSafeInteger(record.expiresAt)||
   record.expiresAt<=nowMs||record.expiresAt-nowMs>5*60*1000)
   fail('EXACT_OTP_ISSUE_PORT_RECORD_REQUIRED');
  return reserveB00106OwnerOtpIssueOnce({client,details:{
   bridgeJobId:B006_RECLAIM_BRIDGE,
   ownerIdSha256:sha(record.ownerId),
   ownerSessionSha256:record.ownerSessionSha256,
   reviewDigestSha256:record.reviewDigestSha256,
   ticketId:sha(record.ticketId),
   nonceSha256:record.nonceSha256,
   expiresAt:new Date(record.expiresAt).toISOString()
  }});
 };
}
