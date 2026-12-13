// CST-DEV recovery: live read-only snapshot using the existing dedicated
// observer. Only a sanitized checkpoint is returned, never a lease token,
// event payload, DSN or receipt signature. This is NOT execution authority.
import {requireB00106DedicatedReaderPrincipal} from '../../artifacts/api-server/src/lib/b00106-postnative-reader-principal.mjs';
import {inspectB00106ExpiredV2RecoveryCheckpoint} from '../../artifacts/api-server/src/lib/b00106-v2-recorded-custodian-otp-window.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';

const deny=code=>{throw Error('B00106_RECOVERY_CHECKPOINT_'+code)};
const iso=value=>{
 const d=new Date(value);if(!Number.isFinite(d.getTime()))deny('TIME_INVALID');
 return d.toISOString();
};
export async function readB00106RecoveryCurrentCheckpoint({client}={}){
 if(!client||typeof client.query!=='function')deny('DEDICATED_CLIENT_REQUIRED');
 let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  const principal=await requireB00106DedicatedReaderPrincipal(client);
  if(principal.readOnly!==true||principal.tlsVerified!==true||principal.grantsClaim!==false)
   deny('READ_ONLY_PRINCIPAL_REQUIRED');
  const job=await client.query(
   'SELECT a.id::text AS batch_id,j.job_key,j.status AS batch_status,'+
   'j.evidence,j.bridge_callback_id::text AS expected_callback_id,'+
   'b.id::text AS id,b.source,b.external_id,b.status AS bridge_status,'+
   'b.owner,b.lease_token::text AS lease_token,b.lease_until,'+
   'b.callback_id,b.callback_received_at,b.result_verified_at '+
   'FROM public.autonomous_batches a '+
   'JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id '+
   'JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id '+
   "WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key='B001-06'",
   [B006_RECLAIM_BATCH]);
  if(job?.rowCount!==1||job.rows?.length!==1||
     job.rows[0].id!==B006_RECLAIM_BRIDGE||job.rows[0].expected_callback_id!==B006_RECLAIM_CALLBACK)
   deny('EXACT_JOB_REQUIRED');
  const events=await client.query(
   'SELECT id::text,event_id,kind,sender,payload,received_at '+
   'FROM ai_task_bridge.job_events WHERE job_id=$1::uuid '+
   'ORDER BY received_at,id LIMIT 14',[B006_RECLAIM_BRIDGE]);
  if(events?.rowCount!==13||events.rows?.length!==13)deny('EXACT_HISTORY_REQUIRED');
  const clock=await client.query('SELECT clock_timestamp() AS observed_at');
  if(clock?.rowCount!==1||clock.rows?.length!==1)deny('DB_CLOCK_REQUIRED');
  const row={...job.rows[0],lease_until:iso(job.rows[0].lease_until)};
  const history=events.rows.map(e=>({...e,received_at:iso(e.received_at)}));
  const proof=inspectB00106ExpiredV2RecoveryCheckpoint({row,events:history,
   dbObservedAt:iso(clock.rows[0].observed_at)});
  if(proof.historicalSignatureVerifiedAtReceipt!==true||proof.grantsClaim!==false||
    proof.grantsAck!==false||proof.eventCount!==13||proof.historicalClaimCount!==3)
   deny('CHECKPOINT_MISMATCH');
  await client.query('ROLLBACK');begun=false;
  return Object.freeze({...proof,readerPrincipalAndDatabaseTlsChecked:true,
   // The caller still owns authentication of the direct connector and must
   // not treat this summary as an Owner approval or generation reservation.
   connectorAuthenticationRequired:true});
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}
