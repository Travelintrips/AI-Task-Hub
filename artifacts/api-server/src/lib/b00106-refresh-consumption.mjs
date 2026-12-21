// Source-only adapter for the existing blocked-reservation transaction.
// Not mounted; never turns a structural proof or historical OTP into execution authority.
import {evidenceHash} from './b00106-openai-solution.mjs';
import {requireSuccessorRuntimeWriter,requireSuccessorDirectTls} from './b00106-successor-db-client.mjs';
import {requireCurrentBlockedReservationAuthorization} from './b00106-successor-checkpoint-client.mjs';
import {requireAuthenticatedReplacementRefreshReview} from './b00106-replacement-refresh-review.mjs';
const ID='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a', ROLE='ai_task_b00106_owner_approval_reader_dev';
const fail=c=>{throw Error('B00106_REFRESH_CONSUMPTION_'+c)};
const norm=x=>new Date(x).toISOString();
const same=(a,b)=>evidenceHash(a)===evidenceHash(b);
export function inspectRefreshManifestBinding(statement,{manifest:m,manifestSha256,checkpoint}={}){
 if(!m||!checkpoint||checkpoint.replacementAbsenceVerified!==true||
 statement.replacementJobId!==ID||statement.candidateSha!==m.candidateSha||
 statement.mergeSha!==checkpoint.mergeSha||statement.manifestSha256!==manifestSha256||
 evidenceHash(m)!==manifestSha256||statement.exclusionSha256!==m.exclusionSha256||
 statement.reviewEvidenceSha256!==m.reviewEvidenceSha256||
 statement.parentHistorySha256!==m.parentHistorySha256||
 statement.archiveHistorySha256!==m.archivedHistorySha256||
 statement.predecessorAcceptanceSha256!==m.predecessorAcceptanceSha256)fail('CURRENT_MANIFEST_MISMATCH');
 return Object.freeze({refreshProofDomain:statement.kind,priorConfirmationRecordSha256:statement.priorConfirmationRecordSha256,
 authorizationManifestSha256:manifestSha256,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
// This adapter is called only from the prospective reviewed writer after
// locking old history, checking predecessor and collision, and inserting
// the fixed blocked reservation event within the same open transaction.
export async function appendRefreshConsumptionInReservation({client,proof,authority,receiptId}={}){
 requireSuccessorRuntimeWriter(client);
 const s=requireAuthenticatedReplacementRefreshReview(proof).statement;
 const current=requireCurrentBlockedReservationAuthorization(authority);
 inspectRefreshManifestBinding(s,current);
 const result=await client.query(`SELECT to_jsonb(k) AS confirmation
 FROM ai_task_bridge.b00106_recovery_otp_confirmations k
 JOIN ai_task_bridge.b00106_recovery_otp_issues i USING(job_id,action,issue_nonce_sha256)
 JOIN ai_task_bridge.b00106_recovery_otp_attempts a USING(job_id,action,issue_nonce_sha256)
 WHERE k.job_id=$1::uuid AND k.action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1'
 AND k.candidate_sha=$2 AND k.snapshot_sha256=$3 AND k.historical_receipt_sha256=$4
 AND k.candidate_sha=i.candidate_sha AND k.candidate_sha=a.candidate_sha
 AND k.snapshot_sha256=i.snapshot_sha256 AND k.snapshot_sha256=a.snapshot_sha256
 AND k.historical_receipt_sha256=i.historical_receipt_sha256 AND k.historical_receipt_sha256=a.historical_receipt_sha256
 AND k.ticket_sha256=i.ticket_sha256 AND k.ticket_sha256=a.ticket_sha256
 AND k.review_evidence_sha256=i.review_evidence_sha256 AND k.review_evidence_sha256=a.review_evidence_sha256
 AND k.consent_sha256=a.consent_sha256 AND k.otp_attempt_sha256=a.otp_attempt_sha256
 AND i.issued_at<=i.created_at AND i.created_at<=a.attempted_at AND a.attempted_at<=k.confirmed_at
 AND k.confirmed_at<i.expires_at AND i.expires_at<=i.issued_at+interval '300 seconds'`,
 [s.parentJobId,s.priorCandidateSha,s.priorManifestSha256,s.priorHistoricalReceiptSha256]);
 const c=result.rows?.[0]?.confirmation;
 if(result.rowCount!==1||!c||evidenceHash({...c,confirmed_at:norm(c.confirmed_at)})!==s.priorConfirmationRecordSha256)fail('IMMUTABLE_OTP_HISTORY_CHANGED');
 requireAuthenticatedReplacementRefreshReview(proof);
 requireCurrentBlockedReservationAuthorization(authority);
 const r=await client.query(`INSERT INTO ai_task_bridge.b00106_replacement_refresh_consumption
 (replacement_id,receipt_id,proof_sha256,manifest_sha256,prior_confirmation_sha256,candidate_sha,merge_sha,approval_head,approval_pr,review_id,owner_id,reviewed_at,deadline)
 VALUES($1::uuid,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz,$13::timestamptz)
 RETURNING replacement_id::text`,[ID,receiptId,proof.proofSha256,s.manifestSha256,s.priorConfirmationRecordSha256,s.candidateSha,s.mergeSha,proof.approvalHead,proof.prNumber,proof.reviewId,proof.ownerId,proof.reviewedAt,s.deadline]);
 if(r.rowCount!==1||r.rows[0]?.replacement_id!==ID)fail('INSERT_RECEIPT');
 return Object.freeze({replacementId:ID,receiptId,proofSha256:proof.proofSha256,independentReadback:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
// Separate authenticated reader, no retry and no writes.
export async function readRefreshConsumption({client,expected}={}){
 requireSuccessorDirectTls(client,ROLE);
 let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  const q=await client.query(`SELECT current_user AS actor,session_user AS login,current_setting('transaction_read_only') AS ro,
   NOT(r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication) AS scoped,
   c.relrowsecurity AND c.relforcerowsecurity AS rls,has_table_privilege(current_user,c.oid,'SELECT') AS sel,
   has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN') AS extra
   FROM pg_roles r,pg_class c WHERE r.rolname=current_user AND c.oid='ai_task_bridge.b00106_replacement_refresh_consumption'::regclass`);
  const a=q.rows?.[0];if(q.rowCount!==1||a.actor!==ROLE||a.login!==ROLE||a.ro!=='on'||!a.scoped||!a.rls||!a.sel||a.extra)fail('READ_ONLY_PRINCIPAL');
  const r=await client.query('SELECT replacement_id::text AS "replacementId",receipt_id::text AS "receiptId",proof_sha256 AS "proofSha256" FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE replacement_id=$1::uuid',[ID]);
  if(r.rowCount!==1||!same(r.rows[0],{replacementId:ID,receiptId:expected?.receiptId,proofSha256:expected?.proofSha256}))fail('EXACT_READBACK');
  await client.query('ROLLBACK');begun=false;
  return Object.freeze({...r.rows[0],independentReadback:true,grantsClaim:false,grantsExecution:false,grantsAck:false});
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}
