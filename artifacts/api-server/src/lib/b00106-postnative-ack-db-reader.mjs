// CST-DEV B001-06 independent ACK database snapshot, dedicated READ ONLY PG.
// Only uses the EXISTING ai_task_b00106_observer_dev RLS-scoped login.
// No new role, credentials, ACK, nonce, lease or Owner acceptance.
import {B006_BATCH,B006_JOB,B006_WORKER,scopeFor,findProof,evidenceHash}
 from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {requireB00106DedicatedReaderPrincipal} from './b00106-postnative-reader-principal.mjs';
import {b00106AckEventsSha256} from './b00106-postnative-signed-receiver.mjs';
import {verifyB00106PostnativeFailureHistory} from
 './b00106-postnative-failure-adapter.mjs';

const deny=x=>{throw Error('B00106_POSTNATIVE_ACK_DB_READER_'+x)};
const uuid=x=>typeof x==='string'&&
 /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const iso=x=>{const dt=new Date(x);if(!Number.isFinite(dt.getTime()))deny('CLOCK_INVALID');return dt.toISOString()};
const READER='ai_task_b00106_observer_dev';

/** The data reader is purposely separate from the source-only ACK writer.
 * The independently authenticated login must already exist and be bound
 * to an actual TLS PostgreSQL connection (not a claimed role in a payload).
 *
 * Synthetic checker is available exclusively for isolated CI and never
 * accepted by a running DEV service.
 *
 * The returned eventRows contain original job claim event IDs, which include
 * old lease tokens. Keep this result strictly server-INTERNAL, never send it
 * to API clients, debug logs, or model prompts.
 */
