// B001-06 successor: read the original accepted B001-05 proof, not a
// synthetic/copied predecessor PASS. This module is intentionally unmounted.
// No credentials, grants, schema, write, lease, claim, or dispatch.
import {B005_BATCH,B005_JOB,B005_NORMAL,B005_RECOVERY,readB005Proof,
 validateB005Summary,b005FailureReason,evidenceHash,canonicalJson} from './b00105-failed-recovery.mjs';
export const B00106_PREDECESSOR_BRIDGE='11a51a2c-05f6-4a4f-972a-6b88f19b6e7d';
export const B00106_PREDECESSOR_ADMISSION='b00105-owner-20261203-pr282';
const RECEIVER='cst-dev-independent-source-verifier';
const deny=x=>{throw Error('B00106_SUCCESSOR_PREDECESSOR_'+x)};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function at(value){if(typeof value!=='string'&&!(value instanceof Date))deny('TIME');const n=new Date(value).getTime();if(!Number.isFinite(n))deny('TIME');return n}
const iso=v=>new Date(at(v)).toISOString();
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
// Same exact result hash as the original B001-05 acceptance route. The
// lease token and claim event ID suffix stay inside PostgreSQL.
export const B00106_PREDECESSOR_SQL=`
SELECT jsonb_build_object(
 'batchId',j.batch_id,'jobKey',j.job_key,'companyId',a.company_id,
 'bridgeId',b.id,'source',b.source,'externalId',b.external_id,
 'batchStatus',j.status,'bridgeStatus',b.status,'owner',b.owner,
 'checkpoint',j.checkpoint,'evidence',j.evidence,
 'expectedCallbackId',j.bridge_callback_id,'callbackId',b.callback_id,
 'resultSummary',b.result_summary,'resultVerifiedAt',b.result_verified_at,
 'callbackReceivedAt',b.callback_received_at,
 'outboxStatus',(SELECT o.status FROM public.autonomous_batch_dispatch_outbox o
   WHERE o.batch_id=j.batch_id AND o.job_key=j.job_key),
 'events',(SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',e.id,'kind',e.kind,'sender',e.sender,'payload',e.payload,
   'receivedAt',e.received_at,
   'eventId',CASE WHEN e.kind='JOB_CLAIMED' THEN NULL ELSE e.event_id END,
   'normalClaimIdShape',e.kind='JOB_CLAIMED' AND e.event_id LIKE 'claimed:%',
   'currentRecoveryFence',coalesce(e.kind='JOB_CLAIMED' AND
      e.event_id='b00105-recovery-claimed:'||b.lease_token::text,false),
   'resultHashMatches',coalesce(e.kind='RESULT_RECORDED' AND
     e.payload->>'resultHash'=encode(sha256(convert_to(array_to_json(ARRAY[
       j.batch_id::text,j.job_key,b.owner,b.lease_token::text,j.bridge_callback_id,
       b.result_summary,e.payload->>'admissionId'])::text,'UTF8')),'hex'),false)
 ) ORDER BY e.received_at,e.id),'[]'::jsonb)
 FROM (SELECT * FROM ai_task_bridge.job_events WHERE job_id=b.id
       ORDER BY received_at,id LIMIT 8) e),
 'dbObservedAt',clock_timestamp()
) AS snapshot
FROM public.autonomous_batch_jobs j
JOIN public.autonomous_batches a ON a.id=j.batch_id
JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key=$2 AND b.id=$3::uuid`;

