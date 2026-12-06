// CST-DEV B001-06 only: one atomic PostgreSQL OTP attempt INSERT.
// This source module never creates a DB login, attaches an API route,
// changes permissions, grants Owner approval or releases a claim.
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {inspectB00106IssuerDirectConnection} from './b00106-issuer-direct-readiness.mjs';
const fail=x=>{throw Error('B00106_SINGLE_OWNER_DB_ATTEMPT_'+x)};
const HEX=/^[a-f0-9]{64}$/;
const COLUMNS=['job_id','nonce_sha256','otp_subject_sha256',
 'explicit_consent_sha256','ticket_jti_sha256'];
export const B00106_OWNER_ATTEMPT_SQL=
 'INSERT INTO ai_task_bridge.v2_owner_nonce_intents ('+
 COLUMNS.join(',')+') VALUES ($1::uuid,$2,$3,$4,$5) ON CONFLICT DO NOTHING';
export function verifyB00106AttemptRecord(record){
 if(!record||typeof record!=='object'||Array.isArray(record)||
  Object.keys(record).sort().join('|')!==[...COLUMNS].sort().join('|')||
  record.job_id!==B006_RECLAIM_BRIDGE||
  COLUMNS.slice(1).some(k=>!HEX.test(record[k])))
  fail('EXACT_DEV_RECORD_REQUIRED');
 return Object.freeze(COLUMNS.map(k=>record[k]));
}
/** Requires dedicated authenticated, TLS-bound issuer connection from caller.
 * No user/session input is ever accepted here; the host MUST provide it.
 * PostgreSQL RLS and PK/unique constraints are the authoritative one-shot gate.
 */
export async function reserveB00106OwnerAttemptOnce({client,record}={}){
 const values=verifyB00106AttemptRecord(record);
 if(!client||typeof client.query!=='function')
  fail('AUTHENTICATED_CLIENT_REQUIRED');
 // A role obtained via SET ROLE from a privileged client does NOT establish
 // independent custody, and is explicitly forbidden here.
 // Same real authenticated TLS/role/RLS preflight as the issuance port.
 // The attempt is burned by INSERT before the OTP value is compared.
 const admission=await inspectB00106IssuerDirectConnection({client,
  table:'ai_task_bridge.v2_owner_nonce_intents'});
 if(admission.eligibleForSeparateAuthenticatedWriter!==true)
  fail('DEDICATED_ISSUER_TLS_RLS_REQUIRED');
 // The issuer is currently NOLOGIN in real CST-DEV; this must fail closed.
 let result;
 try{result=await client.query(B00106_OWNER_ATTEMPT_SQL,values)}
 catch{fail('RESTRICTED_ATOMIC_INSERT_FAILED')}
 if(result?.command!=='INSERT'||!Number.isInteger(result.rowCount)||
    ![0,1].includes(result.rowCount))
  fail('UNTRUSTED_INSERT_RESULT');
 return Object.freeze({
  accepted:result.rowCount===1,rowCount:result.rowCount,
  sourcePortOnly:true,issuerIdentityReportedByClient:true,
  issuerSessionIndependentlyAttested:false,
  ownerApprovalRecorded:false,grantsClaim:false,
  releaseDecision:'NO_GO_OWNER_APPROVAL_AND_DB_READBACK_REQUIRED'
 });
}
