// CST-DEV B001-06. Dormant atomic signed ACK, no live route or key provisioning.
import {b00106ForbiddenWriterGrantSQL,b00106WriterHasNoExcessGrants,
 b00106RequiredWriterColumnAuditSQL,b00106WriterHasExactUpdateColumns}
 from './b00106-postnative-writer-grants.mjs';
import {B006_BATCH,B006_JOB,B006_WORKER,b006Admission,scopeFor,
 findProof} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {loadB00106PostnativeReceiverTrust} from './b00106-postnative-receiver-trust.mjs';
import {inspectB00106PostnativeSignedAck,b00106AckEventsSha256}
 from './b00106-postnative-signed-receiver.mjs';
import {readB00106IndependentAckDbSnapshot}
 from './b00106-postnative-ack-db-reader.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
import {verifyB00106IndependentOriginCustody} from './b00106-postnative-ack-origin-custody.mjs';

const deny=x=>{throw Error('B00106_POSTNATIVE_ACK_ONCE_'+x)};
const uuid=x=>typeof x==='string'&&
 /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const WRITER='ai_task_b00106_ack_writer_dev';
export const B00106_ACK_WRITER_PRINCIPAL_SQL=[
 "SELECT current_user AS current_role,session_user AS login_role,",
 "current_setting('transaction_read_only') AS transaction_read_only,",
 "COALESCE((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls_active,",
 "r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication,",
 "has_table_privilege(current_user,'ai_task_bridge.jobs','SELECT') AS job_read,",
 "has_table_privilege(current_user,'ai_task_bridge.jobs','UPDATE') AS job_update,",
 "has_table_privilege(current_user,'ai_task_bridge.job_events','SELECT') AS event_read,",
 "has_table_privilege(current_user,'ai_task_bridge.job_events','INSERT') AS event_insert,",
 "has_table_privilege(current_user,'ai_task_bridge.job_events','UPDATE') AS event_update,",
 "has_table_privilege(current_user,'ai_task_bridge.job_events','DELETE') AS event_delete,",
 "has_table_privilege(current_user,'public.autonomous_batches','SELECT') AS batch_read,",
 "has_table_privilege(current_user,'public.autonomous_batch_jobs','SELECT') AS batch_job_read,",
 "has_table_privilege(current_user,'public.autonomous_batch_jobs','UPDATE') AS batch_job_update,",
 "has_table_privilege(current_user,'ai_task_bridge.jobs','DELETE') AS job_delete,",
 "has_schema_privilege(current_user,'public','CREATE') AS public_create,",
 "has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS bridge_create",
 b00106ForbiddenWriterGrantSQL('ack'),
 b00106RequiredWriterColumnAuditSQL('ack'),
 "FROM pg_catalog.pg_roles r WHERE r.rolname=current_user"
].join(' ');
export async function requireB00106SignedAckWriterPrincipal(c){
 const r=await c.query(B00106_ACK_WRITER_PRINCIPAL_SQL);
 if(r?.rowCount!==1||r.rows?.length!==1)
  deny('DEDICATED_RECEIVER_WRITER_MISSING');
 const p=r.rows[0];
 if(p.current_role!==WRITER||p.login_role!==WRITER||
    p.transaction_read_only!=='off'||
    ['rolcanlogin','tls_active','job_read','event_read',
     'event_insert','batch_read','batch_job_read'].some(k=>p[k]!==true)||
    ['rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication',
     'job_update','event_update','event_delete','batch_job_update','job_delete',
     'public_create','bridge_create'].some(k=>p[k]!==false)||
    !b00106WriterHasNoExcessGrants(p,'ack')||
    !b00106WriterHasExactUpdateColumns(p,'ack'))
  deny('DEDICATED_RECEIVER_LEAST_PRIVILEGE_TLS_REQUIRED');
 return Object.freeze({role:WRITER,authenticated:true});
}
export function enabledB00106PostnativeSignedAck(env=process.env){
 return env?.NODE_ENV==='development'&&env?.APP_ENV==='development'&&
   env.AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED==='true'&&
   env.AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED==='true'&&
   env.AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED==='true'&&
   (env===process.env||process.env.NODE_ENV==='test');
}
/** Source-only future receiver service transaction. OBSERVATIONS MUST come
 * from the independent authenticated DELL reader, never the worker/body.
 * Test overrides are refused in all non-test environments. No Owner PASS. */
