// CST-DEV B001-06: strict PRECLAIM shape check through an independently
// authenticated READ ONLY PostgreSQL transaction. No claims, DB writes,
// Owner actions, release, worker or ACK. Never expose the lease token.
import {requireB00106DedicatedReaderPrincipal} from '../../artifacts/api-server/src/lib/b00106-postnative-reader-principal.mjs';
import {postnativeReadiness} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
const deny=x=>{throw Error('B00106_POSTNATIVE_PRECLAIM_READER_'+x)};
const date=x=>{const n=Date.parse(x);if(!Number.isFinite(n))deny('DATE_INVALID');return n};
const iso=x=>{const t=new Date(x);if(!Number.isFinite(t.getTime()))deny('DATE_INVALID');return t.toISOString()};
export function verifyExactB00106Preclaim(row,events,at){
 if(!Array.isArray(events)||events.length!==10)
  deny('EXACT_TEN_PRECLAIM_EVENTS_REQUIRED');
 const claimCount=events.filter(x=>x.kind==='JOB_CLAIMED').length;
 if(claimCount!==3)deny('EXACT_THREE_HISTORIC_CLAIMS_REQUIRED');
 const ready=postnativeReadiness(row,events,at);
 if(ready?.enabled!==true||ready.readiness!=='POSTNATIVE_APPROVAL_EXPIRED'||
   ready.bridgeJobId!==B006_RECLAIM_BRIDGE)
  deny('ORIGINAL_OWNER_APPROVAL_NOT_EXPIRED');
 return Object.freeze({kind:'B00106_POSTNATIVE_EXACT_PRECLAIM_READBACK',
  batchId:B006_RECLAIM_BATCH,bridgeId:B006_RECLAIM_BRIDGE,
  eventCount:10,claimCount:3,oldLeaseExpired:true,oldApprovalExpired:true,
  callbackPresent:false,resultVerified:false,ackPresent:false,
  readOnly:true,releaseDecision:'NO_GO',
  grantsClaim:false,grantsExecution:false,grantsAck:false});
}
export async function inspectB00106PreclaimState(client){
 if(!client||typeof client.query!=='function')deny('CLIENT_REQUIRED');
 const mode=await client.query('SHOW transaction_read_only');
 if(mode?.rows?.length!==1||mode.rows[0].transaction_read_only!=='on')
  deny('READ_ONLY_TRANSACTION_REQUIRED');
 await requireB00106DedicatedReaderPrincipal(client);
 const job=await client.query(
  "SELECT j.batch_id::text AS batch_id,j.job_key,j.status AS batch_status,"+
  "j.evidence,j.bridge_callback_id::text AS expected_callback_id,"+
  "b.id::text AS id,b.source,b.external_id,b.status AS bridge_status,"+
  "b.owner,b.lease_token::text AS lease_token,b.lease_until,"+
  "b.callback_id,b.callback_received_at,b.result_verified_at "+
  "FROM public.autonomous_batches a "+
  "JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id "+
  "JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id "+
  "WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key='B001-06'",
  [B006_RECLAIM_BATCH]);
 if(job?.rowCount!==1||job.rows?.length!==1)
  deny('EXACT_ONE_SCOPED_BATCH_JOB_REQUIRED');
 const raw=job.rows[0];
 if(raw.batch_id!==B006_RECLAIM_BATCH||raw.id!==B006_RECLAIM_BRIDGE)
  deny('BATCH_OR_BRIDGE_ID_MISMATCH');
 const result=await client.query(
  'SELECT id::text,event_id,kind,sender,payload,received_at '+
  'FROM ai_task_bridge.job_events WHERE job_id=$1::uuid '+
  'ORDER BY received_at,id LIMIT 11',[B006_RECLAIM_BRIDGE]);
 // Fetch 11 rather than 10 to detect one surplus before consuming consent.
 if(result?.rowCount!==10||result.rows?.length!==10)
  deny('EXACT_TEN_PRECLAIM_EVENTS_REQUIRED');
 const events=result.rows.map(x=>({...x,received_at:iso(x.received_at)}));
 const server=await client.query('SELECT clock_timestamp() AS observed_at');
 if(server?.rows?.length!==1)deny('SERVER_CLOCK_REQUIRED');
 const at=date(server.rows[0].observed_at);
 // Verify every historical receipt, fence and expired Owner approval.
 const row={...raw,lease_until:iso(raw.lease_until)};
 return verifyExactB00106Preclaim(row,events,at);
}
