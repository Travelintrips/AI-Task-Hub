// CST-DEV B001-06: source-only read-only v2 Owner+custodian preflight.
// Caller supplies an exclusive direct TLS PostgreSQL client, not an existing
// transaction. This helper opens its own REPEATABLE READ READ ONLY snapshot.
// The app-session user must come from existing requireAuth middleware.
// No endpoint or writer is provided.
// SQL proves the connection role properties but not a live Owner/Google identity.
import {requireB00106DedicatedReaderPrincipal} from './b00106-postnative-reader-principal.mjs';
import {inspectB00106V2OwnerSignedPreflight}
 from './b00106-postnative-v2-owner-session.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK}
 from './b00106-noeffect-reclaim.mjs';

const deny=x=>{throw Error('B00106_V2_OWNER_DB_READER_'+x)};
const iso=x=>{
 const d=new Date(x);if(!Number.isFinite(d.getTime()))
  deny('INVALID_DATABASE_TIMESTAMP');
 return d.toISOString();
};

/**
 * A single MVCC snapshot is required. Read committed would allow job/events
 * to change between reads; retrying or creating a lease is never permitted.
 * The function opens its own dedicated read-only transaction and closes it
 * before returning. Caller must not share/reuse that connection concurrently.
 * It never exports lease tokens, event rows, IDs or signatures to the caller.
 */
export async function readB00106V2OwnerSignedSnapshot({
 client,user,env=process.env,trustRoot,trustOwnerUid
}={}){
 if(!client||typeof client.query!=='function')deny('CLIENT_REQUIRED');
 let began=false;
 try{
 await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 began=true;
 const isolation=await client.query('SHOW transaction_isolation');
 if(isolation?.rows?.length!==1||
    isolation.rows[0].transaction_isolation!=='repeatable read')
  deny('REPEATABLE_READ_SNAPSHOT_REQUIRED');
 const mode=await client.query('SHOW transaction_read_only');
 if(mode?.rows?.length!==1||
    mode.rows[0].transaction_read_only!=='on')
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
  deny('EXACT_SCOPED_JOB_REQUIRED');
 const events=await client.query(
  'SELECT id::text,event_id,kind,sender,payload,received_at '+
  'FROM ai_task_bridge.job_events WHERE job_id=$1::uuid '+
  'ORDER BY received_at,id LIMIT 15',
  [B006_RECLAIM_BRIDGE]);
 if(events?.rowCount!==14||events.rows?.length!==14)
  deny('EXACT_NEW_TWO_PARTY_HISTORY_REQUIRED');
 const nowResult=await client.query('SELECT clock_timestamp() AS observed_at');
 if(nowResult?.rows?.length!==1)
  deny('DATABASE_CLOCK_REQUIRED');
 const now=Date.parse(iso(nowResult.rows[0].observed_at));
 const row={...job.rows[0],lease_until:iso(job.rows[0].lease_until)};
 const recorded=events.rows.map(e=>({...e,received_at:iso(e.received_at)}));
 const proof=inspectB00106V2OwnerSignedPreflight({
  row,events:recorded,now,user,env,
  ...(trustRoot===undefined?{}:{trustRoot}),
  ...(trustOwnerUid===undefined?{}:{trustOwnerUid})
 });
 if(proof.kind!=='B00106_V2_COMBINED_OWNER_SOURCE_PRECHECK'||
    proof.signedTwoPartySourceVerified!==true||
    proof.ownerJwtClaimFieldsMatched!==true||
    proof.ownerSessionAuthenticated!==false||
    proof.grantsClaim!==false||proof.grantLease!==false)
  deny('SIGNED_OWNER_PRECHECK_INVALID');
 const result=Object.freeze({
  kind:'B00106_V2_READ_ONLY_SIGNED_OWNER_DB_PRECHECK',
  eventCount:14,scopedDatabaseRoleChecked:true,readOnly:true,
  repeatableReadSnapshot:true,
  signedOwnerSourceChecked:true,
  ownerJwtClaimFieldsMatched:true,
  ownerJwtSignatureVerifiedByThisModule:false,
  ownerSessionAuthenticated:false,
  liveOwnerIdentityRechecked:false,
  independentDbAuthenticated:false,
  producerCasAuthenticated:false,
  grantsClaim:false,grantLease:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_V2_OWNER_AUTH_AND_PRODUCER_CAS_NOT_BOUND'
 });
 await client.query('COMMIT');
 return result;
 }catch(error){
  if(began)await client.query('ROLLBACK').catch(()=>undefined);
  throw error;
 }
}
