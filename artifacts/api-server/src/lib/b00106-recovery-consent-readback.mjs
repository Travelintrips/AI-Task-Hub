// Server-internal, read-only reconciliation for the recovery generation.
// No worker or claim authorization; this does not replace producer CAS.
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {isB00106SuccessorLiveEnabled} from './b00106-successor-runtime-gate.mjs';
import {requireSuccessorDirectTls} from './b00106-successor-db-client.mjs';
import {requireCurrentSuccessorAuthorization,requireCurrentReplacementOtpAuthorization,requireCurrentReplacementStateAuthorization,requireCurrentBlockedReservationAuthorization} from './b00106-successor-checkpoint-client.mjs';
import {SUCCESSOR_ACTION,successorAuthorizationManifest,inspectSuccessorReservationIntent} from './b00106-successor-reservation.mjs';
import {REPLACEMENT_ACTION,REPLACEMENT_ID,buildReplacementGenerationProposal} from './b00106-replacement-generation.mjs';
import {readRuntimeRefreshReview} from './b00106-refresh-review-dispatch.mjs';
import {runtimeRefreshDomain} from './b00106-refresh-domain.mjs';
import {readRefreshConsumption,refreshConsumptionExpectedFromReservation} from './b00106-refresh-consumption.mjs';

const ACTION='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
const ROLE='ai_task_b00106_owner_approval_reader_dev';
const fail=x=>{throw Error('B00106_RECOVERY_CONSENT_READBACK_'+x)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=x=>createHash('sha256').update(canonicalJson(x)).digest('hex');
const common=['job_id','action','historical_receipt_sha256','snapshot_sha256',
 'candidate_sha','review_evidence_sha256','ticket_sha256','issue_nonce_sha256'];
const attemptFields=[...common,'consent_sha256','otp_attempt_sha256'];
const issueFields=[...common,'owner_session_sha256','issued_at','expires_at','created_at'];
const exact=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===fields.slice().sort().join('|');
function time(v){const n=Date.parse(v instanceof Date?v.toISOString():v);
 if(!Number.isFinite(n))fail('INVALID_TIME');return n}
function normalize(record,fields){
 if(!exact(record,fields))fail('EXACT_LEDGER_ROW_REQUIRED');
 return Object.fromEntries(fields.map(k=>[k,record[k] instanceof Date?record[k].toISOString():record[k]]));
}

/** Pure consistency check; inputs alone are not proof of authenticated origin. */
function inspectGenerationConsent({issue,attempt,confirmation,checkpoint,reviewEvidence,dbObservedAt}={},action=ACTION){
 const i=normalize(issue,issueFields),a=normalize(attempt,[...attemptFields,'attempted_at']),
 c=normalize(confirmation,[...attemptFields,'confirmed_at']);
 const observed=time(dbObservedAt),issued=time(i.issued_at),expires=time(i.expires_at),
 created=time(i.created_at),attempted=time(a.attempted_at),confirmed=time(c.confirmed_at);
 if(i.job_id!==B006_RECLAIM_BRIDGE||i.action!==action||
 !/^[a-f0-9]{40}$/.test(i.candidate_sha??'')||
 [...common.slice(2).filter(k=>k!=='candidate_sha'),'owner_session_sha256'].some(k=>!hex(i[k]))||
 common.some(k=>a[k]!==i[k]||c[k]!==i[k])||
 ['consent_sha256','otp_attempt_sha256'].some(k=>!hex(a[k])||a[k]!==c[k]))
  fail('LEDGER_BINDING_MISMATCH');
 if(expires<=issued||expires-issued>300000||created<issued||created>=expires||
 attempted<created||attempted>=expires||confirmed<attempted||confirmed>=expires||confirmed>observed)
  fail('LEDGER_CHRONOLOGY_MISMATCH');
 if(!checkpoint||checkpoint.sourceCommit!==POSTNATIVE_SOURCE||
 checkpoint.snapshotSha256!==i.snapshot_sha256||
 checkpoint.historicalCustodianReceiptSha256!==i.historical_receipt_sha256||
 Math.abs(time(checkpoint.dbObservedAt)-observed)>5000)
  fail('CURRENT_CHECKPOINT_MISMATCH');
 if(!reviewEvidence||reviewEvidence.headSha!==i.candidate_sha||
 reviewEvidence.ciHeadSha!==i.candidate_sha||reviewEvidence.state!=='APPROVED'||
 reviewEvidence.ciConclusion!=='success'||typeof reviewEvidence.author!=='string'||
 typeof reviewEvidence.reviewer!=='string'||
 reviewEvidence.author.toLowerCase()===reviewEvidence.reviewer.toLowerCase()||
 time(reviewEvidence.reviewedAt)>issued||sha(reviewEvidence)!==i.review_evidence_sha256)
  fail('CURRENT_REVIEW_MISMATCH');
 return Object.freeze({kind:'B00106_RECOVERY_CONSENT_LINEAGE_READBACK',
  bridgeJobId:B006_RECLAIM_BRIDGE,action,sourceCommit:POSTNATIVE_SOURCE,
  candidateSha:i.candidate_sha,snapshotSha256:i.snapshot_sha256,
  historicalReceiptSha256:i.historical_receipt_sha256,reviewEvidenceSha256:i.review_evidence_sha256,
  consentSha256:a.consent_sha256,issueNonceSha256:i.issue_nonce_sha256,
  confirmationRecordSha256:sha(c),confirmedAt:new Date(confirmed).toISOString(),
  dbObservedAt:new Date(observed).toISOString(),exactLedgerBinding:true,
  // This function cannot establish the origin of its inputs or assert the
  // new claim still has an atomic fence. No expired receipt is renewed.
  independentDbAuthenticated:false,reviewAuthenticated:false,
  grantsClaim:false,grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_ATOMIC_PRODUCER_AND_RECEIVER_BINDING_REQUIRED'});
}

export const inspectB00106RecoveryConsent=input=>inspectGenerationConsent(input,ACTION);

// Convert the exact three new-action ledger records into a source-only
// producer intent. The manifest digest, rather than the old checkpoint
// digest, is the new snapshot binding. Never accept an old action receipt.
export function inspectB00106SuccessorConsent({authorizationManifest,historicalReceiptSha256,
 dbObservedAt,reviewEvidence,issue,attempt,confirmation}={}){
 const m=successorAuthorizationManifest(authorizationManifest);
 const lineage=inspectGenerationConsent({issue,attempt,confirmation,reviewEvidence,dbObservedAt,
  checkpoint:{sourceCommit:POSTNATIVE_SOURCE,snapshotSha256:m.manifestSha256,
   historicalCustodianReceiptSha256:historicalReceiptSha256,dbObservedAt}},SUCCESSOR_ACTION);
 if(lineage.candidateSha!==m.manifest.candidateSha||lineage.reviewEvidenceSha256!==m.manifest.reviewEvidenceSha256)
  fail('SUCCESSOR_MANIFEST_REVIEW_MISMATCH');
 const intent=Object.freeze({...authorizationManifest,consentSha256:lineage.consentSha256,
  issueNonceSha256:lineage.issueNonceSha256,issuedAt:new Date(time(issue.issued_at)).toISOString(),
  confirmedAt:lineage.confirmedAt,expiresAt:new Date(time(issue.expires_at)).toISOString()});
 const plan=inspectSuccessorReservationIntent(intent,dbObservedAt);
 if(plan.payload.authorizationManifestSha256!==lineage.snapshotSha256)fail('SUCCESSOR_MANIFEST_MISMATCH');
 return Object.freeze({kind:'B00106_SUCCESSOR_CONSENT_READBACK_SOURCE_ONLY',intent,
  manifestSha256:m.manifestSha256,confirmationRecordSha256:lineage.confirmationRecordSha256,
  successorId:m.manifest.successorId,exactLedgerBinding:true,independentDbAuthenticated:false,
  reviewAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}

// Replacement deliberately stays a structural, source-only consent binding.
// Rebuild the proposal from the exact archive, not a caller-supplied digest.
// The existing OTP chronology and three-row validation are reused unchanged.
// This does not authenticate review, archive, DB or Owner origin and must not
// be accepted by the existing V4 writer, claim, or receiver as authority.
export function inspectB00106ReplacementConsent({scope,archive,reviewEvidence,exclusionSha256,
 dbObservedAt,issue,attempt,confirmation}={}){
 const proposal=buildReplacementGenerationProposal({scope,archive,review:{
  candidateSha:reviewEvidence?.headSha,reviewEvidenceSha256:sha(reviewEvidence??null),exclusionSha256}});
 const m=proposal.manifest;
 if(Math.abs(time(archive.observedAt)-time(dbObservedAt))>5000||
  time(issue?.issued_at)<time(archive.disposition.receivedAt))fail('REPLACEMENT_ARCHIVE_NOT_CURRENT');
 const lineage=inspectGenerationConsent({issue,attempt,confirmation,reviewEvidence,dbObservedAt,
  checkpoint:{sourceCommit:POSTNATIVE_SOURCE,snapshotSha256:proposal.manifestSha256,
   historicalCustodianReceiptSha256:m.archivedReceiptSha256,dbObservedAt:archive.observedAt}},REPLACEMENT_ACTION);
 if(lineage.candidateSha!==m.candidateSha||lineage.reviewEvidenceSha256!==m.reviewEvidenceSha256)
  fail('REPLACEMENT_MANIFEST_REVIEW_MISMATCH');
 return Object.freeze({kind:'B00106_REPLACEMENT_CONSENT_READBACK_SOURCE_ONLY',
  action:REPLACEMENT_ACTION,operationId:m.operationId,callbackId:m.callbackId,
  parentBridgeId:m.parentBridgeId,archivedSuccessorId:m.archivedSuccessorId,
  manifestSha256:proposal.manifestSha256,confirmationRecordSha256:lineage.confirmationRecordSha256,
  exactLedgerBinding:true,sourceOnly:true,independentDbAuthenticated:false,reviewAuthenticated:false,
  authorityAuthenticated:false,grantsReservation:false,grantsClaim:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,releaseDecision:'NO_GO'});
}

/** Reuse the existing dedicated approval reader; never call a write port. */
async function readGenerationConsent({client,checkpoint,reviewEvidence,authorizationManifest,historicalReceiptSha256,scope,archive,exclusionSha256,liveReplacement=false,forClaim=false,forReservation=false}={},action=ACTION){
 if(forClaim&&forReservation)fail('REPLACEMENT_AUTHORITY_SCOPE_MISMATCH');
 const auth=forClaim?requireCurrentReplacementStateAuthorization:forReservation?requireCurrentBlockedReservationAuthorization:requireCurrentReplacementOtpAuthorization;
 const current=liveReplacement?auth({checkpoint,reviewEvidence}):null;
 if(forReservation&&(!liveReplacement||checkpoint.replacementAbsenceVerified!==true))fail('REPLACEMENT_ABSENCE_REQUIRED');
 if(forClaim&&(!liveReplacement||checkpoint.replacementStatus!=='BLOCKED'))fail('REPLACEMENT_CLAIM_STATE_REQUIRED');
 if(liveReplacement&&(action!==REPLACEMENT_ACTION||!current))fail('REPLACEMENT_RUNTIME_UNMOUNTED');
 if(liveReplacement)requireSuccessorDirectTls(client,ROLE);
 if(action===REPLACEMENT_ACTION&&!liveReplacement&&!(process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development'&&
  process.env.NODE_TEST_CONTEXT==='child-v8'&&process.env.B00106_SUCCESSOR_OTP_FIXTURE_ENABLED==='true'&&
  process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED==='true'&&process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY==='true'))
  fail('REPLACEMENT_RUNTIME_UNMOUNTED');
 if(action===SUCCESSOR_ACTION&&!isB00106SuccessorLiveEnabled()&&!(process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development'&&
 process.env.NODE_TEST_CONTEXT==='child-v8'&&process.env.B00106_SUCCESSOR_OTP_FIXTURE_ENABLED==='true'))fail('SUCCESSOR_RUNTIME_UNMOUNTED');
 if(!client||typeof client.query!=='function')fail('DEDICATED_READER_REQUIRED');
 let began=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');began=true;
  const principal=await client.query("SELECT current_user AS actor,session_user AS login,current_setting('transaction_read_only') AS readonly,coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls,NOT(r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication) AS scoped FROM pg_roles r WHERE r.rolname=current_user");
  const p=principal?.rows?.[0];
  if(principal?.rowCount!==1||p?.actor!==ROLE||p.login!==ROLE||p.readonly!=='on'||p.tls!==true||p.scoped!==true)
   fail('EXACT_READ_ONLY_PRINCIPAL_REQUIRED');
  // Replacement fixture must never read hosted postgres, even with flags.
  if(action===REPLACEMENT_ACTION&&!liveReplacement){
   const q=await client.query(`SELECT current_database() AS db,
    current_setting('cst.b00106_successor_fixture',true) AS marker,
    (inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet) OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS local,
    current_setting('transaction_isolation') AS isolation`);
   const d=q.rows?.[0];
   if(q.rowCount!==1||d?.db!=='b00106_successor_registry_qa'||d.marker!=='DISPOSABLE_REGISTRY_ONLY'||
    d.local!==true||d.isolation!=='repeatable read')fail('REPLACEMENT_DISPOSABLE_READER_REQUIRED');
  }
  const matrix=await client.query("SELECT c.relrowsecurity AND c.relforcerowsecurity AS rls,has_any_column_privilege(current_user,c.oid,'SELECT') AS sel,has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') OR CASE WHEN current_setting('server_version_num')::int>=170000 THEN has_table_privilege(current_user,c.oid,'MAINTAIN') ELSE false END AS extra FROM pg_class c WHERE c.oid IN ('ai_task_bridge.b00106_recovery_otp_issues'::regclass,'ai_task_bridge.b00106_recovery_otp_attempts'::regclass,'ai_task_bridge.b00106_recovery_otp_confirmations'::regclass)");
  if(matrix.rowCount!==3||matrix.rows.some(x=>x.rls!==true||x.sel!==true||x.extra!==false))
   fail('READ_ONLY_LEDGER_GRANTS_REQUIRED');
  const records={};
  // V4 permits multiple expired issue/attempt generations, but exactly
  // one confirmation per action. Read its nonce FIRST and bind both other
  // records to that nonce, never to the most recently issued ticket.
  for(const [key,table,fields] of [['confirmation','confirmations',[...attemptFields,'confirmed_at']],
   ['issue','issues',issueFields],['attempt','attempts',[...attemptFields,'attempted_at']]]){
   const q=await client.query('SELECT '+fields.join(',')+' FROM ai_task_bridge.b00106_recovery_otp_'+table+
     ' WHERE job_id=$1::uuid AND action=$2::text'+((action===SUCCESSOR_ACTION||action===REPLACEMENT_ACTION)&&key!=='confirmation'?' AND issue_nonce_sha256=$3::text':'')+' LIMIT 2',
     [B006_RECLAIM_BRIDGE,action,...((action===SUCCESSOR_ACTION||action===REPLACEMENT_ACTION)&&key!=='confirmation'?[records.confirmation.issue_nonce_sha256]:[])]);
   if(q.rowCount!==1||q.rows.length!==1)fail('EXACT_'+key.toUpperCase()+'_REQUIRED');
   records[key]=q.rows[0];
  }
  const clock=await client.query('SELECT clock_timestamp() AS observed_at');
  if(clock.rowCount!==1)fail('DB_CLOCK_REQUIRED');
  const dbObservedAt=clock.rows[0].observed_at;
  let result;
  if(liveReplacement){
   const m=current.manifest;
   if(time(records.issue.issued_at)<time(checkpoint.archivedDispositionAt))fail('REPLACEMENT_ARCHIVE_NOT_CURRENT');
   const lineage=inspectGenerationConsent({...records,reviewEvidence,dbObservedAt,checkpoint:{
    sourceCommit:POSTNATIVE_SOURCE,snapshotSha256:current.manifestSha256,
    historicalCustodianReceiptSha256:m.archivedReceiptSha256,dbObservedAt:checkpoint.dbObservedAt}},REPLACEMENT_ACTION);
   if(lineage.candidateSha!==m.candidateSha||lineage.reviewEvidenceSha256!==m.reviewEvidenceSha256)
    fail('REPLACEMENT_MANIFEST_REVIEW_MISMATCH');
   auth({checkpoint,reviewEvidence});
   if(forClaim&&lineage.confirmationRecordSha256!==current.reservation.payload.confirmationRecordSha256)fail('REPLACEMENT_RESERVED_LEDGER_CHANGED');
   result=Object.freeze({kind:'B00106_REPLACEMENT_CONSENT_READBACK_SOURCE_ONLY',
    action:REPLACEMENT_ACTION,operationId:REPLACEMENT_ID,manifestSha256:current.manifestSha256,
    confirmationRecordSha256:lineage.confirmationRecordSha256,
    consentSha256:lineage.consentSha256,issueNonceSha256:lineage.issueNonceSha256,
    issuedAt:new Date(time(records.issue.issued_at)).toISOString(),expiresAt:new Date(time(records.issue.expires_at)).toISOString(),
    confirmedAt:lineage.confirmedAt,exactLedgerBinding:true,independentDbAuthenticated:true,reviewAuthenticated:true,
    grantsClaim:false,grantsExecution:false,grantsAck:false});
  }else result=action===REPLACEMENT_ACTION?inspectB00106ReplacementConsent({...records,scope,archive,reviewEvidence,exclusionSha256,dbObservedAt}):action===SUCCESSOR_ACTION?inspectB00106SuccessorConsent({...records,authorizationManifest,
   historicalReceiptSha256,reviewEvidence,dbObservedAt}):inspectB00106RecoveryConsent({...records,checkpoint,reviewEvidence,dbObservedAt});
  await client.query('ROLLBACK');began=false;
  return Object.freeze({...result,readerPrincipalAndLedgerGrantsChecked:true});
 }finally{if(began)await client.query('ROLLBACK').catch(()=>{})}
}

export const readB00106RecoveryConsent=input=>readGenerationConsent(input,ACTION);
const authenticatedSuccessorConsent=new WeakMap();
export async function readB00106AuthenticatedSuccessorConsent({client,checkpoint,reviewEvidence,authorizationManifest}={}){
 if(!isB00106SuccessorLiveEnabled())fail('SUCCESSOR_RUNTIME_UNMOUNTED');
 requireSuccessorDirectTls(client,ROLE);
 const current=requireCurrentSuccessorAuthorization({checkpoint,reviewEvidence,authorizationManifest});
 const raw=await readGenerationConsent({client,authorizationManifest,
  historicalReceiptSha256:current.checkpoint.historicalReceiptSha256,reviewEvidence},SUCCESSOR_ACTION);
 const proof=Object.freeze({...raw,independentDbAuthenticated:true,reviewAuthenticated:true});
 authenticatedSuccessorConsent.set(proof,{checkpoint,reviewEvidence,authorizationManifest});return proof;
}
export function requireAuthenticatedSuccessorConsent(proof){
 const authority=authenticatedSuccessorConsent.get(proof);
 if(!isB00106SuccessorLiveEnabled()||!authority)fail('AUTHENTICATED_SUCCESSOR_CONSENT_REQUIRED');
 requireCurrentSuccessorAuthorization(authority);
 return proof;
}

const authenticatedReplacementRefreshConsent=new WeakMap();
export async function readB00106ReplacementRefreshReviewFromCheckpoint({checkpoint}={}){
 const e=process.env,m=checkpoint?.manifest,pr=Number(e.B00106_REPLACEMENT_REFRESH_CONSENT_PR),head=e.B00106_REPLACEMENT_REFRESH_CONSENT_HEAD,deadline=e.B00106_REPLACEMENT_REFRESH_DEADLINE,deployedSha=e.B00106_REPLACEMENT_REFRESH_DEPLOYED_SHA,consentBaseSha=e.B00106_REPLACEMENT_REFRESH_CONSENT_BASE_SHA;
 if(!m||!Number.isSafeInteger(pr)||pr<1||typeof head!=='string'||!/^[a-f0-9]{40}$/.test(head)||
  typeof deadline!=='string'||typeof deployedSha!=='string'||!/^[a-f0-9]{40}$/.test(deployedSha)||
  typeof consentBaseSha!=='string'||!/^[a-f0-9]{40}$/.test(consentBaseSha))fail('REFRESH_CONSENT_PR_BINDING_REQUIRED');
 const expected={kind:runtimeRefreshDomain(),purpose:'master483-job05-b00106',
  intent:'AUTHORIZE_ONE_BLOCKED_REPLACEMENT_AND_ONE_RECOVERY_TO_FINAL_ACK',
  authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
  maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,
  globalWorkers:false,productionChanges:false,environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',
  batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',jobKey:'B001-06',parentJobId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',
  archivedJobId:'279452c5-0ba9-4ddc-8666-b4bd6aa58819',replacementJobId:REPLACEMENT_ID,
  priorCandidateSha:'52390b9007385ae152372f51cb05b5a50bec763b',priorManifestSha256:'1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a',
  priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',
  priorHistoricalReceiptSha256:'d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb',
  deployedSha,consentBaseSha,candidateSha:checkpoint.candidateSha,mergeSha:checkpoint.mergeSha,manifestSha256:checkpoint.manifestSha256,
  exclusionSha256:m.exclusionSha256,reviewEvidenceSha256:m.reviewEvidenceSha256,parentHistorySha256:m.parentHistorySha256,
  archiveHistorySha256:m.archivedHistorySha256,predecessorAcceptanceSha256:m.predecessorAcceptanceSha256,deadline};
 return readRuntimeRefreshReview({expected,prNumber:pr,approvalHead:head});
}
export async function readB00106AuthenticatedReplacementRefreshConsent({client,checkpoint,reviewEvidence}={}){
 const current=requireCurrentReplacementStateAuthorization({checkpoint,reviewEvidence});
 const reservation=current.reservation,p=reservation?.payload;
 if(!reservation||p?.version!==2||p.scope!=='CST-DEV-B00106-REPLACEMENT-REFRESH'||!reservation.refreshConsumption?.independentReadback)fail('REFRESH_RESERVATION_READBACK_REQUIRED');
 const expected=refreshConsumptionExpectedFromReservation({id:reservation.receiptId,kind:'B00106_SUCCESSOR_RESERVED',payload:p});
 const consumption=await readRefreshConsumption({client,expected});
 if(!reservation.refreshConsumption||!sameRefreshConsumption(consumption,reservation.refreshConsumption))fail('INDEPENDENT_REFRESH_READBACK_CHANGED');
 const proof=Object.freeze({kind:'B00106_REPLACEMENT_REFRESH_CONSENT_READBACK',reservationReceiptId:reservation.receiptId,
  reservationSha256:reservation.reservationSha256,refreshProofSha256:p.refreshProofSha256,
  priorConfirmationRecordSha256:p.priorConfirmationRecordSha256,confirmationRecordSha256:p.priorConfirmationRecordSha256,
  deployedSha:p.refreshDeployedSha,consentBaseSha:p.refreshConsentBaseSha,
  manifestSha256:p.authorizationManifestSha256,authorizationScope:p.authorizationScope,refreshConsumption:consumption,
  independentDbAuthenticated:true,reviewAuthenticated:true,reviewAuthenticatedAtReservation:true,grantsClaim:false,grantsExecution:false,grantsAck:false});
 authenticatedReplacementRefreshConsent.set(proof,{checkpoint,reviewEvidence,consumption});return proof;
}
function sameRefreshConsumption(a,b){
 const keys=['replacementId','receiptId','proofDomain','proofSha256','manifestSha256','priorConfirmationRecordSha256','candidateSha','mergeSha',
  'approvalHead','approvalPr','reviewId','ownerId','reviewedAt','deadline','authorizationScope','maxReservations','maxInitialClaims',
  'maxFailures','maxRecoveryClaims','maxSolutions','maxResults','maxFinalAcks','maxAcceptances','globalWorkers','productionChanges'];
 return !!a&&!!b&&a.independentReadback===true&&b.independentReadback===true&&keys.every(k=>a[k]===b[k])&&
  a.grantsClaim===false&&a.grantsExecution===false&&a.grantsAck===false&&b.grantsClaim===false&&b.grantsExecution===false&&b.grantsAck===false;
}
export function requireAuthenticatedReplacementRefreshConsent(proof){
 const authority=authenticatedReplacementRefreshConsent.get(proof);if(!authority)fail('AUTHENTICATED_REFRESH_CONSENT_REQUIRED');
 const current=requireCurrentReplacementStateAuthorization(authority);
 if(current.reservation?.receiptId!==proof.reservationReceiptId||current.reservation?.reservationSha256!==proof.reservationSha256||
  current.reservation?.payload?.refreshProofSha256!==proof.refreshProofSha256||
  current.reservation?.payload?.refreshDeployedSha!==proof.deployedSha||
  current.reservation?.payload?.refreshConsentBaseSha!==proof.consentBaseSha||
  proof.refreshConsumption?.independentReadback!==true)fail('REFRESH_CONSENT_CHANGED');
 if(proof.reviewAuthenticated!==true||proof.reviewAuthenticatedAtReservation!==true||
  !sameRefreshConsumption(authority.consumption,proof.refreshConsumption)||
  authority.consumption?.independentReadback!==true)fail('REFRESH_CONSENT_LEDGER_CHANGED');
 return proof;
}

export const readB00106SuccessorConsentFixture=async input=>{
 if(!(process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development'&&process.env.NODE_TEST_CONTEXT==='child-v8'&&
   process.env.B00106_SUCCESSOR_OTP_FIXTURE_ENABLED==='true'))fail('SUCCESSOR_RUNTIME_UNMOUNTED');
 return readGenerationConsent(input,SUCCESSOR_ACTION);
};
// Reads the actual committed three-row snapshot, but only in the marked
// disposable database. Synthetic review/archive input remains unauthenticated.
export const readB00106ReplacementConsentFixture=input=>readGenerationConsent(input,REPLACEMENT_ACTION);

// Only an authenticated current root checkpoint and exact independent TLS
// three-row read can populate this admission capability. No fixture fallback.
const authenticatedReplacementConsent=new WeakMap();
export async function readB00106AuthenticatedReplacementConsent({client,checkpoint,reviewEvidence,forClaim=false,forReservation=false}={}){
 const result=await readGenerationConsent({client,checkpoint,reviewEvidence,liveReplacement:true,forClaim,forReservation},REPLACEMENT_ACTION);
 authenticatedReplacementConsent.set(result,{checkpoint,reviewEvidence,forClaim,forReservation});
 return result;
}
export function requireAuthenticatedReplacementConsent(proof,{forClaim=false}={}){
 const authority=authenticatedReplacementConsent.get(proof);
 if(!authority||authority.forClaim!==forClaim)fail('AUTHENTICATED_REPLACEMENT_CONSENT_REQUIRED');
 const current=(forClaim?requireCurrentReplacementStateAuthorization:authority.forReservation?requireCurrentBlockedReservationAuthorization:requireCurrentReplacementOtpAuthorization)(authority);
 if(proof.manifestSha256!==current.manifestSha256)fail('REPLACEMENT_CONSENT_MANIFEST_CHANGED');
 return current;
}
