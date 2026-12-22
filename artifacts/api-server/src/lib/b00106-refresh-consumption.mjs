// DEV-only adapter for the existing locked blocked-reservation transaction.
// Reachable only behind the reviewed runtime gates; the one-shot ledger never
// independently grants a claim, execution, worker activation or ACK.
import {evidenceHash} from './b00106-openai-solution.mjs';
import {replacementIdentity} from './b00106-replacement-generation.mjs';
import {requireSuccessorRuntimeWriter,requireSuccessorDirectTls} from './b00106-successor-db-client.mjs';
import {requireCurrentBlockedReservationAuthorization} from './b00106-successor-checkpoint-client.mjs';
import {requireRuntimeRefreshReview} from './b00106-refresh-review-dispatch.mjs';
import {REFRESH_V1,REFRESH_V2,validRefreshDomain,matchesRefreshLedgerDomain,validRefreshConsumptionWindow} from './b00106-refresh-domain.mjs';
const ID='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a', ROLE='ai_task_b00106_owner_approval_reader_dev';
const fail=c=>{throw Error('B00106_REFRESH_CONSUMPTION_'+c)};
const norm=x=>new Date(x).toISOString();
const same=(a,b)=>evidenceHash(a)===evidenceHash(b);
export function inspectRefreshManifestBinding(statement,{manifest:m,manifestSha256,checkpoint}={}){
 const scope={authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
  maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,
  maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false};
 if(!validRefreshDomain(statement?.kind)||Object.entries(scope).some(([k,v])=>statement[k]!==v)||
 !m||!checkpoint||checkpoint.replacementAbsenceVerified!==true||
 !/^[a-f0-9]{40}$/.test(statement.deployedSha??'')||!/^[a-f0-9]{40}$/.test(statement.consentBaseSha??'')||
 statement.replacementJobId!==ID||statement.candidateSha!==m.candidateSha||
 statement.mergeSha!==checkpoint.mergeSha||statement.manifestSha256!==manifestSha256||
 evidenceHash(m)!==manifestSha256||statement.exclusionSha256!==m.exclusionSha256||
 statement.reviewEvidenceSha256!==m.reviewEvidenceSha256||
 statement.parentHistorySha256!==m.parentHistorySha256||
 statement.archiveHistorySha256!==m.archivedHistorySha256||
 statement.predecessorAcceptanceSha256!==m.predecessorAcceptanceSha256)fail('CURRENT_MANIFEST_MISMATCH');
 return Object.freeze({refreshProofDomain:statement.kind,priorConfirmationRecordSha256:statement.priorConfirmationRecordSha256,
 authorizationManifestSha256:manifestSha256,mergeSha:statement.mergeSha,
  authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
  maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,
  maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false,
  grantsClaim:false,grantsExecution:false,grantsAck:false});
}
// This adapter is called only from the prospective reviewed writer after
// locking old history, checking predecessor and collision, and inserting
// the fixed blocked reservation event within the same open transaction.
async function validateRefreshBeforeInsert({client,proof,authority}={}){
 requireSuccessorRuntimeWriter(client);
 const s=requireRuntimeRefreshReview(proof).statement;
 const current=requireCurrentBlockedReservationAuthorization(authority);
 inspectRefreshManifestBinding(s,{...current,checkpoint:current.checkpoint});
 const result=await client.query(`SELECT jsonb_build_object(
  'job_id',k.job_id::text,'action',k.action,'historical_receipt_sha256',k.historical_receipt_sha256,
  'snapshot_sha256',k.snapshot_sha256,'candidate_sha',k.candidate_sha,
  'review_evidence_sha256',k.review_evidence_sha256,'ticket_sha256',k.ticket_sha256,
  'issue_nonce_sha256',k.issue_nonce_sha256,'consent_sha256',k.consent_sha256,
  'otp_attempt_sha256',k.otp_attempt_sha256,'confirmed_at',k.confirmed_at) AS confirmation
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
 requireRuntimeRefreshReview(proof);
 requireCurrentBlockedReservationAuthorization(authority);
 return s;
}
export async function appendRefreshConsumptionInReservation({client,proof,authority,receiptId}={}){
 const s=await validateRefreshBeforeInsert({client,proof,authority});
 if(s.kind===REFRESH_V2)fail('V2_ATOMIC_PAIR_REQUIRED');
 const r=await client.query(`INSERT INTO ai_task_bridge.b00106_replacement_refresh_consumption
 (replacement_id,receipt_id,proof_sha256,manifest_sha256,prior_confirmation_sha256,candidate_sha,merge_sha,approval_head,approval_pr,review_id,owner_id,reviewed_at,deadline,
  authorization_scope,max_reservations,max_initial_claims,max_failures,max_recovery_claims,max_solutions,max_results,max_final_acks,max_acceptances,global_workers,production_changes)
 VALUES($1::uuid,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz,$13::timestamptz,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
 RETURNING replacement_id::text`,[ID,receiptId,proof.proofSha256,s.manifestSha256,s.priorConfirmationRecordSha256,s.candidateSha,s.mergeSha,proof.approvalHead,proof.prNumber,proof.reviewId,proof.ownerId,proof.reviewedAt,s.deadline,s.authorizationScope,s.maxReservations,s.maxInitialClaims,s.maxFailures,s.maxRecoveryClaims,s.maxSolutions,s.maxResults,s.maxFinalAcks,s.maxAcceptances,s.globalWorkers,s.productionChanges]);
 if(r.rowCount!==1||r.rows[0]?.replacement_id!==ID)fail('INSERT_RECEIPT');
 return Object.freeze({replacementId:ID,receiptId,proofSha256:proof.proofSha256,independentReadback:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
// V2 must pair the actual event and consent row in one database statement.
// The deployed event default is transaction time (now()), while the ledger
// uses wall time. Do not widen the trigger or backdate either timestamp.
// Explicit event wall time plus the ledger's existing wall-time default
// eliminates network or review latency between these two inserts.
export const V2_ATOMIC_RESERVATION_SQL=`
WITH reserved AS (
 INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status)
 VALUES($1::uuid,'OPENCLAW',$2,$3,'B001-06 distinct successor (reserved)','BLOCKED')
 ON CONFLICT(source,idempotency_key) DO NOTHING RETURNING id
), receipt AS (
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at)
 SELECT id,$4,'B00106_SUCCESSOR_RESERVED','cst-dev-successor-producer',$5::jsonb,clock_timestamp() FROM reserved
 RETURNING id,job_id,received_at
), consumption AS (
 INSERT INTO ai_task_bridge.b00106_replacement_refresh_consumption
 (proof_domain,replacement_id,receipt_id,proof_sha256,manifest_sha256,prior_confirmation_sha256,candidate_sha,merge_sha,approval_head,approval_pr,review_id,owner_id,reviewed_at,deadline,
  authorization_scope,max_reservations,max_initial_claims,max_failures,max_recovery_claims,max_solutions,max_results,max_final_acks,max_acceptances,global_workers,production_changes)
 SELECT $28,job_id,id,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::timestamptz,$16::timestamptz,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27 FROM receipt
 RETURNING replacement_id,receipt_id
)
SELECT r.id::text AS "receiptId",r.job_id::text AS "successorId",r.received_at AS "receivedAt"
FROM receipt r JOIN consumption c ON c.receipt_id=r.id AND c.replacement_id=r.job_id`;

// Pure parameter builder: no admitted authority and no database operation.
export function v2AtomicReservationParameters({statement:s,proof,plan}={}){
 const i=replacementIdentity(),p=plan?.payload;
 // The same fixed identity, manifest, owner proof and no-grant scope remain
 // mandatory. The deferred database trigger rechecks the entire pair.
 if(s?.kind!==REFRESH_V2||!proof||!plan?.identity||!same(i,plan.identity)||!p||
  plan.reservationSha256!==evidenceHash(p)||p.refreshProofSha256!==proof.proofSha256||
  p.authorizationManifestSha256!==s.manifestSha256||p.refreshProofDomain!==s.kind||
  p.refreshApprovalHead!==proof.approvalHead||p.refreshApprovalPr!==proof.prNumber||
  String(p.refreshReviewId)!==String(proof.reviewId)||p.refreshOwnerId!==proof.ownerId||
  p.refreshReviewedAt!==proof.reviewedAt||p.refreshDeadline!==s.deadline||
  p.refreshDeployedSha!==s.deployedSha||p.refreshConsentBaseSha!==s.consentBaseSha||
  p.grantsClaim!==false||p.grantsExecution!==false||p.grantsAck!==false)fail('ATOMIC_PAIR_BINDING');
 return [i.bridgeJobId,i.externalId,i.idempotencyKey,i.reservationEventId,JSON.stringify(p),
  proof.proofSha256,s.manifestSha256,s.priorConfirmationRecordSha256,s.candidateSha,s.mergeSha,proof.approvalHead,proof.prNumber,proof.reviewId,proof.ownerId,proof.reviewedAt,s.deadline,
  s.authorizationScope,s.maxReservations,s.maxInitialClaims,s.maxFailures,s.maxRecoveryClaims,s.maxSolutions,s.maxResults,s.maxFinalAcks,s.maxAcceptances,s.globalWorkers,s.productionChanges,s.kind];
}
export async function insertV2ReservationAndConsumption({client,proof,authority,plan}={}){
 const statement=await validateRefreshBeforeInsert({client,proof,authority});
 const r=await client.query(V2_ATOMIC_RESERVATION_SQL,v2AtomicReservationParameters({statement,proof,plan}));
 if(r.rowCount!==1||r.rows?.length!==1||r.rows[0].successorId!==ID)fail('ATOMIC_PAIR_RECEIPT');
 return r;
}
// Separate authenticated reader, no retry and no writes.
const scopeKeys=['authorizationScope','maxReservations','maxInitialClaims','maxFailures','maxRecoveryClaims','maxSolutions','maxResults','maxFinalAcks','maxAcceptances','globalWorkers','productionChanges'];
const selectSql=`SELECT to_jsonb(l)->>'proof_domain' AS "proofDomain",replacement_id::text AS "replacementId",receipt_id::text AS "receiptId",proof_sha256 AS "proofSha256",
 manifest_sha256 AS "manifestSha256",prior_confirmation_sha256 AS "priorConfirmationRecordSha256",
 candidate_sha AS "candidateSha",merge_sha AS "mergeSha",approval_head AS "approvalHead",approval_pr AS "approvalPr",
 review_id AS "reviewId",owner_id AS "ownerId",reviewed_at AS "reviewedAt",deadline,
 authorization_scope AS "authorizationScope",max_reservations AS "maxReservations",max_initial_claims AS "maxInitialClaims",
 max_failures AS "maxFailures",max_recovery_claims AS "maxRecoveryClaims",max_solutions AS "maxSolutions",
 max_results AS "maxResults",max_final_acks AS "maxFinalAcks",max_acceptances AS "maxAcceptances",
 global_workers AS "globalWorkers",production_changes AS "productionChanges",consumed_at AS "consumedAt"
 FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE replacement_id=$1::uuid`;
export async function readRefreshConsumptionInTransaction({client,expected,principalRole='ai_task_b00106_observer_dev'}={}){
 if(!client||typeof client.query!=='function'||!['ai_task_b00106_observer_dev',ROLE].includes(principalRole))fail('SCOPED_READER_REQUIRED');
 const domain=expected?.proofDomain??REFRESH_V1;
 if(!validRefreshDomain(domain))fail('PROOF_DOMAIN');
 const q=await client.query(`SELECT current_user AS actor,session_user AS login,current_setting('transaction_read_only') AS ro,
  r.rolcanlogin AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
   AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)
   AND (r.rolname<>'ai_task_b00106_observer_dev' OR (r.rolvaliduntil IS NOT NULL AND r.rolvaliduntil>CASE WHEN $2::boolean THEN clock_timestamp() ELSE $1::timestamptz END)) AS scoped,
  c.relrowsecurity AND c.relforcerowsecurity AS rls,has_table_privilege(current_user,c.oid,'SELECT') AS sel,
  has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES') OR
  has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN') OR
  has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS extra
  FROM pg_roles r,pg_class c WHERE r.rolname=current_user AND c.oid='ai_task_bridge.b00106_replacement_refresh_consumption'::regclass`,[expected?.deadline,domain===REFRESH_V2]);
 const a=q.rows?.[0];
 if(q.rowCount!==1||a.actor!==principalRole||a.login!==principalRole||a.ro!=='on'||a.scoped!==true||a.rls!==true||a.sel!==true||a.extra!==false)fail('READ_ONLY_PRINCIPAL');
 const r=await client.query(selectSql,[ID]),raw=r.rows?.[0];
 if(r.rowCount!==1||!raw||!matchesRefreshLedgerDomain(domain,raw.proofDomain))fail('EXACT_READBACK');
 const row={...raw,approvalPr:Number(raw.approvalPr),reviewId:Number(raw.reviewId),ownerId:Number(raw.ownerId),
  reviewedAt:new Date(raw.reviewedAt).toISOString(),deadline:new Date(raw.deadline).toISOString()};
 if(!Number.isSafeInteger(row.approvalPr)||!Number.isSafeInteger(row.reviewId)||!Number.isSafeInteger(row.ownerId)||
  row.replacementId!==ID||row.receiptId!==expected?.receiptId||row.proofSha256!==expected?.proofSha256||
  row.manifestSha256!==expected?.manifestSha256||row.priorConfirmationRecordSha256!==expected?.priorConfirmationRecordSha256||
  row.candidateSha!==expected?.candidateSha||row.mergeSha!==expected?.mergeSha||row.approvalHead!==expected?.approvalHead||
  row.approvalPr!==expected?.approvalPr||row.reviewId!==expected?.reviewId||row.ownerId!==expected?.ownerId||
  row.reviewedAt!==expected?.reviewedAt||row.deadline!==expected?.deadline||
  scopeKeys.some(k=>row[k]!==expected?.[k])||!validRefreshConsumptionWindow(domain,row.reviewedAt,row.deadline,raw.consumedAt))fail('EXACT_READBACK');
 return Object.freeze({...row,consumedAt:new Date(raw.consumedAt).toISOString(),independentReadback:true,
  grantsClaim:false,grantsExecution:false,grantsAck:false});
}
export async function readRefreshConsumption({client,expected}={}){
 requireSuccessorDirectTls(client,ROLE);let begun=false;
 try{await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  const result=await readRefreshConsumptionInTransaction({client,expected,principalRole:ROLE});
  await client.query('ROLLBACK');begun=false;return result;
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}

export function refreshConsumptionExpectedFromReservation(event){
 const p=event?.payload;
 if(!p||!validRefreshDomain(p.refreshProofDomain)||event.kind!=='B00106_SUCCESSOR_RESERVED'||p.version!==2||
  p.scope!=='CST-DEV-B00106-REPLACEMENT-REFRESH'||
  !/^[a-f0-9]{40}$/.test(p.refreshDeployedSha??'')||! /^[a-f0-9]{40}$/.test(p.refreshConsentBaseSha??''))
  fail('REFRESH_RESERVATION_REQUIRED');
 return Object.freeze({
  receiptId:event.id,proofDomain:p.refreshProofDomain,proofSha256:p.refreshProofSha256,manifestSha256:p.authorizationManifestSha256,
  priorConfirmationRecordSha256:p.priorConfirmationRecordSha256,candidateSha:p.candidateSha,mergeSha:p.mergeSha,
  approvalHead:p.refreshApprovalHead,approvalPr:p.refreshApprovalPr,reviewId:p.refreshReviewId,
  ownerId:p.refreshOwnerId,reviewedAt:p.refreshReviewedAt,deadline:p.refreshDeadline,
  authorizationScope:p.authorizationScope,maxReservations:p.maxReservations,maxInitialClaims:p.maxInitialClaims,
  maxFailures:p.maxFailures,maxRecoveryClaims:p.maxRecoveryClaims,maxSolutions:p.maxSolutions,
  maxResults:p.maxResults,maxFinalAcks:p.maxFinalAcks,maxAcceptances:p.maxAcceptances,
  globalWorkers:p.globalWorkers,productionChanges:p.productionChanges
 });
}
