// CST-DEV B001-06: independent, server-INTERNAL PostgreSQL observation.
// Source-only. No HTTP endpoint, signer, worker, claim, ACK, or DB writes.
// DO NOT serialize the returned claimEventId to clients: it contains a lease token.
import {createHash} from 'node:crypto';
import {requireB00106DedicatedReaderPrincipal} from './b00106-postnative-reader-principal.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,POSTNATIVE_RUN,
 POSTNATIVE_SOURCE,POSTNATIVE_REFRESH_CUSTODIAN,POSTNATIVE_REFRESH_OWNER,
 POSTNATIVE_IMMUTABLE} from './b00106-postnative-recovery.mjs';
const deny=x=>{throw Error('B00106_POSTNATIVE_DB_READER_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const iso=x=>{const d=new Date(x);if(!Number.isFinite(d.getTime()))deny('BAD_DATE');return d.toISOString()};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);

/**
 * Requires an authenticated, separately provisioned, read-only PG client.
 * Caller is responsible for its DB identity/RLS. This function cannot attest
 * which DB role supplied the client, so it CANNOT authorize a worker result.
 * The client is expected to be inside a caller-controlled READ ONLY transaction.
 */
export async function readB00106PostnativeDbFacts(client,{now=Date.now()}={}) {
 if(!client||typeof client.query!=='function'||!Number.isFinite(now))
   deny('CLIENT_REQUIRED');
 // Check the actual server transaction is read-only. This is not an
 // authentication assertion; authentication must happen at the caller.
 const mode=await client.query('SHOW transaction_read_only');
 if(mode?.rows?.length!==1||mode.rows[0].transaction_read_only!=='on')
   deny('READ_ONLY_TRANSACTION_REQUIRED');
 // Bind this reader to an authenticated, direct, non-impersonated DEV
 // PostgreSQL login. Do not silently reuse the service-role connection.
 await requireB00106DedicatedReaderPrincipal(client);
 const result=await client.query(
  "SELECT j.batch_id::text AS batch_id,j.job_key,j.status AS batch_status,"+
  "j.evidence,j.bridge_callback_id::text AS expected_callback_id,"+
  "b.id::text AS bridge_id,b.source,b.status AS bridge_status,"+
  "b.owner,b.lease_token::text AS lease_token,b.lease_until,"+
  "b.callback_id,b.callback_received_at,b.result_verified_at "+
  "FROM autonomous_batches a "+
  "JOIN autonomous_batch_jobs j ON j.batch_id=a.id "+
  "JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id "+
  "WHERE a.id=$1 AND a.company_id='default' AND j.job_key='B001-06'",
  [B006_RECLAIM_BATCH]);
 if(result?.rowCount!==1||result.rows?.length!==1)
   deny('JOB_NOT_UNIQUE');
 const j=result.rows[0];
 if(j.batch_id!==B006_RECLAIM_BATCH||j.job_key!=='B001-06'||
  j.bridge_id!==B006_RECLAIM_BRIDGE||j.batch_status!=='PENDING'||
  j.bridge_status!=='RUNNING'||j.source!=='OPENCLAW'||
  j.owner!=='gpt02-dev'||!uuid(j.lease_token)||
  !Array.isArray(j.evidence)||j.evidence.length!==0||
  j.callback_id!==null||j.callback_received_at!==null||
  j.result_verified_at!==null)
   deny('JOB_STATE_CHANGED');
 const events=await client.query(
  "SELECT id::text,event_id,kind,sender,payload,received_at "+
  "FROM ai_task_bridge.job_events WHERE job_id=$1 "+
  "ORDER BY received_at,id LIMIT 14",[B006_RECLAIM_BRIDGE]);
 // Original 8 + fresh custodian/Owner + claim (11), OR exactly one
 // renewed custodian/Owner pair before the same ONE fourth claim (13).
 // Fetch one beyond the maximum to reject even a single extra event.
 if(![11,13].includes(events?.rowCount)||events.rows?.length!==events.rowCount)
   deny('EXACT_11_OR_13_EVENTS_REQUIRED');
 const es=events.rows;
 const historic=[
  ['JOB_CREATED','OPENCLAW'],
  ['JOB_CLAIMED','gpt02-dev'],
  ['B00106_NO_EFFECT_VERIFIED','cst-dev-independent-source-verifier'],
  ['B00106_NO_EFFECT_OWNER_APPROVED','OWNER'],
  ['JOB_CLAIMED','gpt02-dev'],
  ['B00106_NO_EFFECT_RETRY1_VERIFIED','cst-dev-independent-source-verifier'],
  ['B00106_NO_EFFECT_RETRY1_OWNER_APPROVED','OWNER'],
  ['JOB_CLAIMED','gpt02-dev']
 ];
 if(es.some((e,i)=>!uuid(e.id)||typeof e.event_id!=='string'||!e.event_id||
    !Number.isFinite(Date.parse(e.received_at))||
    (i>0&&Date.parse(e.received_at)<Date.parse(es[i-1].received_at)))||
    new Set(es.map(e=>e.id)).size!==es.length||
    new Set(es.map(e=>e.event_id)).size!==es.length||
    historic.some(([kind,sender],i)=>es[i].kind!==kind||es[i].sender!==sender)||
    es[0].event_id!=='created:'+B006_RECLAIM_BRIDGE||
    ![1,4,7].every(i=>es[i].event_id.startsWith('claimed:')&&
      uuid(es[i].event_id.slice(8)))||
    es[8].payload?.thirdClaimReceiptId!==es[7].id||
    es[8].payload?.thirdFenceSha256!==sha(es[7].event_id.slice(8))||
    es[9].payload?.evidenceSha256!==es[8].payload?.evidenceSha256)
   deny('HISTORIC_EVENT_LINEAGE_CHANGED');
 const renewed=es.length===13;
 const priorCustodian=es[8],priorOwner=es[9];
 const custodian=renewed?es[10]:priorCustodian;
 const owner=renewed?es[11]:priorOwner;
 const claim=es[es.length-1];
 const fourthClaimTime=Date.parse(claim.received_at);
 const receiptTime=Date.parse(custodian.received_at);
 const ownerTime=Date.parse(owner.received_at);
 if(priorCustodian.kind!==POSTNATIVE_CUSTODIAN||
    priorCustodian.sender!=='cst-dev-independent-source-verifier'||
    priorCustodian.payload?.thirdClaimReceiptId!==es[7].id||
    priorCustodian.payload?.thirdFenceSha256!==sha(es[7].event_id.slice(8))||
    priorOwner.kind!==POSTNATIVE_OWNER||priorOwner.sender!=='OWNER'||
    priorOwner.payload?.thirdClaimReceiptId!==es[7].id||
    priorOwner.payload?.custodianReceiptId!==priorCustodian.id||
    priorOwner.payload?.evidenceSha256!==priorCustodian.payload?.evidenceSha256||
    !uuid(priorCustodian.id)||!uuid(priorOwner.id))
   deny('ORIGINAL_POSTNATIVE_APPROVAL_LINEAGE_CHANGED');
 if(renewed){
   // The two NEW receipts must exist in the expected exact 11th/12th
   // positions. The old Owner's signature cannot substitute for reapproval.
   const observed=Date.parse(custodian.payload?.deviceObservedAt);
   if(custodian.kind!==POSTNATIVE_REFRESH_CUSTODIAN||
      custodian.sender!=='cst-dev-independent-source-verifier'||
      custodian.event_id!=='b00106-postnative-custodian-refreshed-once:'+B006_RECLAIM_BRIDGE||
      owner.kind!==POSTNATIVE_REFRESH_OWNER||owner.sender!=='OWNER'||
      owner.event_id!=='b00106-postnative-owner-reapproved-once:'+B006_RECLAIM_BRIDGE||
      custodian.payload?.previousCustodianReceiptId!==priorCustodian.id||
      custodian.payload?.previousOwnerReceiptId!==priorOwner.id||
      custodian.payload?.thirdClaimReceiptId!==es[7].id||
      custodian.payload?.thirdFenceSha256!==sha(es[7].event_id.slice(8))||
      custodian.payload?.nativeRunId!==POSTNATIVE_RUN||
      custodian.payload?.evidenceSha256!==priorCustodian.payload?.evidenceSha256||
      Object.entries(POSTNATIVE_IMMUTABLE).some(([k,v])=>custodian.payload?.[k]!==v)||
      !Number.isFinite(observed)||
      !Number.isFinite(receiptTime)||
      receiptTime<Date.parse(priorOwner.received_at)||
      observed>receiptTime+5000||receiptTime-observed>120000||
      owner.payload?.previousOwnerReceiptId!==priorOwner.id||
      owner.payload?.thirdClaimReceiptId!==es[7].id||
      owner.payload?.custodianReceiptId!==custodian.id||
      owner.payload?.evidenceSha256!==custodian.payload.evidenceSha256||
      ownerTime<receiptTime||ownerTime-receiptTime>300000||
      claim.payload?.protectedReadbackSha256!==POSTNATIVE_IMMUTABLE.protectedReadbackSha256)
     deny('RENEWED_TWO_PARTY_RECEIPTS_CHANGED');
 }
 if(claim.kind!=='JOB_CLAIMED'||claim.sender!=='gpt02-dev'||
    claim.event_id!=='claimed:'+j.lease_token||
    claim.payload?.b006PostNativeBlockedRecovery!==true||
    claim.payload?.thirdClaimReceiptId!==es[7].id||
    claim.payload?.custodianReceiptId!==custodian.id||
    claim.payload?.ownerReceiptId!==owner.id||
    claim.payload?.originalNativeRunId!==POSTNATIVE_RUN||
    claim.payload?.evidenceSha256!==custodian.payload?.evidenceSha256||
    !Number.isFinite(fourthClaimTime)||
    !Number.isFinite(receiptTime)||!Number.isFinite(ownerTime)||
    ownerTime<receiptTime||fourthClaimTime<ownerTime||
    fourthClaimTime-receiptTime>300000||
    fourthClaimTime-ownerTime>300000||
    ![es[7].id,priorCustodian.id,priorOwner.id,custodian.id,owner.id,claim.id].every(uuid))
    deny('FOURTH_CLAIM_LINEAGE_CHANGED');
 const observedAt=(await client.query('SELECT clock_timestamp() AS observed_at')).rows?.[0]?.observed_at;
 const ts=iso(observedAt),lease=iso(j.lease_until);
 if(Date.parse(ts)>now+5000||now-Date.parse(ts)>30000)
   deny('DB_CLOCK_OUT_OF_RANGE');
 // Contains the fourth claim token embedded in claimEventId; INTERNAL ONLY.
 const facts=Object.freeze({
  kind:'B00106_POSTNATIVE_INDEPENDENT_DB_READBACK',
  bridgeId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE,
  batchId:B006_RECLAIM_BATCH,jobKey:'B001-06',status:'RUNNING',
  owner:'gpt02-dev',source:'OPENCLAW',
  leaseFenceSha256:sha(j.lease_token),leaseUntil:lease,
  claimEventId:claim.event_id,claimReceiptId:claim.id,
  thirdClaimReceiptId:es[7].id,custodianReceiptId:custodian.id,
  ownerReceiptId:owner.id,historicalEventCount:es.length,
  priorNativeRunId:POSTNATIVE_RUN,callbackRecorded:false,
  resultRecorded:false,ackRecorded:false,observedAt:ts
 });
 return facts;
}
