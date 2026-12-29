// B001-06 distinct successor: real registry SQL candidate, intentionally unmounted.
// No live producer, trusted consent reader, old-worker exclusion publisher or
// execution authorization is provided here. Do NOT use historical recovery OTP.
// The only transaction executor in this file is limited to disposable Node tests.
import {B006_BATCH,B006_JOB,canonicalJson,evidenceHash,scopeFor} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT,B006_RECLAIM_CALLBACK} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE,POSTNATIVE_IMMUTABLE} from './b00106-postnative-recovery.mjs';
import {B00106_PREDECESSOR_BRIDGE as PREDECESSOR,B00106_PREDECESSOR_SQL,
 inspectB00106SuccessorPredecessor} from './b00106-successor-predecessor.mjs';
import {requireSuccessorObserverScope} from './b00106-successor-observer-scope.mjs';
import {requireParentDatabaseFence} from './b00106-parent-database-fence.mjs';
import {REPLACEMENT_ACTION,REPLACEMENT_ID,REPLACEMENT_ARCHIVED_ID,REPLACEMENT_KEY,REPLACEMENT_EVENT_ID,replacementIdentity} from './b00106-replacement-generation.mjs';
import {requireSuccessorRuntimeWriter} from './b00106-successor-db-client.mjs';
export const SUCCESSOR_ACTION='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4';
export const SUCCESSOR_KEY='b00106-successor:'+PARENT;
export const SUCCESSOR_EVENT_ID='b00106-successor-reserved:'+PARENT;
export const SUCCESSOR_EVENT_KIND='B00106_SUCCESSOR_RESERVED';
const PRODUCER='cst-dev-successor-producer';
const DB='b00106_successor_registry_qa';
const deny=x=>{throw Error('B00106_SUCCESSOR_RESERVATION_'+x)};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const commit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===[...keys].sort().join('|');
const clock=v=>{if(typeof v!=='string'&&!(v instanceof Date))deny('CLOCK');const n=new Date(v).getTime();if(!Number.isFinite(n))deny('CLOCK');return n};
const iso=v=>new Date(clock(v)).toISOString();
const equal=(a,b)=>canonicalJson(a)===canonicalJson(b);

export function successorIdentity(child){
 if(!uuid(child)||[PARENT,PREDECESSOR,B006_BATCH,REPLACEMENT_ID].includes(child))deny('DISTINCT_IDENTITY_REQUIRED');
 // Logical parent stays in its original batch; operation and callback are
 // NEW. This does not re-link the parent batch row or admit a new worker.
 return Object.freeze({...scopeFor(child),parentBridgeId:PARENT,
  predecessorBridgeId:PREDECESSOR,idempotencyKey:SUCCESSOR_KEY,
  externalId:SUCCESSOR_KEY+':'+child,reservationEventId:SUCCESSOR_EVENT_ID});
}
const manifestFields=['successorId','candidateSha','reviewEvidenceSha256','parentRowSha256',
 'historySha256','oldFenceSha256','predecessorAcceptanceSha256','exclusionSha256','action'];
const fields=[...manifestFields,'consentSha256','issueNonceSha256','issuedAt','confirmedAt','expiresAt'];
// Proposed reuse of the existing ledger snapshot_sha256 for the NEW action:
// this digest binds the distinct successor and reviewed exclusion before OTP
// issue. The old recovery checkpoint digest is not equivalent authorization.
export function successorAuthorizationManifest(input){
 if(!exact(input,manifestFields)||input.action!==SUCCESSOR_ACTION||!commit(input.candidateSha)||
  manifestFields.filter(k=>k.endsWith('Sha256')).some(k=>!sha(input[k])))deny('MANIFEST_BINDINGS_REQUIRED');
 const id=successorIdentity(input.successorId);
 const manifest=Object.freeze({kind:'B00106_SUCCESSOR_AUTHORIZATION_MANIFEST',version:1,
  ...id,...input,frozenSourceCommit:POSTNATIVE_SOURCE,originalNativeRunId:POSTNATIVE_RUN,
  protectedReadbackSha256:POSTNATIVE_IMMUTABLE.protectedReadbackSha256});
 return Object.freeze({manifest,manifestSha256:evidenceHash(manifest),grantsExecution:false});}
