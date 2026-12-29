// CST-DEV B001-06 dormant one-shot failure receipt. Not routed to HTTP.
// Dedicated separately authenticated observer AND writer required. No ACK.
import {createHash} from 'node:crypto';
import {b00106ForbiddenWriterGrantSQL,b00106WriterHasNoExcessGrants,
 b00106RequiredWriterColumnAuditSQL,b00106WriterHasExactUpdateColumns}
 from './b00106-postnative-writer-grants.mjs';
import {inspectB00106PostnativeServerEvidence} from './b00106-postnative-server-admission.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN} from './b00106-postnative-recovery.mjs';
import {B006_INPUT,B006_WORKER,b006Admission,scopeFor,evidenceHash,sealProof} from
 './b00106-openai-solution.mjs';
const deny=x=>{throw Error('B00106_POSTNATIVE_FAILURE_ONCE_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
const sha64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const B00106_RESULT_WRITER_ROLE='ai_task_b00106_failure_writer_dev';
export const B00106_RESULT_WRITER_PRINCIPAL_SQL=
 "SELECT current_user AS current_role,session_user AS login_role,"+
 "current_setting('transaction_read_only') AS transaction_read_only,"+
 "COALESCE((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls_active,"+
 "r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication,"+
 "has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS bridge_schema_create,"+
 "has_schema_privilege(current_user,'public','CREATE') AS public_schema_create,"+
 "has_table_privilege(current_user,'ai_task_bridge.jobs','DELETE') AS bridge_delete,"+
 "has_table_privilege(current_user,'ai_task_bridge.job_events','UPDATE') AS event_update,"+
 "has_table_privilege(current_user,'ai_task_bridge.job_events','DELETE') AS event_delete,"+
 "has_table_privilege(current_user,'public.autonomous_batches','UPDATE') AS batch_update,"+
 "has_table_privilege(current_user,'public.autonomous_batch_jobs','DELETE') AS job_delete,"+
 "has_table_privilege(current_user,'ai_task_bridge.jobs','SELECT') AS bridge_read,"+
 "has_table_privilege(current_user,'ai_task_bridge.jobs','UPDATE') AS bridge_update,"+
 "has_table_privilege(current_user,'ai_task_bridge.job_events','SELECT') AS event_read,"+
 "has_table_privilege(current_user,'ai_task_bridge.job_events','INSERT') AS event_insert,"+
 "has_table_privilege(current_user,'public.autonomous_batches','SELECT') AS batch_read,"+
 "has_table_privilege(current_user,'public.autonomous_batch_jobs','SELECT') AS job_read,"+
 "has_table_privilege(current_user,'public.autonomous_batch_jobs','UPDATE') AS job_update"+
 b00106ForbiddenWriterGrantSQL('failure')+
 b00106RequiredWriterColumnAuditSQL('failure')+
 "FROM pg_catalog.pg_roles r WHERE r.rolname=current_user";
export async function requireB00106PostnativeResultWriter(client){
 const r=await client.query(B00106_RESULT_WRITER_PRINCIPAL_SQL);
 if(r?.rowCount!==1||r.rows?.length!==1)deny('WRITER_PRINCIPAL_MISSING');
 const p=r.rows[0];
 if(p.current_role!==B00106_RESULT_WRITER_ROLE||
    p.login_role!==B00106_RESULT_WRITER_ROLE||p.transaction_read_only!=='off'||
    ['rolcanlogin','tls_active','bridge_read','event_read',
     'event_insert','batch_read','job_read'].some(k=>p[k]!==true)||
    ['rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication',
     'bridge_schema_create','public_schema_create','bridge_delete',
     'bridge_update','job_update','event_update','event_delete',
     'batch_update','job_delete'].some(k=>p[k]!==false)||
    !b00106WriterHasNoExcessGrants(p,'failure')||
    !b00106WriterHasExactUpdateColumns(p,'failure'))
   deny('DEDICATED_MINIMAL_TLS_WRITER_REQUIRED');
 return true;
}
export function enabledB00106PostnativeResult(env=process.env){
 return process.env.NODE_ENV!=='production'&&process.env.APP_ENV!=='production'&&
   env?.NODE_ENV==='development'&&env.APP_ENV==='development'&&
   env.AI_TASK_DEV_B00106_POSTNATIVE_RESULT_ENABLED==='true'&&
   (env===process.env||process.env.NODE_ENV==='test');
}
/**
 * This source-only helper can only be invoked after actual bridge producer
 * authentication. The authenticated runtime caller MUST NOT use the test
 * hooks and MUST NOT use the same database connection for read and write.
 *
 * It binds the fourth claim, takes row locks, consumes a nonce as an event
 * with a globally unique event_id, then records WORKER_FAILED and FAILED
 * state in the SAME database transaction. No COMMIT means no receipt.
 * It does not authorize a later solver, receiver ACK or Owner acceptance.
 */
export async function recordB00106PostnativeFailureOnce({
 readerClient,writerClient,evidence,nativeAttestation,custodianAttestation,
 producerAuthenticated=false,env=process.env,now=Date.now(),
 syntheticTrustLoader,syntheticReadFacts,syntheticWriterPrincipal
}={}){
 if(!enabledB00106PostnativeResult(env)||producerAuthenticated!==true)
   deny('DISABLED_OR_PRODUCER_NOT_VERIFIED');
 if(!readerClient||!writerClient||readerClient===writerClient||
    typeof readerClient.query!=='function'||typeof writerClient.query!=='function'||
    !Number.isSafeInteger(now)||now<0)
   deny('SEPARATE_READER_WRITER_REQUIRED');
 const synthetic=process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
 if(!synthetic&&(syntheticTrustLoader||syntheticReadFacts||syntheticWriterPrincipal))
   deny('TEST_OVERRIDE_FORBIDDEN');
 const review=await inspectB00106PostnativeServerEvidence({
  client:readerClient,evidence,nativeAttestation,custodianAttestation,now,
  ...(synthetic?{syntheticReadFacts,syntheticTrustLoader}:{})
 });
 if(review?.kind!=='B00106_POSTNATIVE_SERVER_READONLY_REVIEW'||
    review.releaseDecision!=='NO_GO'||review.grantWorkerFailure!==false||
    review.receiverAckVerified!==false||!review.nativeObserverSignatureVerified||
    !review.independentCustodianSignatureVerified)
   deny('SIGNED_PROVENANCE_NOT_VERIFIED');
 const config=b006Admission(env);
 if(!config||config.sourceCommit!==POSTNATIVE_SOURCE)
   deny('PINNED_OPENAI_SOURCE_ADMISSION_REQUIRED');
 const signed=nativeAttestation?.claims,other=custodianAttestation?.claims;
 if(!signed||signed.generationId!==review.generationId||
    signed.newNativeRunId!==other?.newNativeRunId||
    !uuid(signed.newNativeRunId)||!uuid(signed.claimReceiptId)||
    !sha64(signed.leaseFenceSha256)||
    typeof signed.nonce!=='string'||!/^[A-Za-z0-9_-]{24,80}$/.test(signed.nonce))
   deny('SIGNED_GENERATION_NOT_BOUND');
 // The actual 83-byte original BOM JSON file is the legacy solver's input.
 // This verifies original input bytes, not a model statement about the input.
 const inputSha256=evidenceHash(evidence?.originalBytes);
 if(inputSha256!==evidenceHash(B006_INPUT)||
    signed.oldNativeRunId!==POSTNATIVE_RUN)
   deny('ORIGINAL_JSON_BOM_BYTES_NOT_MATCHED');
 const nonceHash=sha('CST_DEV_B00106_POSTNATIVE_NONCE_V1\n'+signed.nonce);
 const nonceEventId='b00106-pn-nonce:'+nonceHash;
 const failedEventId='b00106-pn-failed:'+signed.newNativeRunId;
 let begun=false;
 try{
  begun=true;
  await writerClient.query('BEGIN');
  await (syntheticWriterPrincipal??requireB00106PostnativeResultWriter)(writerClient);
  const snap=await writerClient.query(
   "SELECT j.status AS batch_status,j.evidence,j.bridge_callback_id AS expected_callback_id,b.id::text AS bridge_id,"+
   "b.source,b.status AS bridge_status,b.owner,b.lease_token::text,"+
   "b.lease_until,b.callback_id,b.callback_received_at,b.result_verified_at "+
   "FROM public.autonomous_batches a "+
   "JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id "+
   "JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id "+
   "WHERE a.id=$1 AND a.company_id='default' AND j.job_key='B001-06' "+
   "FOR UPDATE OF j,b",[B006_RECLAIM_BATCH]);
  const j=snap?.rows?.[0];
  if(snap?.rowCount!==1||!j)deny('ONE_LOCKED_JOB_REQUIRED');
  const clock=(await writerClient.query('SELECT clock_timestamp() AS at')).rows?.[0]?.at;
  const dbNow=new Date(clock).getTime();
  // The immutable root release contains the original fourth-claim expiry.
  // It cannot be silently extended after the independent signed readback.
  let frozen;
  try{frozen=JSON.parse(evidence.releaseReadbackBytes.toString('utf8'))}
  catch{deny('SEALED_RELEASE_READBACK_REQUIRED')}
  if(!Number.isFinite(Date.parse(frozen?.leaseUntil))||
     new Date(j.lease_until).getTime()!==Date.parse(frozen.leaseUntil)||
     !Number.isFinite(dbNow)||dbNow>now+5000||now-dbNow>30000||
     !uuid(j.lease_token)||sha(j.lease_token)!==signed.leaseFenceSha256||
     j.bridge_id!==B006_RECLAIM_BRIDGE||j.source!=='OPENCLAW'||
     j.expected_callback_id!==scopeFor(B006_RECLAIM_BRIDGE).callbackId||
     j.bridge_status!=='RUNNING'||j.batch_status!=='PENDING'||
     j.owner!=='gpt02-dev'||!Array.isArray(j.evidence)||
     j.evidence.length!==0||j.callback_id!==null||
     j.callback_received_at!==null||j.result_verified_at!==null||
     !Number.isFinite(Date.parse(j.lease_until))||
     Date.parse(j.lease_until)<=dbNow||Date.parse(signed.expiresAt)<=dbNow)
   deny('ACTIVE_FOURTH_LEASE_CHANGED');
  const es=await writerClient.query(
   "SELECT id::text,event_id,kind,sender FROM ai_task_bridge.job_events "+
   "WHERE job_id=$1 ORDER BY received_at,id LIMIT 15",
   [B006_RECLAIM_BRIDGE]);
  const events=es?.rows;
  if(![11,13].includes(es?.rowCount)||!Array.isArray(events)||
     events.length!==es.rowCount||
     events.some(e=>['WORKER_FAILED','RESULT_RECORDED','CALLBACK_ACK',
       'B00106_POSTNATIVE_NONCE_USED'].includes(e.kind))||
     events.at(-1)?.id!==signed.claimReceiptId||
     events.at(-1)?.kind!=='JOB_CLAIMED'||events.at(-1)?.sender!=='gpt02-dev'||
     events.at(-1)?.event_id!=='claimed:'+j.lease_token)
   deny('EXACT_FOURTH_CLAIM_EVENTS_REQUIRED');
  const anchor=Object.freeze({
   kind:'B00106_POSTNATIVE_SIGNED_FAILURE_ANCHOR',version:1,
   ...scopeFor(B006_RECLAIM_BRIDGE),sourceCommit:POSTNATIVE_SOURCE,
   generationId:signed.generationId,nativeRunId:signed.newNativeRunId,
   originalNativeRunId:signed.oldNativeRunId,
   claimReceiptId:signed.claimReceiptId,
   custodianReceiptId:frozen.custodianReceiptId,
   ownerReceiptId:frozen.ownerReceiptId,
   leaseFenceSha256:signed.leaseFenceSha256,
   rootReleaseSha256:signed.rootReleaseSha256,
   originalInputSha256:inputSha256,
   observationSha256:signed.observationSha256,
   trajectorySha256:signed.trajectorySha256,
   witnessSha256:signed.witnessSha256,
   nonceSha256:nonceHash,
   nativeSignatureSha256:sha(nativeAttestation.signature),
   custodianSignatureSha256:sha(custodianAttestation.signature)
  });
  const anchorHash=evidenceHash(anchor);
  const payload={
   kind:'B00106_POSTNATIVE_VERIFIED_QA_FAILURE',
   sourceCommit:POSTNATIVE_SOURCE,
   generationId:signed.generationId,
   nativeRunId:signed.newNativeRunId,
   exitCode:65,
   failureCode:'JSON_PARSE_ERROR',
   nonceSha256:nonceHash,anchorSha256:anchorHash,
   originalInputSha256:inputSha256,
   nativeSignatureSha256:sha(nativeAttestation.signature),
   custodianSignatureSha256:sha(custodianAttestation.signature),
   noAck:true,noOwnerAcceptance:true
  };
  const nonce=await writerClient.query(
   "INSERT INTO ai_task_bridge.job_events (job_id,event_id,kind,sender,payload) "+
   "VALUES ($1,$2,'B00106_POSTNATIVE_NONCE_USED','cst-dev-postnative-writer',$3::jsonb) RETURNING id",
   [B006_RECLAIM_BRIDGE,nonceEventId,JSON.stringify(payload)]);
  if(nonce?.rowCount!==1||!uuid(nonce.rows?.[0]?.id))
   deny('NONCE_RECEIPT_REQUIRED');
  const failed=await writerClient.query(
   "INSERT INTO ai_task_bridge.job_events (job_id,event_id,kind,sender,payload) "+
   "VALUES ($1,$2,'WORKER_FAILED','gpt02-dev',$3::jsonb) RETURNING id",
   [B006_RECLAIM_BRIDGE,failedEventId,
    JSON.stringify({...payload,nonceReceiptId:nonce.rows[0].id})]);
  if(failed?.rowCount!==1||!uuid(failed.rows?.[0]?.id))
   deny('FAILURE_RECEIPT_REQUIRED');
  // Preserve the actual, distinct post-native proof. This is NOT a legacy
  // workerRun, native terminal receipt or fabricated B00106_FAILURE_PROOF.
  const proof=sealProof('B00106_POSTNATIVE_FAILURE_PROOF',{
   ...scopeFor(B006_RECLAIM_BRIDGE),...config,
   recordedAt:new Date(dbNow).toISOString(),
   generationId:signed.generationId,originalNativeRunId:signed.oldNativeRunId,
   native:{kind:'B00106_SIGNED_NATIVE_RUN_REFERENCE',runId:signed.newNativeRunId},
   report:{kind:'B00106_POSTNATIVE_VERIFIED_FAILURE_REPORT',
     inputSha256,exitCode:65,failureCode:'JSON_PARSE_ERROR',
     sourceCommit:POSTNATIVE_SOURCE,anchorSha256:anchorHash},
   claimReceiptId:signed.claimReceiptId,
   nonceReceiptId:nonce.rows[0].id,failureReceiptId:failed.rows[0].id,
   nonceSha256:nonceHash,leaseFenceHash:signed.leaseFenceSha256,
   rootReleaseSha256:signed.rootReleaseSha256,
   anchor,anchorSha256:anchorHash
  });
  const summary=JSON.stringify({kind:'B00106_POSTNATIVE_QA_FAILED',
   generationId:signed.generationId,nativeRunId:signed.newNativeRunId,
   nonceReceiptId:nonce.rows[0].id,failureReceiptId:failed.rows[0].id,
   failureProofHash:proof.proofHash,exitCode:65});
  const updated=await writerClient.query(
   "UPDATE ai_task_bridge.jobs SET status='FAILED',result_summary=$3,"+
   "updated_at=clock_timestamp() WHERE id=$1 AND status='RUNNING' "+
   "AND owner='gpt02-dev' AND lease_token=$2::uuid "+
   "AND lease_until>clock_timestamp() AND callback_id IS NULL "+
   "AND result_verified_at IS NULL AND callback_received_at IS NULL RETURNING id",
   [B006_RECLAIM_BRIDGE,j.lease_token,summary]);
  if(updated?.rowCount!==1)deny('BRIDGE_CAS_FAILURE');
  const checkpoint='POSTNATIVE_QA_FAILED_B00106 '+signed.newNativeRunId+
    '; awaiting independent solution and receiver';
  const batch=await writerClient.query(
   "UPDATE public.autonomous_batch_jobs SET status='FAILED',checkpoint=$3,"+
   "evidence=$4::jsonb,updated_at=clock_timestamp() "+
   "WHERE batch_id=$1 AND job_key=$2 AND status='PENDING' RETURNING job_key",
   [B006_RECLAIM_BATCH,'B001-06',checkpoint,
    JSON.stringify([JSON.stringify(proof)])]);
  if(batch?.rowCount!==1)deny('BATCH_CAS_FAILURE');
  await writerClient.query('COMMIT');
  begun=false;
  return Object.freeze({
   kind:'B00106_POSTNATIVE_FAILURE_RECORDED',status:'FAILED',
   generationId:signed.generationId,
   nonceReceiptId:nonce.rows[0].id,failureReceiptId:failed.rows[0].id,
   failureProofHash:proof.proofHash,nonceConsumed:true,
   receiverAckIssued:false,ownerAccepted:false,
   grantsClaim:false,grantsExecution:false,grantsAck:false
  });
 }catch(error){
  if(begun)await writerClient.query('ROLLBACK').catch(()=>undefined);
  // In an uncertain commit, reconcile from existing immutable event IDs;
  // never issue a new lease or nonce as an automatic retry.
  throw error;
 }
}
