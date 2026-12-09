// CST-DEV B001-06: source-only bridge from the existing dedicated read-only
// RLS reader to the new purpose-scoped V2 action issue ledger and Owner email OTP.
// No route, DB credentials, public API, signer, claim, worker, result or ACK.
// The caller MUST use an independently authenticated requireAuth + Google getUser
// identity and two EXCLUSIVE direct-TLS connections with distinct DB principals.
import {requireB00106DedicatedReaderPrincipal}
 from './b00106-postnative-reader-principal.mjs';
import {inspectB00106V2SignedCustodianForOwnerOtp}
 from './b00106-postnative-v2-signed-consent.mjs';
import {inspectB00106V2RecordedCustodianForOwnerOtp}
 from './b00106-v2-recorded-custodian-otp-window.mjs';
import {issueB00106V2OwnerCommandOtp,B00106_V2_OWNER_OTP_ACTION}
 from './b00106-v2-owner-command-otp.mjs';
import {reserveB00106V2ActionIssueOnce}
 from './b00106-v2-action-ledger-port.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK}
 from './b00106-noeffect-reclaim.mjs';

const deny=code=>{throw Error('B00106_V2_OTP_SOURCE_BRIDGE_'+code)};
const iso=value=>{
 const d=new Date(value);
 if(!Number.isFinite(d.getTime()))deny('INVALID_DATABASE_TIME');
 return d.toISOString();
};
const failIfBad=(result,count,code)=>{
 if(result?.rowCount!==count||result.rows?.length!==count)deny(code);
};
const allowedRuntime=()=>{
 const dev=process.env.NODE_ENV==='development'&&
   process.env.APP_ENV==='development';
 const test=process.env.NODE_TEST_CONTEXT==='child-v8'&&
   process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
 return dev||test;
};
/**
 * A 13th custodian event is required before issuing an Owner OTP.
 * No Owner identity is authenticated by this source helper: its caller
 * must authenticate an app session AND the live Google provider identity.
 * This source stays unmounted until that route is independently reviewed.
 *
 * The read-only transaction ends BEFORE reserving the OTP issue via the
 * separate issuer connection, which itself uses atomic INSERT+COMMIT.
 * The signed, short-lived custodian event is checked again before issue.
 * Neither an OTP ticket nor an issuer INSERT authorizes signing event14.
 */
export async function issueB00106V2OwnerOtpFromDedicatedReaders({
 readerClient,issuerClient,user,sessionToken,secretBase64url,deliverOtp,
 env=process.env,nowMs,trustRoot,trustOwnerUid,recordedV2Otp=false
}={}){
 if(!allowedRuntime())deny('DEV_ONLY');
 // This opt-in source path is still inaccessible to active DEV runtimes.
 if(recordedV2Otp&&!(process.env.NODE_TEST_CONTEXT==='child-v8'&&
    process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development'))
  deny('RECORDED_V2_RUNTIME_BINDING_NOT_REVIEWED');
 if(!readerClient||typeof readerClient.query!=='function'||
    !issuerClient||typeof issuerClient.query!=='function'||
    readerClient===issuerClient)deny('SEPARATE_DIRECT_DB_CLIENTS_REQUIRED');
 if(typeof deliverOtp!=='function')deny('EXISTING_EMAIL_PORT_REQUIRED');
 let snapshot,open=false;
 try {
   await readerClient.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   open=true;
   const isolation=await readerClient.query('SHOW transaction_isolation');
   failIfBad(isolation,1,'REPEATABLE_READ_REQUIRED');
   if(isolation.rows[0].transaction_isolation!=='repeatable read')
     deny('REPEATABLE_READ_REQUIRED');
   const readonly=await readerClient.query('SHOW transaction_read_only');
   failIfBad(readonly,1,'READ_ONLY_REQUIRED');
   if(readonly.rows[0].transaction_read_only!=='on')deny('READ_ONLY_REQUIRED');
   await requireB00106DedicatedReaderPrincipal(readerClient);
   const job=await readerClient.query(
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
   failIfBad(job,1,'EXACT_JOB_REQUIRED');
   if(job.rows[0].id!==B006_RECLAIM_BRIDGE||
      job.rows[0].expected_callback_id!==B006_RECLAIM_CALLBACK)
     deny('EXACT_JOB_REQUIRED');
   const events=await readerClient.query(
    'SELECT id::text,event_id,kind,sender,payload,received_at '+
    'FROM ai_task_bridge.job_events WHERE job_id=$1::uuid '+
    'ORDER BY received_at,id LIMIT 14',[B006_RECLAIM_BRIDGE]);
   failIfBad(events,13,'EXACT_SIGNED_THIRTEENTH_EVENT_REQUIRED');
   const clock=await readerClient.query('SELECT clock_timestamp() AS observed_at');
   failIfBad(clock,1,'DATABASE_CLOCK_REQUIRED');
   const dbNow=Date.parse(iso(clock.rows[0].observed_at));
   const row={...job.rows[0],lease_until:iso(job.rows[0].lease_until)};
   const normalized=events.rows.map(e=>({...e,received_at:iso(e.received_at)}));
   const trust={row,events:normalized,
     ...(trustRoot===undefined?{}:{trustRoot}),
     ...(trustOwnerUid===undefined?{}:{trustOwnerUid})};
   const checked=recordedV2Otp?
    inspectB00106V2RecordedCustodianForOwnerOtp({
     ...trust,dbObservedAt:iso(clock.rows[0].observed_at)}):
    inspectB00106V2SignedCustodianForOwnerOtp({...trust,now:dbNow});
   if(checked.signedCustodianSourceVerified!==true||
      checked.grantsClaim!==false||checked.grantsAck!==false)
     deny('INDEPENDENT_CUSTODIAN_PRECHECK_REQUIRED');
   snapshot={row,events:normalized,dbObservedAt:iso(clock.rows[0].observed_at)};
   await readerClient.query('COMMIT');open=false;
 }catch(error){
   if(open)await readerClient.query('ROLLBACK').catch(()=>undefined);
   if(String(error?.message??'').startsWith('B00106_'))throw error;
   deny('READ_ONLY_PRECHECK_UNAVAILABLE');
 }
 // The only allowed side effect of this helper is a bounded OTP email,
 // AFTER the separate issuer's durable unique INSERT commits successfully.
 const result=await issueB00106V2OwnerCommandOtp({
   user,sessionToken,row:snapshot.row,events:snapshot.events,
   secretBase64url,deliverOtp,env,nowMs,trustRoot,trustOwnerUid,
   ...(recordedV2Otp?{
    recordedV2Ticket:true,
    recordedReceiptDbObservedAt:snapshot.dbObservedAt}:{}),
   // PR #414: all V2 issuance uses purpose-scoped action ledger, never old OTP table.
   reserveIssuePermit:record=>reserveB00106V2ActionIssueOnce({
     client:issuerClient,
     record:recordedV2Otp?record:{
       jobId:record.jobId,action:B00106_V2_OWNER_OTP_ACTION,
       custodianReceiptSha256:record.custodianReceiptSha256,
       ownerSessionSha256:record.ownerSessionSha256,
       ticketSha256:record.ticketIdSha256,
       issueNonceSha256:record.nonceSha256,
       issuedAt:record.issuedAt,expiresAt:record.expiresAt
     }
   })
 });
 if(result?.ownerApprovalRecorded!==false||result?.grantsClaim!==false||
    result?.grantsAck!==false)deny('UNEXPECTED_AUTHORIZATION');
 return result;
}
