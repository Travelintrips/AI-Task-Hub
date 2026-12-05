// CST-DEV B001-06: read-only 12/13/14 v2 status observer.
// No v2 endpoint, claim, authentication token export, result, worker or ACK.
// Call only from a separately provisioned direct TLS/RLS read-only transaction.
import {requireB00106DedicatedReaderPrincipal} from './b00106-postnative-reader-principal.mjs';
import {inspectPostnativeV2} from './b00106-postnative-v2-contract.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK} from
 './b00106-noeffect-reclaim.mjs';
const deny=x=>{throw Error('B00106_POSTNATIVE_V2_READER_'+x)};
const toIso=x=>{
 const d=new Date(x);if(!Number.isFinite(d.getTime()))deny('INVALID_TIME');
 return d.toISOString();
};
/**
 * This routine does not create its own authenticated client; the existing
 * direct-reader driver supplies that, and this guard rejects any client that
 * has not entered a PostgreSQL READ ONLY transaction under the dedicated RLS
 * principal. Result always NO_GO and does not expose the lease token.
 */
export async function readB00106V2Status(client){
 if(!client||typeof client.query!=='function')deny('CLIENT_REQUIRED');
 const mode=await client.query('SHOW transaction_read_only');
 if(mode?.rows?.length!==1||mode.rows[0].transaction_read_only!=='on')
   deny('READ_ONLY_TRANSACTION_REQUIRED');
 await requireB00106DedicatedReaderPrincipal(client);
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
    job.rows[0].id!==B006_RECLAIM_BRIDGE||
    job.rows[0].expected_callback_id!==B006_RECLAIM_CALLBACK)
   deny('SCOPED_JOB_NOT_UNIQUE');
 const events=await client.query(
  'SELECT id::text,event_id,kind,sender,payload,received_at '+
  'FROM ai_task_bridge.job_events WHERE job_id=$1::uuid '+
  'ORDER BY received_at,id LIMIT 15',[B006_RECLAIM_BRIDGE]);
 if(![12,13,14].includes(events?.rowCount)||
    events.rows?.length!==events.rowCount)
   deny('EXACT_12_13_14_EVENTS_REQUIRED');
 const clock=await client.query('SELECT clock_timestamp() AS observed_at');
 if(clock?.rowCount!==1||clock.rows?.length!==1)
   deny('SERVER_CLOCK_UNAVAILABLE');
 const row={...job.rows[0],lease_until:toIso(job.rows[0].lease_until)};
 const normalized=events.rows.map(e=>({...e,received_at:toIso(e.received_at)}));
 const result=inspectPostnativeV2({row,events:normalized,
   now:Date.parse(toIso(clock.rows[0].observed_at))});
 if(result.releaseDecision!=='NO_GO_V2_CUSTODY_REVIEW_REQUIRED'||
    result.grantsClaim!==false||result.grantsAck!==false)
   deny('UNEXPECTED_AUTHORITY');
 return Object.freeze({...result,scopedRoleVerified:true,readOnly:true,
   // The caller must still authenticate its separate direct TLS source.
   independentDbAuthenticated:false});
}