export async function readB00106IndependentAckDbSnapshot({
 client,config,now=Date.now(),syntheticPrincipalChecker
}={}){
 if(!client||typeof client.query!=='function'||
    !Number.isSafeInteger(now)||now<0||!config||
    config.sourceCommit!==POSTNATIVE_SOURCE||
    config.provider!=='openai')
   deny('EXACT_SERVER_CONFIG_AND_CLIENT_REQUIRED');
 const synthetic=process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
 if(syntheticPrincipalChecker!==undefined&&(!synthetic||
    typeof syntheticPrincipalChecker!=='function'))
   deny('TEST_ONLY_PRINCIPAL_OVERRIDE_FORBIDDEN');
 let began=false;
 try{
  began=true;
  await client.query('BEGIN READ ONLY');
  const mode=await client.query('SHOW transaction_read_only');
  if(mode?.rows?.length!==1||mode.rows[0].transaction_read_only!=='on')
   deny('READ_ONLY_TRANSACTION_REQUIRED');
  await (syntheticPrincipalChecker??requireB00106DedicatedReaderPrincipal)(client);
  // Observer RLS policies are pinned to batch/job IDs, NOT status.
  // They continue working after PENDING -> FAILED -> WAITING_FOR_ACK.
  const q=await client.query(
   "SELECT j.status AS batch_status,j.evidence,j.bridge_callback_id::text AS expected_callback_id,"+
   "b.id::text AS bridge_id,b.source,b.external_id,b.status AS bridge_status,"+
   "b.owner,b.callback_id,b.result_summary,b.callback_received_at,b.result_verified_at "+
   "FROM public.autonomous_batches a "+
   "JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id "+
   "JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id "+
   "WHERE a.id=$1 AND a.company_id='default' AND j.job_key='B001-06'",
   [B006_BATCH]
  );
  const j=q?.rows?.[0],scope=scopeFor(B006_RECLAIM_BRIDGE);
  if(q?.rowCount!==1||q.rows.length!==1||!j||
     j.bridge_id!==B006_RECLAIM_BRIDGE||j.source!=='OPENCLAW'||
     j.external_id!=='batch:'+B006_BATCH+':job:'+B006_JOB||
     j.batch_status!=='FAILED'||j.bridge_status!=='WAITING_FOR_ACK'||
     j.owner!==B006_WORKER||j.expected_callback_id!==scope.callbackId||
     j.callback_id!==scope.callbackId||
     j.callback_received_at!==null||j.result_verified_at!==null||
     !Array.isArray(j.evidence)||j.evidence.length!==3||
     j.evidence.some(v=>typeof v!=='string'))
   deny('EXACT_B00106_WAITING_FOR_ACK_REQUIRED');
  const failure=findProof(j.evidence,'B00106_POSTNATIVE_FAILURE_PROOF',scope,config);
  const solution=findProof(j.evidence,'B00106_SOLUTION_PROOF',scope,config);
  const execution=findProof(j.evidence,'B00106_EXECUTION_PROOF',scope,config);
  if(j.result_summary!==execution.summary||
     failure.generationId!==failure.anchor?.generationId||
     solution.failureProofHash!==failure.proofHash||
     execution.failureProofHash!==failure.proofHash||
     execution.solutionProofHash!==solution.proofHash||
     !uuid(execution.resultReceiptId))
   deny('SEALED_FAILURE_SOLUTION_EXECUTION_MISMATCH');
  const events=await client.query(
   "SELECT id::text,event_id,kind,sender,payload,received_at "+
   "FROM ai_task_bridge.job_events WHERE job_id=$1 "+
   "ORDER BY received_at,id LIMIT 21",[B006_RECLAIM_BRIDGE]);
  // 11-event fourth claim -> 15 events pre-ACK; a renewed independent
  // custodian+Owner pair yields 13 -> 17. Any other count is suspicious.
  if(![15,17].includes(events?.rowCount)||
     events.rows?.length!==events.rowCount)
   deny('EXACT_FIFTEEN_OR_SEVENTEEN_PRE_ACK_EVENTS_REQUIRED');
  const es=events.rows,renewed=es.length===17;
  const prior=[
   ['JOB_CREATED','OPENCLAW'],['JOB_CLAIMED',B006_WORKER],
   ['B00106_NO_EFFECT_VERIFIED','cst-dev-independent-source-verifier'],
   ['B00106_NO_EFFECT_OWNER_APPROVED','OWNER'],
   ['JOB_CLAIMED',B006_WORKER],
   ['B00106_NO_EFFECT_RETRY1_VERIFIED','cst-dev-independent-source-verifier'],
   ['B00106_NO_EFFECT_RETRY1_OWNER_APPROVED','OWNER'],
   ['JOB_CLAIMED',B006_WORKER]
  ];
  if(prior.some(([kind,sender],i)=>es[i].kind!==kind||es[i].sender!==sender)||
     es[0].event_id!=='created:'+B006_RECLAIM_BRIDGE||
     es.some((e,i)=>i>0&&new Date(e.received_at).getTime()<
       new Date(es[i-1].received_at).getTime())||
     new Set(es.map(e=>e.event_id)).size!==es.length||
     new Set(es.map(e=>e.id)).size!==es.length)
   deny('EXACT_PRE_ACK_EVENT_ORDER_REQUIRED');
  const shift=renewed?2:0;
  const custodian=es[8+shift],owner=es[9+shift],
   fourth=es[10+shift],nonce=es[11+shift],
   failed=es[12+shift],solutionClaim=es[13+shift];
  if(es[8].kind!=='B00106_POSTNATIVE_BLOCKED_VERIFIED'||
     es[9].kind!=='B00106_POSTNATIVE_OWNER_APPROVED'||
     es[9].payload?.custodianReceiptId!==es[8].id||
     (renewed&&(
       es[10].kind!=='B00106_POSTNATIVE_CUSTODIAN_REFRESHED'||
       es[11].kind!=='B00106_POSTNATIVE_OWNER_REAPPROVED'||
       es[10].sender!=='cst-dev-independent-source-verifier'||
       es[11].sender!=='OWNER'||
       es[10].payload?.previousCustodianReceiptId!==es[8].id||
       es[11].payload?.custodianReceiptId!==es[10].id))||
     owner.sender!=='OWNER'||
     failure.anchor.custodianReceiptId!==custodian.id||
     failure.anchor.ownerReceiptId!==owner.id||
     fourth.kind!=='JOB_CLAIMED'||fourth.id!==failure.claimReceiptId||
     fourth.payload?.custodianReceiptId!==custodian.id||
     fourth.payload?.ownerReceiptId!==owner.id||
     nonce.kind!=='B00106_POSTNATIVE_NONCE_USED'||
     nonce.id!==failure.nonceReceiptId||
     failed.kind!=='WORKER_FAILED'||failed.id!==failure.failureReceiptId||
     solutionClaim.kind!=='JOB_CLAIMED'||
     solutionClaim.id!==solution.claimReceiptId||
     es[14+shift].id!==execution.resultReceiptId)
   deny('RENEWED_CUSTODIAN_OWNER_AND_FOURTH_CLAIM_NOT_BOUND');
  const history=verifyB00106PostnativeFailureHistory(es,failure);
  if(history?.mode!=='GENUINE_POSTNATIVE_FAILURE'||
     history?.releaseDecision!=='NO_GO')
   deny('FOURTH_CLAIM_NONCE_FAILURE_HISTORY_NOT_VERIFIED');
  const digest=b00106AckEventsSha256(es);
  const result=es[14+shift];
  if(!result||result.kind!=='RESULT_RECORDED'||result.sender!==B006_WORKER||
     result.event_id!=='b00106-result:'+execution.native.runId||
     result.payload?.executionProofHash!==execution.proofHash||
     result.payload?.solutionProofHash!==solution.proofHash||
     result.payload?.failureProofHash!==failure.proofHash||
     result.payload?.summaryHash!==evidenceHash(j.result_summary)||
     result.payload?.callbackId!==scope.callbackId||
     events.rows.some(e=>e.kind==='CALLBACK_ACK'))
   deny('RESULT_RECEIPT_MISMATCH_OR_ACK_PRESENT');
  const tick=await client.query('SELECT clock_timestamp() AS observed_at');
  const observedAt=iso(tick?.rows?.[0]?.observed_at);
  if(Date.parse(observedAt)>now+5000||now-Date.parse(observedAt)>30000)
   deny('UNTRUSTED_DATABASE_OBSERVATION_CLOCK');
  const preflight={
   scope:'CST-DEV-B00106-OPENAI-SOLUTION',...scope,config,
   batchStatus:j.batch_status,bridgeStatus:j.bridge_status,
   callbackRecorded:true,receiverVerified:false,
   proofs:{failure,solution,execution}
  };
  return Object.freeze({
   kind:'B00106_POSTNATIVE_DEDICATED_ACK_DB_READBACK',
   readerRole:READER,
   roleVerifiedByPostgreSQL:syntheticPrincipalChecker===undefined,
   serverSideDirectTlsRequired:true,
   observedAt,eventRows:events.rows,preflight,
   dbHistorySha256:digest,
   preflightSha256:evidenceHash(preflight),
   resultSummary:j.result_summary,
   resultReceiptId:execution.resultReceiptId,
   liveDatabaseNotContactedByTests:syntheticPrincipalChecker!==undefined,
   claimEventIdsContainSecret:true,
   nativeDellObservationVerified:false,
   receiverAckIssued:false,ownerAccepted:false,
   grantsResult:false,grantsAck:false,releaseDecision:'NO_GO'
  });
 }finally{
  // Never COMMIT. A failed/bogus proof must not leave a reader transaction
  // open, even when PostgreSQL rejected a query or RLS returned no rows.
  if(began)await client.query('ROLLBACK');
 }
}