export async function recordB00106SignedAckOnce({
 client,readerClient,observed,receiver,observerAttestation,receiverAttestation,
 now=Date.now(),env=process.env,
 syntheticTrustLoader,syntheticWriterPrincipal,syntheticIndependentOriginVerifier,
 syntheticReaderPrincipalChecker
}={}){
 if(!enabledB00106PostnativeSignedAck(env)||
    typeof receiver!=='string'||!observed||
    !client||typeof client.query!=='function'||
    !readerClient||readerClient===client||
    typeof readerClient.query!=='function'||
    !Number.isSafeInteger(now)||now<0)
  deny('DEFAULT_OFF_OR_RECEIVER_OBSERVATION_REQUIRED');
 const synthetic=process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
 if((syntheticTrustLoader||syntheticWriterPrincipal||
     syntheticIndependentOriginVerifier||syntheticReaderPrincipalChecker)&&!synthetic)
  deny('SYNTHETIC_OVERRIDE_FORBIDDEN');
 const config=b006Admission(env);
 if(!config||config.sourceCommit!==POSTNATIVE_SOURCE)
  deny('B00106_PINNED_ADMISSION_REQUIRED');
 let begun=false,committed=false;
 try{
  begun=true;await client.query('BEGIN');
  await (syntheticWriterPrincipal??requireB00106SignedAckWriterPrincipal)(client);
  const snap=await client.query(
   "SELECT j.status AS batch_status,j.evidence,j.bridge_callback_id AS expected_callback_id,"+
   "b.id::text AS bridge_id,b.source,b.external_id,b.status AS bridge_status,"+
   "b.owner,b.callback_id,b.result_summary,b.callback_received_at,b.result_verified_at "+
   "FROM public.autonomous_batches a "+
   "JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id "+
   "JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id "+
   "WHERE a.id=$1 AND a.company_id='default' AND j.job_key='B001-06' "+
   // ACK writer intentionally has no UPDATE privilege on batch jobs.
   // Lock only the bridge row, which owns the callback/ACK CAS transition.
   "FOR UPDATE OF b",[B006_BATCH]);
  const j=snap?.rows?.[0],scope=scopeFor(B006_RECLAIM_BRIDGE);
  if(snap?.rowCount!==1||!j||j.bridge_id!==B006_RECLAIM_BRIDGE||
     j.source!=='OPENCLAW'||
     j.external_id!=='batch:'+B006_BATCH+':job:'+B006_JOB||
     j.owner!==B006_WORKER||j.batch_status!=='FAILED'||
     j.bridge_status!=='WAITING_FOR_ACK'||
     j.expected_callback_id!==scope.callbackId||
     j.callback_id!==scope.callbackId||
     j.callback_received_at!==null||j.result_verified_at!==null||
     !Array.isArray(j.evidence)||j.evidence.some(v=>typeof v!=='string'))
    deny('EXACT_WAITING_RESULT_NO_PREVIOUS_ACK_REQUIRED');
  const er=await client.query(
   "SELECT id::text,event_id,kind,sender,payload,received_at "+
   "FROM ai_task_bridge.job_events WHERE job_id=$1 "+
   "ORDER BY received_at,id LIMIT 21",[B006_RECLAIM_BRIDGE]);
  if(!Array.isArray(er?.rows)||er.rows.length>20||
     er.rowCount!==er.rows.length)
   deny('EXACT_EVENT_HISTORY_REQUIRED');
  const failure=findProof(j.evidence,'B00106_POSTNATIVE_FAILURE_PROOF',scope,config);
  const solution=findProof(j.evidence,'B00106_SOLUTION_PROOF',scope,config);
  const execution=findProof(j.evidence,'B00106_EXECUTION_PROOF',scope,config);
  if(j.evidence.some(v=>['B00106_FUNCTIONAL_ACCEPTANCE',
      'B00106_FAILURE_PROOF'].includes(JSON.parse(v)?.kind))||
     j.result_summary!==execution.summary)
   deny('RESULT_SUMMARY_OR_OWNER_ACCEPTANCE_CHANGED');
  const preflight={
   scope:'CST-DEV-B00106-OPENAI-SOLUTION',...scope,config,
   batchStatus:j.batch_status,bridgeStatus:j.bridge_status,
   callbackRecorded:true,receiverVerified:false,
   proofs:{failure,solution,execution}
  };
  // Re-read the *same* 15-event state through a separate authenticated
  // direct-TLS PostgreSQL observer (SELECT-only, B00106-scoped RLS).
  // The writer holds the job row lock, so the job cannot transition to
  // another state while this independent snapshot is being compared.
  // This removes reliance on only a writer session's asserted DB history.
  const independent=await readB00106IndependentAckDbSnapshot({
   client:readerClient,config,now,
   ...(synthetic?{syntheticPrincipalChecker:syntheticReaderPrincipalChecker}:{})
  });
  if(independent.kind!=='B00106_POSTNATIVE_DEDICATED_ACK_DB_READBACK'||
     (!synthetic&&!independent.roleVerifiedByPostgreSQL)||
     independent.releaseDecision!=='NO_GO'||
     independent.receiverAckIssued!==false||
     independent.resultReceiptId!==execution.resultReceiptId||
     independent.resultSummary!==j.result_summary||
     independent.preflightSha256!==evidenceHash(preflight)||
     independent.dbHistorySha256!==b00106AckEventsSha256(er.rows))
   deny('INDEPENDENT_DEDICATED_DATABASE_READBACK_MISMATCH');
  const trust=(syntheticTrustLoader??loadB00106PostnativeReceiverTrust)();
  if(trust?.source!=='root-owned-fixed-receiver-manifest'||
     trust.environment!=='CST-DEV'||trust.releaseDecision!=='NO_GO')
   deny('ROOT_OWNED_RECEIVER_TRUST_REQUIRED');
  const dbClock=(await client.query('SELECT clock_timestamp() AS at')).rows?.[0]?.at;
  const clock=new Date(dbClock).getTime();
  if(!Number.isFinite(clock)||Math.abs(now-clock)>30000)
   deny('FRESH_SERVER_CLOCK_REQUIRED');
  const proof=inspectB00106PostnativeSignedAck({
   preflight,eventRows:er.rows,observed,receiver,
   observerAttestation,receiverAttestation,
   trustedPins:trust.trustedPins,now:clock
  });
  if(proof.releaseDecision!=='NO_GO'||proof.ackIssued!==false||
     !proof.distinctServerPinnedKeys||
     !proof.observerEd25519SignatureVerified||
     !proof.receiverEd25519SignatureVerified||
     proof.callbackId!==scope.callbackId||
     proof.resultReceiptId!==execution.resultReceiptId)
   deny('SIGNED_ACK_NOT_FULLY_VERIFIED');
  // The live source of truth is a THIRD independently pinned, root-owned
  // DELL collector witness, signed under a separate Ed25519 key. This is
  // read from a fixed server custody path, never from the HTTP request/body.
  // Without independently enrolled OS-bound key and genuine DELL files it
  // refuses ACK. CI's old mock is used only under NODE_ENV=test.
  const origin=synthetic?
    (typeof syntheticIndependentOriginVerifier==='function'?
      await syntheticIndependentOriginVerifier({observed,events:er.rows,
       crossReview:proof,receiver}):null):
    verifyB00106IndependentOriginCustody({
     proof,independent,observed,receiver,trustedPins:trust.trustedPins,now:clock
    });
  if(origin?.kind!==(synthetic?
     'B00106_INDEPENDENT_ORIGIN_VERIFIED_TEST_ONLY':
     'B00106_INDEPENDENT_ORIGIN_SIGNED_CUSTODY_VERIFIED')||
    origin.nativeObservationVerified!==true||
    origin.databaseCustodyVerified!==true||
    origin.receiverPrincipalVerified!==true||
    origin.resultReceiptId!==proof.resultReceiptId||
    (!synthetic&&(
      origin.collectorSignatureVerified!==true||
      origin.distinctOriginCollectorKey!==true||
      origin.releaseDecision!=='NO_GO'||origin.grantsAck!==false)))
   deny('INDEPENDENT_ORIGIN_NOT_VERIFIED');
  const eventId='b00106-pn-signed-ack:'+proof.resultReceiptId;
  const payload={
   kind:'B00106_POSTNATIVE_SIGNED_RECEIVER_ACK',version:1,
   generationId:proof.generationId,receiver,callbackId:scope.callbackId,
   resultReceiptId:proof.resultReceiptId,
   failureProofHash:failure.proofHash,solverProofHash:solution.proofHash,
   executionProofHash:execution.proofHash,
   observerSignatureSha256:proof.observerSignatureSha256,
   receiverSignatureSha256:proof.receiverSignatureSha256,
   signedNonceSha256:proof.signedNonceSha256,
   dbHistorySha256:proof.dbHistorySha256,
   observedSha256:proof.observedSha256,
   noOwnerAcceptance:true
  };
  const receipt=await client.query(
   "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) "+
   "VALUES($1,$2,'CALLBACK_ACK',$3,$4::jsonb) RETURNING id",
   [B006_RECLAIM_BRIDGE,eventId,receiver,JSON.stringify(payload)]
  );
  if(receipt?.rowCount!==1||!uuid(receipt.rows?.[0]?.id))
   deny('SIGNED_ACK_RECEIPT_NOT_INSERTED');
  const updated=await client.query(
   "UPDATE ai_task_bridge.jobs SET status='COMPLETED',"+
   "callback_received_at=clock_timestamp(),"+
   "result_verified_at=clock_timestamp(),updated_at=clock_timestamp() "+
   "WHERE id=$1 AND source='OPENCLAW' AND status='WAITING_FOR_ACK' "+
   "AND owner='gpt02-dev' AND callback_id=$2 "+
   "AND callback_received_at IS NULL AND result_verified_at IS NULL RETURNING id",
   [B006_RECLAIM_BRIDGE,scope.callbackId]
  );
  if(updated?.rowCount!==1)deny('BRIDGE_ACK_CAS_MISMATCH');
  await client.query('COMMIT');committed=true;
  return Object.freeze({
   kind:'B00106_POSTNATIVE_SIGNED_ACK_RECORDED',
   ackReceiptId:receipt.rows[0].id,
   resultReceiptId:proof.resultReceiptId,
   generationId:proof.generationId,callbackId:scope.callbackId,
   receiver,nonceConsumed:true,bridgeStatus:'COMPLETED',
   batchStatusUnchanged:'FAILED',ownerAccepted:false,
   grantsClaim:false,grantsExecution:false,grantsResult:false,
   releaseDecision:'NO_GO'
  });
 }catch(error){
  if(begun&&!committed)await client.query('ROLLBACK').catch(()=>undefined);
  // Uncertain COMMIT is reconciled by immutable event ID; no auto retry.
  throw error;
 }
}
