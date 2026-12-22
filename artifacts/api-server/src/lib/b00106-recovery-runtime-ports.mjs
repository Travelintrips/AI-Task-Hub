import {matchesRefreshLedgerDomain} from './b00106-refresh-domain.mjs';
// DEV-only real port composition. Reuses existing TLS, SMTP and rate roles;
// host snapshot contains hashes only, and GitHub evidence is public/read-only.
import {isB00106RecoveryLiveEnabled} from './b00106-recovery-runtime-gate.mjs';
import {createB00106OwnerRuntimePorts} from './b00106-owner-runtime-ports.mjs';
import {connectB00106ApprovalReader} from './b00106-owner-approval-reader-tls-client.mjs';
import {inspectRefreshApprovalReaderSettings,refreshRuntimePortSurface} from './b00106-refresh-runtime-ports.mjs';
import {b00106GenerationMailPurpose} from './b00106-owner-smtp-mail.mjs';
import {connectB00106ConsentClient} from './b00106-owner-confirmed-consent-db.mjs';
import {readB00106RecoveryGithubReview,refreshExactB00106RecoveryGithubReview} from './b00106-recovery-github-review.mjs';
import {readB00106RecoveryHostCheckpoint} from './b00106-recovery-snapshot-client.mjs';
import {readB00106RecoveryConsent,readB00106AuthenticatedSuccessorConsent,readB00106AuthenticatedReplacementConsent,readB00106ReplacementRefreshReviewFromCheckpoint} from './b00106-recovery-consent-readback.mjs';
import {isB00106SuccessorLiveEnabled,successorReviewSettings,isB00106ReplacementLiveEnabled,isB00106ReplacementRefreshLiveEnabled} from './b00106-successor-runtime-gate.mjs';
import {readB00106SuccessorHostCheckpoint,deriveSuccessorManifest,requireCurrentSuccessorAuthorization,readB00106ReplacementOtpHostCheckpoint,readB00106ReplacementBlockedReservationCheckpoint,requireCurrentBlockedReservationAuthorization} from './b00106-successor-checkpoint-client.mjs';
import {SUCCESSOR_ACTION,inspectSuccessorReservationIntent,reserveSuccessorFromAuthenticatedConsent,reserveReplacementFromAuthenticatedRefresh} from './b00106-successor-reservation.mjs';
import {requireSuccessorDirectTls,connectSuccessorRuntimeWriter} from './b00106-successor-db-client.mjs';
import {replacementOtpPolicy,requireReplacementReissueLayout} from './b00106-replacement-reissue-policy.mjs';
import {REPLACEMENT_ACTION,REPLACEMENT_ID} from './b00106-replacement-generation.mjs';
import {reconcileBlockedReservationOnce,withClosedClient} from './b00106-blocked-reservation-flow.mjs';
const ROLES=['ai_task_b00106_v2_owner_issuer_dev','ai_task_b00106_owner_approval_reader_dev','ai_task_b00106_consent_writer_dev'];
const TABLES=['issues','attempts','confirmations'].map(x=>'ai_task_bridge.b00106_recovery_otp_'+x);
const fail=x=>{throw Error('B00106_RECOVERY_RUNTIME_'+x)};
const readinessSql=`SELECT r.rolname,n.nspname||'.'||c.relname AS table_name,
 r.rolcanlogin AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
 AND r.rolconnlimit=CASE WHEN r.rolname=$3 THEN 2 ELSE 1 END AS scoped,
 c.relrowsecurity AND c.relforcerowsecurity AS rls,
 has_any_column_privilege(r.rolname,c.oid,'INSERT') AS ins,
 has_any_column_privilege(r.rolname,c.oid,'SELECT') AS sel,
 has_any_column_privilege(r.rolname,c.oid,'UPDATE,REFERENCES') OR
 has_table_privilege(r.rolname,c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN') OR
 has_schema_privilege(r.rolname,'ai_task_bridge','CREATE') AS extra
 FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE r.rolname=ANY($1::text[]) AND c.oid IN (SELECT unnest($2::text[])::regclass)`;