export function inspectSuccessorReservationIntent(input,observedAt){
 if(!exact(input,fields)||input.action!==SUCCESSOR_ACTION||!commit(input.candidateSha)||
  fields.filter(k=>k.endsWith('Sha256')).some(k=>!sha(input[k])))deny('EXACT_NEW_CONSENT_BINDINGS_REQUIRED');
 const id=successorIdentity(input.successorId),now=clock(observedAt),
  issued=clock(input.issuedAt),confirmed=clock(input.confirmedAt),expires=clock(input.expiresAt);
 if(expires<=issued||expires-issued>300000||confirmed<issued||confirmed>=expires||
  confirmed>now)deny('FRESH_CONSENT_REQUIRED');
 // V4 only: a code must be confirmed within its original five-minute
 // lifetime. Once correct consent is durably committed, it authorizes one
 // BLOCKED reservation for this unchanged reviewed manifest. The OTP
 // expiry is not an execution deadline. Never use V1/V2/V3 for this path.
 const bindings={...input,issuedAt:iso(input.issuedAt),confirmedAt:iso(input.confirmedAt),expiresAt:iso(input.expiresAt)};
 const authorization=successorAuthorizationManifest(Object.fromEntries(manifestFields.map(k=>[k,input[k]])));
 const payload=Object.freeze({kind:SUCCESSOR_EVENT_KIND,version:1,scope:'CST-DEV-B00106-SUCCESSOR',
  ...id,...bindings,authorizationManifestSha256:authorization.manifestSha256,
  frozenSourceCommit:POSTNATIVE_SOURCE,originalNativeRunId:POSTNATIVE_RUN,
  protectedReadbackSha256:POSTNATIVE_IMMUTABLE.protectedReadbackSha256,
  grantsClaim:false,grantsExecution:false,grantsAck:false});
 return Object.freeze({identity:id,payload,reservationSha256:evidenceHash(payload),
  sourceOnly:true,authorityAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
// Lock BOTH batch link and original bridge. Read the parent digest in a
// SECOND statement after the lock is acquired (READ COMMITTED).
export const SUCCESSOR_PARENT_LOCK_SQL=`
SELECT b.id::text AS id FROM public.autonomous_batch_jobs j
JOIN public.autonomous_batches a ON a.id=j.batch_id
JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key=$2 AND b.id=$3::uuid
FOR UPDATE OF j,b`;
export const SUCCESSOR_PARENT_FACTS_SQL=`
SELECT jsonb_build_object(
 'id',b.id,'batchStatus',j.status,'bridgeStatus',b.status,'source',b.source,
 'externalId',b.external_id,'owner',b.owner,'expectedCallbackId',j.bridge_callback_id,
 'hasCallback',b.callback_id IS NOT NULL OR b.callback_received_at IS NOT NULL,
 'hasResult',b.result_verified_at IS NOT NULL OR b.result_summary IS NOT NULL,
 'leaseExpired',coalesce(b.lease_until<clock_timestamp(),false),
 'oldFenceSha256',encode(sha256(convert_to(b.lease_token::text,'UTF8')),'hex'),
 'parentRowSha256',encode(sha256(convert_to(to_jsonb(b)::text,'UTF8')),'hex'),
 'historySha256',(SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e)
   ORDER BY e.received_at,e.id),'[]'::jsonb)::text,'UTF8')),'hex')
   FROM ai_task_bridge.job_events e WHERE e.job_id=b.id),
 'eventCount',(SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=b.id),
 'claimCount',(SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=b.id AND kind='JOB_CLAIMED'),
 'terminalCount',(SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=b.id
   AND kind IN ('WORKER_FAILED','RESULT_RECORDED','CALLBACK_ACK')),
 'activeSessions',(SELECT count(*) FROM ai_task_bridge.sessions WHERE job_id=b.id
   AND last_seen_at>clock_timestamp()-interval '5 minutes'),
 'outboxStatus',(SELECT status FROM public.autonomous_batch_dispatch_outbox o
   WHERE o.batch_id=j.batch_id AND o.job_key=j.job_key),
 'dbObservedAt',clock_timestamp()
) AS facts
FROM public.autonomous_batch_jobs j JOIN public.autonomous_batches a ON a.id=j.batch_id
JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key=$2 AND b.id=$3::uuid`;
const parentArgs=[B006_BATCH,B006_JOB,PARENT];
const predecessorArgs=[B006_BATCH,'B001-05',PREDECESSOR];
const predecessorLockSql=`SELECT b.id::text AS id FROM public.autonomous_batch_jobs j
JOIN public.autonomous_batches a ON a.id=j.batch_id JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key=$2 AND b.id=$3::uuid FOR SHARE OF j,b`;
async function verifyPredecessor(c,plan){
 const proof=inspectB00106SuccessorPredecessor(row(await c.query(B00106_PREDECESSOR_SQL,predecessorArgs),'snapshot'));
 if(proof.acceptanceSha256!==plan.payload.predecessorAcceptanceSha256)deny('PREDECESSOR_BINDING_CHANGED');
 return proof;
}
export function inspectSuccessorParentFacts(f,plan){
 const p=plan?.payload;
 if(!f||!p||f.id!==PARENT||f.batchStatus!=='PENDING'||f.bridgeStatus!=='BLOCKED'||
 f.source!=='OPENCLAW'||f.externalId!=='batch:'+B006_BATCH+':job:'+B006_JOB||
 f.owner!=='gpt02-dev'||f.expectedCallbackId!==B006_RECLAIM_CALLBACK||
 f.hasCallback!==false||f.hasResult!==false||f.leaseExpired!==true||f.eventCount!==13||
 f.claimCount!==3||f.terminalCount!==0||f.activeSessions!==0||f.outboxStatus!=='DELIVERED'||
 ['parentRowSha256','historySha256','oldFenceSha256'].some(k=>!sha(f[k])||f[k]!==p[k]))deny('PARENT_NOT_EXCLUDED_OR_CHANGED');
 return true;
}
// Candidate statement uses the REAL registry tables, no new schema, new
// role, SECURITY DEFINER function or replacement of the historical link.
// Parent-lock + fresh digest validation is mandatory before this statement.
// Unique(source,idempotency_key) ensures a single child; event insertion
// failure rolls the whole statement/transaction back.
export const SUCCESSOR_INSERT_SQL=`
WITH reserved AS (
 INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status)
 VALUES($1::uuid,'OPENCLAW',$2,$3,'B001-06 distinct successor (reserved)','BLOCKED')
 ON CONFLICT(source,idempotency_key) DO NOTHING RETURNING id
), receipt AS (
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
 SELECT id,$4,'B00106_SUCCESSOR_RESERVED','cst-dev-successor-producer',$5::jsonb FROM reserved
 RETURNING id,job_id,received_at
)
SELECT id::text AS "receiptId",job_id::text AS "successorId",received_at AS "receivedAt" FROM receipt`;
export const SUCCESSOR_READBACK_SQL=`
SELECT jsonb_build_object(
 'id',b.id,'source',b.source,'externalId',b.external_id,'idempotencyKey',b.idempotency_key,
 'status',b.status,'hasOwner',b.owner IS NOT NULL,
 'hasLease',b.lease_token IS NOT NULL OR b.lease_until IS NOT NULL,
 'hasCallback',b.callback_id IS NOT NULL OR b.callback_received_at IS NOT NULL,
 'hasResult',b.result_summary IS NOT NULL OR b.result_verified_at IS NOT NULL,
 'events',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'eventId',e.event_id,
  'kind',e.kind,'sender',e.sender,'payload',e.payload,'receivedAt',e.received_at)
  ORDER BY e.received_at,e.id),'[]'::jsonb)
  FROM (SELECT * FROM ai_task_bridge.job_events WHERE job_id=b.id
    ORDER BY received_at,id LIMIT 2) e),
 'dbObservedAt',clock_timestamp()) AS snapshot
FROM ai_task_bridge.jobs b WHERE b.source='OPENCLAW' AND b.idempotency_key=$1`;
export function inspectSuccessorReservationReadback({snapshot:s,parentFacts,plan,receiptId}={}){
 if(!plan||!uuid(receiptId)||!s||s.id!==plan.identity.bridgeJobId||
 s.source!=='OPENCLAW'||s.externalId!==plan.identity.externalId||
 s.idempotencyKey!==SUCCESSOR_KEY||s.status!=='BLOCKED'||s.hasOwner!==false||
 s.hasLease!==false||s.hasCallback!==false||s.hasResult!==false||
 !Array.isArray(s.events)||s.events.length!==1)deny('READBACK_ROW_CHANGED');
 inspectSuccessorParentFacts(parentFacts,plan);
 const e=s.events[0],seen=clock(s.dbObservedAt),recorded=clock(e.receivedAt);
 const rebuilt=inspectSuccessorReservationIntent(Object.fromEntries(fields.map(k=>[k,plan.payload[k]])),e.receivedAt);
 if(!equal(rebuilt.identity,plan.identity)||!equal(rebuilt.payload,plan.payload)||rebuilt.reservationSha256!==plan.reservationSha256)deny('READBACK_INTENT_CHANGED');
 if(e.id!==receiptId||e.eventId!==SUCCESSOR_EVENT_ID||e.kind!==SUCCESSOR_EVENT_KIND||
 e.sender!==PRODUCER||!equal(e.payload,plan.payload)||
 recorded<clock(plan.payload.confirmedAt)||recorded>seen)deny('READBACK_RECEIPT_CHANGED');
 return Object.freeze({kind:'B00106_SUCCESSOR_RESERVATION_READBACK',parentBridgeId:PARENT,
  successorId:s.id,receiptId,reservationSha256:plan.reservationSha256,
  recordedAt:iso(e.receivedAt),dbObservedAt:iso(s.dbObservedAt),parentUnchanged:true,
  independentDbAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_RUNTIME_AUTHORITY_AND_INDEPENDENT_READER_REQUIRED'});
}
function row(q,key){if(q?.rowCount!==1||q.rows?.length!==1)deny('EXACT_ROW_REQUIRED');return q.rows[0][key]}
function fixtureContext(){
 if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||
 process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true')deny('UNMOUNTED_TEST_ONLY');
}
// Intentionally no live entrypoint. Future runtime must use a reviewed
// independent authorization port, not accept this test input from HTTP.
// Recheck the durable, exact-action consent ledger inside the same locked
// registry transaction, not just a hash received from a caller. The
// independent consent reader supplies the confirmation-record digest.
async function verifyConfirmedLedger(c,plan,expected,replacement=false){
 const p=plan.payload;
 if(!expected||expected.kind!==(replacement?'B00106_REPLACEMENT_CONSENT_READBACK_SOURCE_ONLY':'B00106_SUCCESSOR_CONSENT_READBACK_SOURCE_ONLY')||
  expected.manifestSha256!==p.authorizationManifestSha256||
  (replacement?expected.operationId:expected.successorId)!==plan.identity.bridgeJobId||expected.exactLedgerBinding!==true||
  !sha(expected.confirmationRecordSha256))deny('EXACT_LEDGER_READBACK_REQUIRED');
 const q=await c.query(`SELECT to_jsonb(k) AS confirmation,i.issued_at,i.expires_at
  FROM ai_task_bridge.b00106_recovery_otp_issues i
  JOIN ai_task_bridge.b00106_recovery_otp_attempts a USING(job_id,action,issue_nonce_sha256)
  JOIN ai_task_bridge.b00106_recovery_otp_confirmations k USING(job_id,action,issue_nonce_sha256)
  WHERE i.job_id=$1::uuid AND i.action=$2 AND i.snapshot_sha256=$3 AND i.candidate_sha=$4
   AND i.review_evidence_sha256=$5 AND i.issue_nonce_sha256=$6
   AND k.consent_sha256=$7 AND k.issue_nonce_sha256=i.issue_nonce_sha256
   AND k.snapshot_sha256=i.snapshot_sha256 AND k.candidate_sha=i.candidate_sha
   AND k.review_evidence_sha256=i.review_evidence_sha256 AND k.ticket_sha256=i.ticket_sha256
   AND k.historical_receipt_sha256=i.historical_receipt_sha256
   AND a.consent_sha256=k.consent_sha256 AND a.otp_attempt_sha256=k.otp_attempt_sha256
   AND i.expires_at>i.issued_at AND i.expires_at<=i.issued_at+interval '300 seconds'
   AND i.created_at>=i.issued_at AND i.created_at<i.expires_at
   AND a.attempted_at>=i.created_at AND a.attempted_at<=k.confirmed_at
   AND k.confirmed_at<i.expires_at AND k.confirmed_at<=clock_timestamp()`,
  [PARENT,replacement?REPLACEMENT_ACTION:SUCCESSOR_ACTION,p.authorizationManifestSha256,p.candidateSha,p.reviewEvidenceSha256,p.issueNonceSha256,p.consentSha256]);
 const result=row(q,'confirmation'),record={...result,confirmed_at:iso(result.confirmed_at)};
 if(evidenceHash(record)!==expected.confirmationRecordSha256||
  record.confirmed_at!==p.confirmedAt||iso(q.rows[0].issued_at)!==p.issuedAt||
  iso(q.rows[0].expires_at)!==p.expiresAt)deny('LEDGER_CONFIRMATION_CHANGED');
}
export async function requireConfirmedSuccessorLedgerFixture(client,plan,readback){
 fixtureContext();
 await verifyConfirmedLedger(client,plan,readback);
}
export async function requireConfirmedReplacementLedgerFixture(client,plan,readback){
 fixtureContext();
 if(process.env.B00106_REPLACEMENT_E2E_FIXTURE!=='true'||plan?.identity?.bridgeJobId!==REPLACEMENT_ID||
  plan?.payload?.action!==REPLACEMENT_ACTION||plan.payload.confirmationRecordSha256!==readback?.confirmationRecordSha256)
  deny('REPLACEMENT_FIXTURE_ONLY');
 const admitted=row(await client.query("SELECT current_database()='b00106_successor_registry_qa' AND current_user='postgres' AND session_user='postgres' AND current_setting('cst.b00106_successor_fixture',true)='DISPOSABLE_REGISTRY_ONLY' AS admitted"),'admitted');
 if(admitted!==true)deny('REPLACEMENT_FIXTURE_ONLY');
 await verifyConfirmedLedger(client,plan,readback,true);
}
async function reserveWithAdmission({client,intent}={},confirmedLedger=null,live=false){
 if(live){requireSuccessorRuntimeWriter(client);(await import('./b00106-recovery-consent-readback.mjs')).requireAuthenticatedSuccessorConsent(confirmedLedger)}
 else fixtureContext();
 if(!client||typeof client.query!=='function')deny('CLIENT_REQUIRED');
 if(!live){
  const pre=await client.query("SELECT current_database() AS name,current_setting('cst.b00106_successor_fixture',true) AS fixture,(inet_server_addr() IS NULL OR inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet) OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS local_socket,current_user='postgres' AND session_user='postgres' AS fixture_admin");
  if(row(pre,'name')!==DB||pre.rows[0].fixture!=='DISPOSABLE_REGISTRY_ONLY'||pre.rows[0].local_socket!==true||pre.rows[0].fixture_admin!==true)deny('DISPOSABLE_LOCAL_DATABASE_REQUIRED');
 }
 let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');begun=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  // Lock predecessor before parent, in canonical batch order.
  if(row(await client.query(predecessorLockSql,predecessorArgs),'id')!==PREDECESSOR)deny('PREDECESSOR_LOCK_REQUIRED');
  const locked=await client.query(SUCCESSOR_PARENT_LOCK_SQL,parentArgs);
  if(row(locked,'id')!==PARENT)deny('PARENT_LOCK_REQUIRED');
  const facts=row(await client.query(SUCCESSOR_PARENT_FACTS_SQL,parentArgs),'facts');
  const plan=inspectSuccessorReservationIntent(intent,facts.dbObservedAt);
  inspectSuccessorParentFacts(facts,plan);
  await requireParentDatabaseFence(client);
  await verifyPredecessor(client,plan);
  if(confirmedLedger!==null)await verifyConfirmedLedger(client,plan,confirmedLedger);
  // Future runtime still requires an authenticated exclusion and generation-
  // specific Owner ledger. Test context provides synthetic consent only.
  const inserted=await client.query(SUCCESSOR_INSERT_SQL,[plan.identity.bridgeJobId,
   plan.identity.externalId,SUCCESSOR_KEY,SUCCESSOR_EVENT_ID,JSON.stringify(plan.payload)]);
  const receipt=row(inserted,'receiptId');
  if(!uuid(receipt)||inserted.rows[0].successorId!==plan.identity.bridgeJobId||
   clock(inserted.rows[0].receivedAt)<clock(plan.payload.confirmedAt))deny('INSERT_RECEIPT_INVALID');
  await client.query('COMMIT');begun=false;
  return Object.freeze({kind:live?'B00106_SUCCESSOR_RESERVED':'B00106_SUCCESSOR_DISPOSABLE_RESERVATION',receiptId:receipt,
   successorId:plan.identity.bridgeJobId,reservationSha256:plan.reservationSha256,
   grantsClaim:false,grantsExecution:false,grantsAck:false,fixtureOnly:!live});
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}
// Old source-only negative tests retain the synthetic intent port. The
// combined local lifecycle uses ONLY the exact committed consent path.
export const reserveSuccessorDisposableRegistry=input=>reserveWithAdmission(input,null,false);
export const reserveSuccessorFromConfirmedConsentFixture=({client,readback}={})=>{
 if(!readback||typeof readback!=='object')deny('EXACT_LEDGER_READBACK_REQUIRED');
 return reserveWithAdmission({client,intent:readback.intent},readback,false);
};
export const reserveSuccessorFromAuthenticatedConsent=({client,readback}={})=>reserveWithAdmission({client,intent:readback?.intent},readback,true);
export async function requireConfirmedSuccessorLedgerLive(client,plan,readback){
 requireSuccessorRuntimeWriter(client);
 (await import('./b00106-recovery-consent-readback.mjs')).requireAuthenticatedSuccessorConsent(readback);
 await verifyConfirmedLedger(client,plan,readback);
}
// The initial claim is a separate, explicitly enabled action after the exact
// reservation. Bind it to the actual persisted reservation event, not an
// expiring code. V1/V2/V3 actions never enter the V4 parser.
export function inspectSuccessorInitialClaimBinding(plan,reservation,initialClaim){
 return inspectInitialClaimBinding(plan,reservation,initialClaim,false);
}
// Pure binding only; actual read and write adapters authenticate their own provenance.
export function inspectReplacementInitialClaimBinding(plan,reservation,initialClaim){
 if(!equal(plan?.identity,replacementIdentity())||plan?.payload?.action!==REPLACEMENT_ACTION||
  plan.reservationSha256!==evidenceHash(plan.payload))deny('REPLACEMENT_EXACT_PLAN_REQUIRED');
 return inspectInitialClaimBinding(plan,reservation,initialClaim,true);
}
export function inspectReplacementInitialClaimBindingFixture(plan,reservation,initialClaim){
 fixtureContext();
 if(process.env.B00106_REPLACEMENT_E2E_FIXTURE!=='true'||plan?.identity?.bridgeJobId!==REPLACEMENT_ID)
  deny('REPLACEMENT_FIXTURE_ONLY');
 return inspectInitialClaimBinding(plan,reservation,initialClaim,true);
}
function inspectInitialClaimBinding(plan,reservation,initialClaim,replacement){
 const p=plan.payload,at=clock(initialClaim?.received_at),reservedAt=clock(reservation?.received_at);
 const authorizedAt=replacement&&p.version===2?clock(p.refreshReviewedAt):clock(p.confirmedAt);
 const confirmationSha=replacement&&p.version===2?p.priorConfirmationRecordSha256:p.confirmationRecordSha256;
 if(p.action!==(replacement?REPLACEMENT_ACTION:SUCCESSOR_ACTION)||reservation?.kind!==SUCCESSOR_EVENT_KIND||
 reservation.event_id!==(replacement?REPLACEMENT_EVENT_ID:SUCCESSOR_EVENT_ID)||reservation.sender!==PRODUCER||!uuid(reservation.id)||
 !equal(reservation.payload,p)||reservedAt<authorizedAt||
 initialClaim?.kind!=='JOB_CLAIMED'||initialClaim.sender!=='gpt02-dev'||initialClaim.payload?.initial!==true||
 initialClaim.payload?.reservationSha256!==plan.reservationSha256||
 initialClaim.payload?.reservationReceiptId!==reservation.id||!sha(initialClaim.payload?.confirmationRecordSha256)||
 (replacement&&initialClaim.payload.confirmationRecordSha256!==confirmationSha)||at<reservedAt)deny('ORIGINAL_CONSENT_CLAIM_MISMATCH');
 return true;
}
export async function requireDurableSuccessorConsentLive(client,plan,reservation,initialClaim){
 requireSuccessorRuntimeWriter(client);
 inspectSuccessorInitialClaimBinding(plan,reservation,initialClaim);
 const p=plan.payload;
 await verifyConfirmedLedger(client,plan,{kind:'B00106_SUCCESSOR_CONSENT_READBACK_SOURCE_ONLY',
 manifestSha256:p.authorizationManifestSha256,successorId:plan.identity.bridgeJobId,exactLedgerBinding:true,
 confirmationRecordSha256:initialClaim.payload.confirmationRecordSha256});
}
// Read-only composition can inspect exact persisted reservation after a
// separate authorized client is provided. Present observer RLS is insufficient.
async function readSuccessorReservationInternal({client,plan,receiptId}={},scoped=false){
 if(!client||typeof client.query!=='function')deny('READER_REQUIRED');
 let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const mode=await client.query("SELECT current_setting('transaction_read_only') AS ro,current_setting('transaction_isolation') AS isolation");
  if(row(mode,'ro')!=='on'||mode.rows[0].isolation!=='repeatable read')deny('READ_ONLY_REQUIRED');
  const scopeProof=scoped?await requireSuccessorObserverScope(client):null;
  const parentFacts=row(await client.query(SUCCESSOR_PARENT_FACTS_SQL,parentArgs),'facts');
  const snapshot=row(await client.query(SUCCESSOR_READBACK_SQL,[SUCCESSOR_KEY]),'snapshot');
  const result=inspectSuccessorReservationReadback({snapshot,parentFacts,plan,receiptId});
  const fence=scoped?await requireParentDatabaseFence(client):null;
  await verifyPredecessor(client,plan);
  await client.query('ROLLBACK');begun=false;
  return scoped?Object.freeze({...result,scopePolicyVerified:scopeProof.scopePolicyVerified,observerRole:scopeProof.role,
   databaseFenceVerified:fence.databaseFenceVerified,guardSourceSha256:fence.guardSourceSha256}):result;
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}
export const readSuccessorReservation=input=>readSuccessorReservationInternal(input,false);
export const readSuccessorReservationFromScopedObserver=input=>readSuccessorReservationInternal(input,true);
// Compose the three existing fixed, scoped SELECTs as one actual database
// observation. No caller-provided SQL, no clock rewriting, no cached facts.
// Separate parameter positions preserve the original exact WHERE bindings.
const successorObserverSnapshotSql=`
WITH parent_read AS MATERIALIZED (${SUCCESSOR_PARENT_FACTS_SQL}),
 predecessor_read AS MATERIALIZED (${B00106_PREDECESSOR_SQL.replace(/\$2\b/g,'$4').replace(/\$3\b/g,'$5')}),
 child_read AS MATERIALIZED (${SUCCESSOR_READBACK_SQL.replace(/\$1\b/g,'$6')})
SELECT jsonb_build_object(
 'parents',(SELECT coalesce(jsonb_agg(facts),'[]'::jsonb) FROM parent_read),
 'predecessors',(SELECT coalesce(jsonb_agg(snapshot),'[]'::jsonb) FROM predecessor_read),
 'children',(SELECT coalesce(jsonb_agg(snapshot),'[]'::jsonb) FROM child_read)
) AS snapshot`;
// Fixed pre-reservation observation using the same scoped principal and snapshot.
// An expired lease, absent heartbeat or BLOCKED status is NOT host exclusion.
export async function readSuccessorObserverSnapshot({client}={}){
 if(!client||typeof client.query!=='function')deny('READER_REQUIRED');
 let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const scope=await requireSuccessorObserverScope(client);
  // Require the existing catalog fence before the final observation. All
  // checks and the single actual observation remain in the SAME repeatable
  // read, read-only transaction under the independent scoped principal.
  const fence=await requireParentDatabaseFence(client);
  const observed=row(await client.query(successorObserverSnapshotSql,
   [...parentArgs,...predecessorArgs.slice(1),SUCCESSOR_KEY]),'snapshot');
  if(!exact(observed,['parents','predecessors','children'])||
    !Array.isArray(observed.parents)||observed.parents.length!==1||
    !Array.isArray(observed.predecessors)||observed.predecessors.length!==1)deny('EXACT_ROW_REQUIRED');
  if(!Array.isArray(observed.children)||![0,1].includes(observed.children.length))deny('SUCCESSOR_COUNT_INVALID');
  const parentFacts=observed.parents[0];
  if(parentFacts?.bridgeStatus!=='BLOCKED')deny('PARENT_NOT_EXCLUDED_OR_CHANGED');
  const predecessor=inspectB00106SuccessorPredecessor(observed.predecessors[0]);
  const child=observed.children[0];
  if(child&&(child.idempotencyKey!==SUCCESSOR_KEY||child.source!=='OPENCLAW'||
   child.externalId!==successorIdentity(child.id).externalId))deny('SUCCESSOR_IDENTITY_CHANGED');
  let reservation=null;
  if(child?.status==='BLOCKED'){
   const e=child.events?.[0];
   if(!e)deny('RESERVATION_EVENT_REQUIRED');
   const plan=inspectSuccessorReservationIntent(Object.fromEntries(fields.map(k=>[k,e.payload[k]])),e.receivedAt);
   const readback=inspectSuccessorReservationReadback({snapshot:child,parentFacts,plan,receiptId:e.id});
   if(predecessor.acceptanceSha256!==plan.payload.predecessorAcceptanceSha256)deny('PREDECESSOR_BINDING_CHANGED');
   reservation=Object.freeze({receiptId:readback.receiptId,reservationSha256:readback.reservationSha256});
  }
  await client.query('ROLLBACK');begun=false;
  return Object.freeze({kind:'B00106_SUCCESSOR_OBSERVER_SNAPSHOT',parentFacts:Object.freeze(parentFacts),predecessor,
   successor:child?Object.freeze({id:child.id,status:child.status,hasLease:child.hasLease,hasResult:child.hasResult,hasCallback:child.hasCallback}):null,reservation,
   observerRole:scope.role,scopePolicyVerified:true,databaseFenceVerified:fence?.databaseFenceVerified===true,
   guardSourceSha256:fence?.guardSourceSha256??null,oldWorkerExclusionVerified:false,
   independentDbAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false,releaseDecision:'NO_GO'});
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}


// Fixed replacement producer. Existing authenticated DEV writer, exact
// read-only root checkpoint and three committed OTP rows are prerequisites.
// This entrypoint is not mounted; the same locked transaction rechecks the
// immutable archive, predecessor, parent fence and collision domain.
export async function reserveReplacementFromAuthenticatedConsent({client,readback}={}){
 requireSuccessorRuntimeWriter(client);
 const {requireAuthenticatedReplacementConsent}=await import('./b00106-recovery-consent-readback.mjs');
 const current=requireAuthenticatedReplacementConsent(readback),m=current.manifest;
 const identity=replacementIdentity();
 const payload=Object.freeze({...m,...identity,kind:SUCCESSOR_EVENT_KIND,version:1,scope:'CST-DEV-B00106-REPLACEMENT',
  authorizationManifestSha256:current.manifestSha256,confirmationRecordSha256:readback.confirmationRecordSha256,
  consentSha256:readback.consentSha256,issueNonceSha256:readback.issueNonceSha256,
  issuedAt:readback.issuedAt,confirmedAt:readback.confirmedAt,expiresAt:readback.expiresAt,
  parentRowSha256:m.parentRowSha256,historySha256:m.parentHistorySha256,oldFenceSha256:m.parentFenceSha256,
  grantsClaim:false,grantsExecution:false,grantsAck:false});
 const plan=Object.freeze({identity,payload,reservationSha256:evidenceHash(payload)});
 return writeLockedReplacement({client,plan,beforeInsert:async()=>{await verifyConfirmedLedger(client,plan,readback,true);requireAuthenticatedReplacementConsent(readback)}});
}

// New distinct consent domain: never relabel historical OTP fields. Unmounted
// until the reviewed checkpoint, lifecycle and independent receiver accept
// this exact new persisted event and the authenticated consumption readback.
export async function reserveReplacementFromAuthenticatedRefresh({client,proof,authority}={}){
 requireSuccessorRuntimeWriter(client);
 const {readRuntimeRefreshReview,requireRuntimeRefreshReview}=await import('./b00106-refresh-review-dispatch.mjs');
 const {requireCurrentBlockedReservationAuthorization,refreshAbsentBlockedReservationAuthorization}=await import('./b00106-successor-checkpoint-client.mjs');
 const {inspectRefreshManifestBinding,appendRefreshConsumptionInReservation,insertV2ReservationAndConsumption}=await import('./b00106-refresh-consumption.mjs');
 const {REFRESH_V2}=await import('./b00106-refresh-domain.mjs');
 const supplied=requireRuntimeRefreshReview(proof);
 const fresh=await readRuntimeRefreshReview({expected:supplied.statement,prNumber:supplied.prNumber,approvalHead:supplied.approvalHead});
 if(fresh.proofSha256!==supplied.proofSha256||fresh.reviewId!==supplied.reviewId||
  fresh.approvalHead!==supplied.approvalHead||fresh.reviewedAt!==supplied.reviewedAt)
  deny('OWNER_REVIEW_CHANGED_BEFORE_RESERVATION');
 const p=requireRuntimeRefreshReview(fresh),current=await refreshAbsentBlockedReservationAuthorization(authority);
 const binding=inspectRefreshManifestBinding(p.statement,current),identity=replacementIdentity();
 const payload=Object.freeze({...current.manifest,...identity,...binding,kind:SUCCESSOR_EVENT_KIND,version:2,scope:'CST-DEV-B00106-REPLACEMENT-REFRESH',
  mergeSha:p.statement.mergeSha,refreshProofDomain:p.statement.kind,refreshProofSha256:p.proofSha256,
  refreshReviewedAt:p.reviewedAt,refreshDeadline:p.statement.deadline,refreshDeployedSha:p.statement.deployedSha,
  refreshConsentBaseSha:p.statement.consentBaseSha,refreshApprovalHead:p.approvalHead,
  refreshApprovalPr:p.prNumber,refreshReviewId:Number(p.reviewId),refreshOwnerId:p.ownerId,
  parentRowSha256:current.manifest.parentRowSha256,historySha256:current.manifest.parentHistorySha256,oldFenceSha256:current.manifest.parentFenceSha256});
 const plan=Object.freeze({identity,payload,reservationSha256:evidenceHash(payload)});
 // Locked writer remains the only writer; the separate root observer sees
 // committed state only. If the fresh read fails or any immutable pin changes,
 // the transaction rolls back, including the reservation event.
 const refresh=async()=>{
  const next=await refreshAbsentBlockedReservationAuthorization(current);
  requireRuntimeRefreshReview(p);
  inspectRefreshManifestBinding(p.statement,next);
  requireCurrentBlockedReservationAuthorization(next);
  return next;
 };
 // For V2 the full authenticated checks occur before the paired statement.
 // V1 retains its historical transaction path unchanged.
 if(p.statement.kind===REFRESH_V2)return writeLockedReplacement({client,plan,
  atomicInsert:async()=>insertV2ReservationAndConsumption({client,proof:p,authority:await refresh(),plan})});
 return writeLockedReplacement({client,plan,beforeInsert:async()=>{await refresh()},
  afterInsert:async receiptId=>appendRefreshConsumptionInReservation({client,proof:p,authority:await refresh(),receiptId})});
}

async function writeLockedReplacement({client,plan,beforeInsert,afterInsert,atomicInsert}){
 const {identity,payload}=plan,m=payload;
 let begun=false,committing=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');begun=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  await client.query("SET LOCAL lock_timeout='2s'");
  // Serialize the exact same collision domain as the reviewed disposable
  // producer; bounded NOWAIT-equivalent timeout, never retry automatically.
  await client.query(`LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,
   ai_task_bridge.b00106_recovery_otp_issues,ai_task_bridge.b00106_recovery_otp_attempts,
   ai_task_bridge.b00106_recovery_otp_confirmations IN SHARE ROW EXCLUSIVE MODE`);
  if(row(await client.query(predecessorLockSql,predecessorArgs),'id')!==PREDECESSOR||
   row(await client.query(SUCCESSOR_PARENT_LOCK_SQL,parentArgs),'id')!==PARENT)deny('PARENT_LOCK_REQUIRED');
  const facts=row(await client.query(SUCCESSOR_PARENT_FACTS_SQL,parentArgs),'facts');
  inspectSuccessorParentFacts(facts,plan);await requireParentDatabaseFence(client);await verifyPredecessor(client,plan);
  const archived=await client.query(`SELECT status,callback_id IS NULL AND callback_received_at IS NULL AND result_verified_at IS NULL AS no_result,
    encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS digest FROM ai_task_bridge.jobs j
    WHERE id=$1::uuid AND source='OPENCLAW' AND idempotency_key=$2 AND external_id=$3 FOR UPDATE`,
    [REPLACEMENT_ARCHIVED_ID,SUCCESSOR_KEY,SUCCESSOR_KEY+':'+REPLACEMENT_ARCHIVED_ID]);
  const a=archived.rows?.[0];
  if(archived.rowCount!==1||a.status!=='FAILED'||a.no_result!==true||a.digest!==m.archivedJobSha256)deny('REPLACEMENT_ARCHIVE_CHANGED');
  const history=await client.query(`SELECT count(*)::int AS n,
   encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'[]'),'UTF8')),'hex') AS digest
   FROM ai_task_bridge.job_events e WHERE job_id=$1::uuid`,[REPLACEMENT_ARCHIVED_ID]);
  const h=history.rows?.[0];
  if(history.rowCount!==1||h.n!==3||h.digest!==m.archivedHistorySha256)deny('REPLACEMENT_HISTORY_CHANGED');
  const collisions=await client.query(`SELECT
   (SELECT count(*)::int FROM ai_task_bridge.sessions WHERE job_id IN ($1::uuid,$2::uuid)) AS sessions,
   (SELECT count(*)::int FROM ai_task_bridge.jobs WHERE id=$2::uuid OR (source='OPENCLAW' AND idempotency_key=$3) OR external_id=$4) AS jobs,
   (SELECT count(*)::int FROM ai_task_bridge.job_events WHERE event_id=$5 OR job_id=$2::uuid) AS events`,
   [REPLACEMENT_ARCHIVED_ID,REPLACEMENT_ID,REPLACEMENT_KEY,identity.externalId,REPLACEMENT_EVENT_ID]);
  if(collisions.rowCount!==1||Object.values(collisions.rows[0]).some(n=>n!==0))deny('REPLACEMENT_COLLISION_OR_SESSION');
  let r;
  if(atomicInsert){
   if(beforeInsert||afterInsert)deny('MIXED_INSERT_PATH');
   r=await atomicInsert();
  }else{
   await beforeInsert();
   r=await client.query(SUCCESSOR_INSERT_SQL,[identity.bridgeJobId,identity.externalId,identity.idempotencyKey,
    identity.reservationEventId,JSON.stringify(payload)]);
  }
  const receiptId=row(r,'receiptId');
  if(!uuid(receiptId)||r.rows[0].successorId!==REPLACEMENT_ID||clock(r.rows[0].receivedAt)<clock(payload.refreshReviewedAt??payload.confirmedAt))
   deny('REPLACEMENT_INSERT_RECEIPT_INVALID');
  if(afterInsert)await afterInsert(receiptId);
  committing=true;await client.query('COMMIT');begun=false;
  // This local write receipt is NOT an independently verified reservation.
  return Object.freeze({kind:'B00106_REPLACEMENT_RESERVATION_COMMITTED',successorId:REPLACEMENT_ID,receiptId,
   reservationSha256:plan.reservationSha256,independentReservationVerified:false,
   ...((afterInsert||atomicInsert)?{proofSha256:payload.refreshProofSha256}:{}),
   grantsClaim:false,grantsExecution:false,grantsAck:false});
 }catch(e){
  if(committing)deny('REPLACEMENT_COMMIT_OUTCOME_UNCERTAIN_NO_RETRY');
  throw e;
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}

export async function requireConfirmedReplacementLedgerLive(client,plan,readback){
 requireSuccessorRuntimeWriter(client);
 const current=(await import('./b00106-recovery-consent-readback.mjs')).requireAuthenticatedReplacementConsent(readback,{forClaim:true});
 if(current.reservation.reservationSha256!==plan.reservationSha256||
  plan.payload.confirmationRecordSha256!==readback.confirmationRecordSha256)deny('REPLACEMENT_RESERVED_LEDGER_CHANGED');
 await verifyConfirmedLedger(client,plan,readback,true);
}
export async function requireDurableReplacementRefreshConsentLive(client,plan,reservation,initialClaim,authority,refreshConsentReadback){
 requireSuccessorRuntimeWriter(client);
 const current=(await import('./b00106-successor-checkpoint-client.mjs')).requireCurrentReplacementStateAuthorization(authority);
 const consent=(await import('./b00106-recovery-consent-readback.mjs')).requireAuthenticatedReplacementRefreshConsent(refreshConsentReadback);
 if(current.reservation?.reservationSha256!==plan.reservationSha256||current.reservation?.receiptId!==reservation.id||
  consent.reservationSha256!==plan.reservationSha256||consent.reservationReceiptId!==reservation.id||
  consent.refreshProofSha256!==plan.payload.refreshProofSha256||
  consent.deployedSha!==plan.payload.refreshDeployedSha||
  consent.consentBaseSha!==plan.payload.refreshConsentBaseSha||
  consent.priorConfirmationRecordSha256!==plan.payload.priorConfirmationRecordSha256||
  consent.refreshConsumption?.independentReadback!==true)
  deny('REPLACEMENT_REFRESH_LEDGER_OR_STATE_CHANGED');
 if(initialClaim)inspectReplacementInitialClaimBinding(plan,reservation,initialClaim);
 return true;
}
export async function requireDurableReplacementConsentLive(client,plan,reservation,initialClaim,authority){
 requireSuccessorRuntimeWriter(client);
 const current=(await import('./b00106-successor-checkpoint-client.mjs')).requireCurrentReplacementStateAuthorization(authority);
 if(current.reservation.reservationSha256!==plan.reservationSha256||current.reservation.receiptId!==reservation.id)
  deny('REPLACEMENT_RESERVED_LEDGER_CHANGED');
 inspectReplacementInitialClaimBinding(plan,reservation,initialClaim);
 await verifyConfirmedLedger(client,plan,{kind:'B00106_REPLACEMENT_CONSENT_READBACK_SOURCE_ONLY',
  manifestSha256:plan.payload.authorizationManifestSha256,operationId:REPLACEMENT_ID,exactLedgerBinding:true,
  confirmationRecordSha256:initialClaim.payload.confirmationRecordSha256},true);
}