export function inspectB00106SuccessorPredecessor(s){
 if(!s||s.batchId!==B005_BATCH||s.jobKey!==B005_JOB||s.companyId!=='default'||
 s.bridgeId!==B00106_PREDECESSOR_BRIDGE||s.source!=='OPENCLAW'||
 s.externalId!=='batch:'+B005_BATCH+':job:'+B005_JOB||s.batchStatus!=='PASS'||
 s.bridgeStatus!=='COMPLETED'||s.owner!==B005_RECOVERY||s.outboxStatus!=='DELIVERED'||
 typeof s.expectedCallbackId!=='string'||!s.expectedCallbackId||s.callbackId!==s.expectedCallbackId||
 !Array.isArray(s.evidence)||s.evidence.some(x=>typeof x!=='string')||
 !Array.isArray(s.events)||s.events.length!==7)deny('ORIGINAL_ACCEPTANCE_REQUIRED');
 const observed=at(s.dbObservedAt);
 const events=s.events;
 if(events.some((e,i)=>!uuid(e?.id)||at(e.receivedAt)>observed||
   (i>0&&at(e.receivedAt)<at(events[i-1].receivedAt)))||
 new Set(events.map(e=>e.id)).size!==7||
 events.filter(e=>e.kind==='JOB_CLAIMED').length!==3)deny('EVENT_HISTORY');
 const accepted=s.evidence.flatMap(x=>{try{const v=JSON.parse(x);return v?.kind==='B00105_FUNCTIONAL_ACCEPTANCE'?[v]:[]}catch{return []}});
 if(accepted.length!==1||accepted[0].admissionId!==B00106_PREDECESSOR_ADMISSION)deny('ACCEPTANCE_IDENTITY');
 const a=accepted[0],scope={batchId:B005_BATCH,jobKey:B005_JOB,bridgeJobId:s.bridgeId,callbackId:s.expectedCallbackId};
 let proof,result;
 try{proof=readB005Proof(s.evidence,scope,B00106_PREDECESSOR_ADMISSION);
 result=validateB005Summary(s.resultSummary,proof)}catch{deny('NATIVE_PROOF_INVALID')}
 const normal=events.find(e=>e.id===proof.normalClaim.id);
 const failure=events.find(e=>e.id===proof.failureReceipt.id);
 const claims=events.filter(e=>e.kind==='JOB_CLAIMED'&&e.currentRecoveryFence===true);
 const results=events.filter(e=>e.kind==='RESULT_RECORDED'),acks=events.filter(e=>e.kind==='CALLBACK_ACK');
 if(!normal||normal.kind!=='JOB_CLAIMED'||normal.sender!==B005_NORMAL||
 normal.normalClaimIdShape!==true||iso(normal.receivedAt)!==proof.normalClaim.receivedAt||
 !failure||failure.kind!=='WORKER_FAILED'||failure.sender!==B005_NORMAL||
 failure.eventId!==proof.failureReceipt.eventId||
 failure.payload?.reason!==b005FailureReason(proof.workerRun,scope)||
 iso(failure.receivedAt)!==proof.failureReceipt.receivedAt||
 events.filter(e=>e.kind==='WORKER_FAILED').length!==1||at(failure.receivedAt)<at(normal.receivedAt)||
 at(proof.recordedAt)<at(failure.receivedAt)||claims.length!==1||results.length!==1||acks.length!==1)deny('RECEIPT_CHAIN');
 const c=claims[0],r=results[0],ack=acks[0];
 if(c.sender!==B005_RECOVERY||c.payload?.failedRecovery!==true||
 c.payload?.admissionId!==B00106_PREDECESSOR_ADMISSION||c.payload?.failureProofHash!==proof.failureProofHash||
 c.payload?.batchId!==B005_BATCH||c.payload?.jobKey!==B005_JOB||
 at(c.receivedAt)<at(proof.recordedAt)||r.sender!==B005_RECOVERY||
 r.eventId!=='b00105-recovery-result:'+result.runId||r.payload?.failedRecovery!==true||
 r.payload?.admissionId!==B00106_PREDECESSOR_ADMISSION||r.payload?.failureProofHash!==proof.failureProofHash||
 r.payload?.callbackId!==s.expectedCallbackId||!hex(r.payload?.resultHash)||r.resultHashMatches!==true||
 ack.sender!==RECEIVER||ack.payload?.callbackId!==s.expectedCallbackId||
 at(r.receivedAt)<at(c.receivedAt)||at(ack.receivedAt)<at(r.receivedAt)||
 at(s.resultVerifiedAt)<at(ack.receivedAt)-1000||at(s.callbackReceivedAt)<at(ack.receivedAt)-1000||
 at(s.resultVerifiedAt)>observed||at(s.callbackReceivedAt)>observed)deny('RESULT_ACK_CHAIN');
 if(a.failureProofHash!==proof.failureProofHash||a.failureRunId!==proof.workerRun.runId||
 a.recoveryRunId!==result.runId||a.resultReceiptId!==r.id||a.ackReceiptId!==ack.id||a.receiver!==ack.sender||
 !same(a.checks,result.checks)||!same(a.evidenceFile,result.evidenceFile)||!same(a.nativeReceiptFile,result.nativeReceiptFile)||
 typeof s.checkpoint!=='string'||!s.checkpoint.startsWith('FUNCTIONAL_COMPLETE_B00105 '+result.runId+';'))deny('ACCEPTANCE_BINDING');
 return Object.freeze({kind:'B00106_SUCCESSOR_ORIGINAL_PREDECESSOR_READBACK',
  predecessorBridgeId:s.bridgeId,predecessorJobKey:B005_JOB,
  resultReceiptId:r.id,ackReceiptId:ack.id,acceptanceSha256:evidenceHash(a),
  originalPredecessorProofMatched:true,dbObservedAt:iso(s.dbObservedAt),
  // Shape verification is not proof of the caller's database provenance.
  independentDbAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_SUCCESSOR_AUTHORIZATION_REQUIRED'});
}
// Caller must own an existing authorized reader client. No new role or
// connection is created here. The present B00106 observer RLS cannot see
// B00105, so this fails closed until a reviewed reader path is available.
export async function readB00106SuccessorPredecessor({client}={}){
 if(!client||typeof client.query!=='function')deny('READER_REQUIRED');
 let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  const mode=await client.query("SELECT current_setting('transaction_read_only') AS ro,current_setting('transaction_isolation') AS isolation");
  if(mode.rowCount!==1||mode.rows[0]?.ro!=='on'||mode.rows[0]?.isolation!=='repeatable read')deny('READ_ONLY_REQUIRED');
  const q=await client.query(B00106_PREDECESSOR_SQL,[B005_BATCH,B005_JOB,B00106_PREDECESSOR_BRIDGE]);
  if(q.rowCount!==1||q.rows?.length!==1)deny('EXACT_ORIGINAL_PREDECESSOR_REQUIRED');
  const result=inspectB00106SuccessorPredecessor(q.rows[0].snapshot);
  await client.query('ROLLBACK');begun=false;return result;
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}