// Internal read-only state projection; callers own the dedicated TLS reader.
export async function readB00106SuccessorGenerationState(c){return readGenerationState(c,SUCCESSOR_ACTION)}
export async function readB00106ReplacementGenerationState(c,{cooldown=false}={}){return readGenerationState(c,REPLACEMENT_ACTION,cooldown)}
async function readGenerationState(c,action,cooldown=false){
 const q=(await c.query(`WITH active AS (
     SELECT issue_nonce_sha256,expires_at FROM ai_task_bridge.b00106_recovery_otp_issues
     WHERE job_id=$1::uuid AND action=$2 AND expires_at>statement_timestamp()
    )
    SELECT (SELECT count(*)::int FROM active) AS issues,
     (SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_attempts a JOIN active i USING(issue_nonce_sha256) WHERE a.job_id=$1::uuid AND a.action=$2) AS attempts,
     (SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE job_id=$1::uuid AND action=$2) AS confirmations,
     (SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_issues WHERE job_id=$1::uuid AND action=$2) AS total_issues,
     (SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE job_id=$1::uuid AND action=$2) AS total_attempts,
     (SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_issues WHERE job_id=$1::uuid AND action=$2 AND issued_at>statement_timestamp()-interval '15 minutes') AS recent_issues,
     (SELECT max(expires_at) FROM active) AS active_expires_at`,['978fd789-c82f-487a-8a6c-ba5039f0bf5c',action])).rows[0];
 if(!q||![q.issues,q.attempts,q.confirmations].every(x=>x===0||x===1)||q.attempts>q.issues||
 !Number.isSafeInteger(q.total_issues)||q.total_issues<q.issues||q.confirmations>q.total_issues||
 (q.issues===1)!==(q.active_expires_at instanceof Date))fail('GENERATION_STATE_INVALID');
 const {total_attempts,recent_issues,...rest}=q;
 if(action===REPLACEMENT_ACTION)replacementOtpPolicy({...rest,total_attempts,...(cooldown?{recent_issues}:{})});
 return Object.freeze({...rest,...(action===REPLACEMENT_ACTION?{total_attempts,...(cooldown?{recent_issues}:{})}:{}),active_expires_at:q.active_expires_at?.toISOString()??null});
}

function createRefreshApprovalReaderPort(env) {
 if(!isB00106ReplacementRefreshLiveEnabled(env))return Object.freeze({});
 const settings=inspectRefreshApprovalReaderSettings(env);
 return settings?Object.freeze({withApprovalReader:()=>connectB00106ApprovalReader({settings})}):Object.freeze({});
}

