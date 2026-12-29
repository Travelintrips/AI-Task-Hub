// CST-DEV B001-06: independently reconstruct the ONE renewed producer
// claim request from 12 real PostgreSQL events (not a model/HTTP body).
// No DB writes, claim dispatch, lease, native worker, or ACK.
import {requireB00106DedicatedReaderPrincipal} from '../../artifacts/api-server/src/lib/b00106-postnative-reader-principal.mjs';
import {postnativeClaimIntent,POSTNATIVE_REFRESH_CUSTODIAN,POSTNATIVE_REFRESH_OWNER} from
 '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK} from
 '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';

const deny=x=>{throw Error('B00106_POSTNATIVE_APPROVAL_READER_'+x)};
const iso=x=>{const n=new Date(x);if(!Number.isFinite(n.getTime()))deny('BAD_TIME');return n.toISOString()};
const date=x=>{const n=Date.parse(x);if(!Number.isFinite(n))deny('BAD_TIME');return n};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function verifyFreshB00106RenewedApproval(row,events,at){
 if(!Number.isFinite(at)||!Array.isArray(events)||events.length!==12)
  deny('EXACT_TWELVE_EVENTS_REQUIRED');
 if(events.filter(e=>e.kind==='JOB_CLAIMED').length!==3||
    events[10]?.kind!==POSTNATIVE_REFRESH_CUSTODIAN||
    events[10]?.sender!=='cst-dev-independent-source-verifier'||
    events[11]?.kind!==POSTNATIVE_REFRESH_OWNER||events[11]?.sender!=='OWNER'||
    !uuid.test(events[10]?.id??'')||!uuid.test(events[11]?.id??'')||
    !events[11]?.payload?.ownerId||
    typeof events[11].payload.ownerId!=='string')
   deny('INDEPENDENT_RENEWED_TWO_PARTY_RECEIPTS_REQUIRED');
 const freshCustodian=events[10],freshOwner=events[11];
 const cTime=date(freshCustodian.received_at),oTime=date(freshOwner.received_at);
 // Leave at least three minutes for the root/worker handoff after the one-time
 // 300-second approval window. This narrow bound is operational, not a renewal.
 if(at-cTime>120000||at-oTime>120000||
    cTime>at+5000||oTime>at+5000||oTime<cTime)
   deny('INSUFFICIENT_RENEWAL_WINDOW_REMAINING');
 const approval={
   thirdClaimReceiptId:events[7].id,
   custodianReceiptId:freshCustodian.id,
   ownerReceiptId:freshOwner.id,
   evidenceSha256:freshCustodian.payload?.evidenceSha256,
   leaseSeconds:900
 };
 // The existing atomically fenced API-side validation contract remains
 // authoritative. This read-only check refuses wrong source/fence/lineage,
 // failed or already ACK'd jobs, stale custodian, replayed Owner, extra events.
 const verified=postnativeClaimIntent(row,events,approval,at);
 if(verified?.custodian?.id!==approval.custodianReceiptId||
    verified?.owner?.id!==approval.ownerReceiptId||
    verified?.third?.id!==approval.thirdClaimReceiptId)
   deny('APPROVAL_LINEAGE_MISMATCH');
 return Object.freeze({
  kind:'B00106_POSTNATIVE_RENEWED_APPROVAL_OBSERVED',
  batchId:B006_RECLAIM_BATCH,bridgeId:B006_RECLAIM_BRIDGE,
  approval:Object.freeze(approval),eventCount:12,claimCount:3,
  independentReadOnly:true,latestCustodianAgeMs:at-cTime,
  latestOwnerAgeMs:at-oTime,grantsClaim:false,grantsExecution:false,
  grantsAck:false,releaseDecision:'NO_GO_UNTIL_EXPLICIT_PRODUCER_CLAIM'
 });
}
export async function readB00106RenewedProducerApproval(client,{now=Date.now()}={}){
 if(!client||typeof client.query!=='function'||!Number.isFinite(now))
  deny('CLIENT_REQUIRED');
 const mode=await client.query('SHOW transaction_read_only');
 if(mode?.rows?.[0]?.transaction_read_only!=='on')
  deny('READ_ONLY_TRANSACTION_REQUIRED');
 await requireB00106DedicatedReaderPrincipal(client);
 const j=await client.query(
  'SELECT a.id::text AS batch_id,bj.job_key,bj.status AS batch_status,'+
  'bj.evidence,bj.bridge_callback_id::text AS expected_callback_id,'+
  'b.id::text AS id,b.source,b.external_id,b.status AS bridge_status,'+
  'b.owner,b.lease_token::text AS lease_token,b.lease_until,'+
  'b.callback_id,b.callback_received_at,b.result_verified_at '+
  'FROM public.autonomous_batches a '+
  'JOIN public.autonomous_batch_jobs bj ON bj.batch_id=a.id '+
  'JOIN ai_task_bridge.jobs b ON b.id=bj.bridge_job_id '+
  "WHERE a.id=$1::uuid AND a.company_id='default' AND bj.job_key='B001-06'",
  [B006_RECLAIM_BATCH]);
 if(j?.rowCount!==1||j.rows?.length!==1||j.rows[0].id!==B006_RECLAIM_BRIDGE||
   j.rows[0].expected_callback_id!==B006_RECLAIM_CALLBACK)
  deny('SCOPED_B00106_JOB_NOT_UNIQUE');
 const e=await client.query('SELECT id::text,event_id,kind,sender,payload,received_at '+
  'FROM ai_task_bridge.job_events WHERE job_id=$1::uuid '+
  'ORDER BY received_at,id LIMIT 13',[B006_RECLAIM_BRIDGE]);
 if(e?.rowCount!==12||e.rows?.length!==12)deny('EXACT_TWELVE_EVENTS_REQUIRED');
 const rows=e.rows.map(x=>({...x,received_at:iso(x.received_at)}));
 const c=await client.query('SELECT clock_timestamp() AS observed_at');
 if(c?.rows?.length!==1)deny('SERVER_CLOCK_UNAVAILABLE');
 const row={...j.rows[0],lease_until:iso(j.rows[0].lease_until)};
 return verifyFreshB00106RenewedApproval(row,rows,date(c.rows[0].observed_at));
}