function createRuntimePorts(successor=false,replacement=false){
 const e=process.env;
 if(!(replacement?isB00106ReplacementLiveEnabled(e):successor?isB00106SuccessorLiveEnabled(e):isB00106RecoveryLiveEnabled(e)))return Object.freeze({});
 const action=replacement?REPLACEMENT_ACTION:successor?SUCCESSOR_ACTION:'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
 const refreshOnly=replacement&&isB00106ReplacementRefreshLiveEnabled(e);
 const base=refreshOnly?createRefreshApprovalReaderPort(e):createB00106OwnerRuntimePorts();
 if(!base.withApprovalReader||(!refreshOnly&&(!base.withIssuer||!base.reserveHttpAttemptOnce||!base.deliverOwnerOtp||
 !base.secretBase64url||!base.preflightConfirmedConsent)))return Object.freeze({});
 const settings=refreshOnly?null:{host:e.B00106_CONSENT_WRITER_DB_HOST,port:Number(e.B00106_CONSENT_WRITER_DB_PORT),
  database:'postgres',user:e.B00106_CONSENT_WRITER_DB_USER,password:e.B00106_CONSENT_WRITER_DB_PASSWORD,
  caPem:e.B00106_DB_CA_PEM,tlsServerName:e.B00106_CONSENT_WRITER_DB_HOST,caSha256:e.B00106_DB_CA_SHA256};
 const withConsentWriter=()=>connectB00106ConsentClient({kind:'writer',settings});
 const readLedgerState=async()=>{
  let c;try{
   c=await base.withApprovalReader();await c.query('BEGIN READ ONLY');
   const principal=(await c.query("SELECT current_user AS actor,session_user AS login,coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls")).rows[0];
   if(principal?.actor!==ROLES[1]||principal.login!==ROLES[1]||principal.tls!==true)fail('READER_DENIED');
   if(successor)requireSuccessorDirectTls(c,ROLES[1]);
   const matrix=await c.query(readinessSql,[ROLES,TABLES,ROLES[2]]);
   if(matrix.rowCount!==9||new Set(matrix.rows.map(x=>x.rolname+'|'+x.table_name)).size!==9)
    fail('MATRIX_INCOMPLETE');
   for(const r of matrix.rows){
    const writer=r.table_name.endsWith('confirmations')?ROLES[2]:ROLES[0];
    if(!ROLES.includes(r.rolname)||!TABLES.includes(r.table_name)||r.scoped!==true||r.rls!==true||
     r.ins!==(r.rolname===writer)||r.sel!==(r.rolname===ROLES[1])||r.extra!==false)fail('ROLE_DRIFT');
   }
   if(replacement){
    // The reviewed candidate changes ONLY these three CHECKs and six
    // policies. Do not report readiness while the active ledger still
    // rejects or hides the fixed replacement action.
    const actions=['APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1',
     ...[1,2,3,4].map(n=>'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V'+n),REPLACEMENT_ACTION];
    const list=xs=>xs.map(x=>"'"+x+"'::text").join(', ');
    const check='CHECK ((action = ANY (ARRAY['+list(actions)+'])))';
    const prefix="((job_id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (action = ANY (ARRAY[";
    const read=prefix+list(actions)+'])))',insert=prefix+list([actions[0],actions[4],REPLACEMENT_ACTION])+'])))';
    const r=await c.query(`SELECT count(*)::int AS n FROM (VALUES
      ('issues','issue','ai_task_b00106_v2_owner_issuer_dev'),('attempts','attempt','ai_task_b00106_v2_owner_issuer_dev'),
      ('confirmations','confirmation','ai_task_b00106_consent_writer_dev')) t(suffix,stem,writer)
     WHERE EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
      AND c.conname='b00106_recovery_otp_'||t.suffix||'_action_check' AND c.convalidated AND c.contype='c' AND pg_get_constraintdef(c.oid)=$1)
     AND (SELECT count(*) FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix)=2
     AND EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
      AND p.policyname='b00106_recovery_'||t.stem||'_insert' AND p.cmd='INSERT' AND p.permissive='PERMISSIVE' AND p.qual IS NULL AND p.roles=ARRAY[t.writer::name] AND p.with_check=$2)
     AND EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
      AND p.policyname='b00106_recovery_'||t.stem||'_read' AND p.cmd='SELECT' AND p.permissive='PERMISSIVE' AND p.with_check IS NULL AND p.roles=ARRAY['ai_task_b00106_owner_approval_reader_dev'::name] AND p.qual=$3)`,
     [check,insert,read]);
    if(r.rowCount!==1||r.rows[0]?.n!==3)fail('REPLACEMENT_LEDGER_LAYOUT_NOT_APPLIED');
    await requireReplacementReissueLayout(c,{cooldown:true});
   }
   const q=successor?await readGenerationState(c,action,replacement):
    (await c.query("SELECT (SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_issues WHERE job_id=$1::uuid AND action=$2) AS issues,(SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE job_id=$1::uuid AND action=$2) AS attempts,(SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE job_id=$1::uuid AND action=$2) AS confirmations",['978fd789-c82f-487a-8a6c-ba5039f0bf5c',action])).rows[0];
   if(!q||![q.issues,q.attempts,q.confirmations].every(x=>x===0||x===1)||q.attempts>q.issues||(!successor&&q.confirmations>q.attempts))fail('LEDGER_STATE_INVALID');
   await c.query('ROLLBACK');return Object.freeze(q);
  }finally{if(c)await c.end().catch(()=>{})}
 };
 const preflightLedger=async()=>{await readLedgerState();return true};
 const preflightWriters=async()=>{
  for(const [connect,role] of [[base.withIssuer,ROLES[0]],[withConsentWriter,ROLES[2]]]){
   let c;try{c=await connect();if(successor)requireSuccessorDirectTls(c,role)}finally{if(c)await c.end().catch(()=>{})}
  }
  // Verify the existing scoped DEV runtime writer before an irreversible OTP issue.
  if(successor){let c;try{c=await connectSuccessorRuntimeWriter()}finally{if(c)await c.end().catch(()=>{})}}
  return true;
 };
 const readCurrentReview=()=>readB00106RecoveryGithubReview(successor?successorReviewSettings():{prNumber:Number(e.B00106_RECOVERY_REVIEW_PR),
   candidateSha:e.B00106_RECOVERY_REVIEW_HEAD,expectedMergeSha:e.B00106_RECOVERY_REVIEW_MERGE});
 const readCurrentSnapshot=replacement?readB00106ReplacementOtpHostCheckpoint:successor?readB00106SuccessorHostCheckpoint:readB00106RecoveryHostCheckpoint;
 // Internal evidence input only. A producer must separately verify the
 // current state under its atomic fence; this reader grants no dispatch.
 const readConfirmedRecoveryConsent=async()=>{
  const reviewEvidence=await readCurrentReview();
  const checkpoint=replacement?await readB00106ReplacementBlockedReservationCheckpoint():await readCurrentSnapshot();
  if(replacement&&checkpoint.replacementAbsenceVerified!==true)fail('REPLACEMENT_ALREADY_RESERVED');
  let client;try{
   client=await base.withApprovalReader();
   return replacement?await readB00106AuthenticatedReplacementConsent({client,checkpoint,reviewEvidence,forReservation:true}):successor?await readB00106AuthenticatedSuccessorConsent({client,checkpoint,reviewEvidence,
    authorizationManifest:deriveSuccessorManifest(checkpoint,reviewEvidence)}):await readB00106RecoveryConsent({client,checkpoint,reviewEvidence});
  }finally{if(client)await client.end().catch(()=>{})}
 };
 // The same server-owned action is used immediately after OTP confirmation
 // and for safe producer reconciliation. No caller supplies a consent hash,
 // reservation identity, review/plan override or execution parameters.
 const reconcileConfirmedSuccessor=async({reviewEvidence:providedReview,reserve=false}={})=>{
  if(!successor||!isB00106SuccessorLiveEnabled())fail('SUCCESSOR_RUNTIME_UNMOUNTED');
  let writer,reader;
  try{
   if(reserve)writer=await connectSuccessorRuntimeWriter();
   reader=await base.withApprovalReader();
   const reviewEvidence=providedReview??await readCurrentReview();
   const checkpoint=await readCurrentSnapshot();
   const authorizationManifest=deriveSuccessorManifest(checkpoint,reviewEvidence);
   const authority={checkpoint,reviewEvidence,authorizationManifest};
   requireCurrentSuccessorAuthorization(authority);
   const consent=await readB00106AuthenticatedSuccessorConsent({client:reader,...authority});
   const expected=inspectSuccessorReservationIntent(consent.intent,checkpoint.dbObservedAt);
   const match=(s,receiptId)=>{
    requireCurrentSuccessorAuthorization({checkpoint:s,reviewEvidence,authorizationManifest});
    if(s.successor?.id!==expected.identity.bridgeJobId||s.successor.status!=='BLOCKED'||
      s.successor.hasLease!==false||s.successor.hasResult!==false||s.successor.hasCallback!==false||
      s.reservation?.reservationSha256!==expected.reservationSha256||
      (receiptId!==undefined&&s.reservation.receiptId!==receiptId))
     fail('INDEPENDENT_RESERVATION_READBACK_REQUIRED');
    return Object.freeze({kind:'B00106_SUCCESSOR_RESERVED',receiptId:s.reservation.receiptId,
     successorId:s.successor.id,reservationSha256:s.reservation.reservationSha256,
     independentReservationVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false,fixtureOnly:false});
   };
   if(checkpoint.successor!==null)return match(checkpoint);
   if(!reserve)return null;
   let committed;
   try{committed=await reserveSuccessorFromAuthenticatedConsent({client:writer,readback:consent})}
   catch(e){
    // A concurrent or uncertain commit can only be reconciled by a fresh,
    // authenticated observer. Never repeat an INSERT blindly.
    try{return match(await readCurrentSnapshot())}catch{throw e}
   }
   return match(await readCurrentSnapshot(),committed.receiptId);
  }finally{await Promise.allSettled([reader,writer].filter(Boolean).map(c=>c.end()))}
 };
 const reconcileReplacement=async({reviewEvidence:providedReview,reserve=false}={})=>{
  if(!replacement||!isB00106ReplacementLiveEnabled())fail('REPLACEMENT_RUNTIME_UNMOUNTED');
  const reviewEvidence=providedReview??await readCurrentReview();
  let observations=0;
  const observe=async()=>{
   // A post-write readback or uncertain-write reconciliation may be beyond
   // the original review's 30-second admission. Verify the exact same human
   // approval and CI again; no new writer or consent is introduced.
   const currentReview=observations++===0?reviewEvidence:
    await refreshExactB00106RecoveryGithubReview(reviewEvidence,successorReviewSettings());
   const checkpoint=await readB00106ReplacementBlockedReservationCheckpoint();
   const authority=requireCurrentBlockedReservationAuthorization({checkpoint,reviewEvidence:currentReview});
   return {checkpoint,authority};
  };
  const match=({checkpoint,authority:a},expected)=>{
   const reservation=a.reservation,consumption=reservation?.refreshConsumption,p=reservation?.payload;
   if(checkpoint.replacementStatus!=='BLOCKED'||!reservation||!consumption?.independentReadback||
    p?.version!==2||p.scope!=='CST-DEV-B00106-REPLACEMENT-REFRESH'||
    !matchesRefreshLedgerDomain(p.refreshProofDomain,consumption.proofDomain)||consumption.replacementId!==REPLACEMENT_ID||consumption.receiptId!==reservation.receiptId||
    consumption.proofSha256!==p.refreshProofSha256||consumption.manifestSha256!==checkpoint.manifestSha256||
    consumption.priorConfirmationRecordSha256!==p.priorConfirmationRecordSha256||
    consumption.candidateSha!==p.candidateSha||consumption.mergeSha!==p.mergeSha||
    consumption.approvalHead!==p.refreshApprovalHead||consumption.approvalPr!==p.refreshApprovalPr||
    String(consumption.reviewId)!==String(p.refreshReviewId)||consumption.ownerId!==p.refreshOwnerId||
    consumption.reviewedAt!==p.refreshReviewedAt||consumption.deadline!==p.refreshDeadline||
    consumption.authorizationScope!==p.authorizationScope||consumption.maxReservations!==1||
    consumption.maxInitialClaims!==1||consumption.maxFailures!==1||consumption.maxRecoveryClaims!==1||
    consumption.maxSolutions!==1||consumption.maxResults!==1||consumption.maxFinalAcks!==1||
    consumption.maxAcceptances!==1||consumption.globalWorkers!==false||consumption.productionChanges!==false||
    consumption.grantsClaim!==false||consumption.grantsExecution!==false||consumption.grantsAck!==false||
    (expected&&(reservation.receiptId!==expected.receiptId||reservation.reservationSha256!==expected.reservationSha256)))
    fail('INDEPENDENT_REPLACEMENT_REFRESH_RESERVATION_REQUIRED');
   return Object.freeze({kind:'B00106_REPLACEMENT_RESERVED',successorId:REPLACEMENT_ID,receiptId:reservation.receiptId,
    reservationSha256:reservation.reservationSha256,refreshProofSha256:consumption.proofSha256,
    independentReservationVerified:true,independentRefreshLedgerVerified:true,
    grantsClaim:false,grantsExecution:false,grantsAck:false,fixtureOnly:false});
  };
  return reconcileBlockedReservationOnce({reserve,observe,match,
   readConsent:checkpoint=>readB00106ReplacementRefreshReviewFromCheckpoint({checkpoint}),
   writeOnce:(proof,observation)=>withClosedClient(connectSuccessorRuntimeWriter,client=>
    reserveReplacementFromAuthenticatedRefresh({client,proof,authority:observation.authority}))});
 };
 // The authenticated refresh lane exports no OTP or legacy consent methods.
 if(refreshOnly)return refreshRuntimePortSurface({
  candidateSha:e.B00106_SUCCESSOR_REVIEW_HEAD,withReader:base.withApprovalReader,
  readCurrentReview,readCurrentSnapshot,reconcileReplacement
 });
 return Object.freeze({
  candidateSha:successor?e.B00106_SUCCESSOR_REVIEW_HEAD:e.B00106_RECOVERY_REVIEW_HEAD,secretBase64url:base.secretBase64url,
  withIssuer:base.withIssuer,withConsentWriter,withReader:base.withApprovalReader,
  deliverOwnerOtp:({owner}={})=>base.deliverOwnerOtp({owner,purpose:b00106GenerationMailPurpose(successor,replacement)}),reserveHttpAttemptOnce:base.reserveHttpAttemptOnce,
  preflightLedger,preflightWriters,readLedgerState,readCurrentSnapshot,
  readCurrentReview,readConfirmedRecoveryConsent,...(successor?{
   reserveConfirmedSuccessor:({reviewEvidence}={})=>(replacement?reconcileReplacement:reconcileConfirmedSuccessor)({reviewEvidence,reserve:true}),
   readConfirmedSuccessorReservation:()=>(replacement?reconcileReplacement:reconcileConfirmedSuccessor)({reserve:false})}:{})
 });
}
export const createB00106RecoveryRuntimePorts=()=>createRuntimePorts(false);
export const createB00106SuccessorRuntimePorts=()=>createRuntimePorts(true,process.env.B00106_REPLACEMENT_RUNTIME_ENABLED==='true');
