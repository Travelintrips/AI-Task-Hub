// Existing CST-DEV observer only. No new connector, role, writer or authority.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {B006_BATCH,B006_JOB,B006_RETIRED_OPERATION,evidenceHash}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {REPLACEMENT_ARCHIVED_ID,REPLACEMENT_ID,REPLACEMENT_KEY,REPLACEMENT_EVENT_ID,
 inspectReplacementArchive,inspectReplacementArchiveReadback}
 from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';

const deny=x=>{throw Error('B00106_REPLACEMENT_READER_'+x)};
const one=q=>{
 if(q?.rowCount!==1||q.rows?.length!==1)deny('EXACT_ROW');
 return q.rows[0];
};
const iso=v=>{
 if(!(v instanceof Date)&&typeof v!=='string')deny('CLOCK');
 if(!Number.isFinite(new Date(v).getTime()))deny('CLOCK');
 return new Date(v).toISOString();
};
const scope=()=>JSON.parse(readFileSync(new URL('../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url),'utf8'));

// Only existing observer-visible historical rows. Hash the complete DB rows
// in PostgreSQL (same serialization and order as archival reconciliation).
// A fourth event must not disappear in a LIMIT 3. No raw lease token in output.
export const ARCHIVED_JOB_SQL=`
SELECT j.id::text AS id,j.source,j.idempotency_key,j.external_id,j.status,j.owner,
 encode(sha256(convert_to(j.lease_token::text,'UTF8')),'hex') AS lease_fence_sha256,
 j.lease_until,j.callback_id IS NULL AND j.callback_received_at IS NULL AS callback_absent,
 j.result_verified_at IS NULL AS result_unverified,j.result_summary,
 encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS job_digest
FROM ai_task_bridge.jobs j WHERE j.id=$1::uuid AND j.source='OPENCLAW' AND j.idempotency_key=$2`;
export const ARCHIVED_EVENTS_SQL=`
WITH events AS MATERIALIZED (
 SELECT * FROM ai_task_bridge.job_events WHERE job_id=$1::uuid ORDER BY received_at,id LIMIT 4
)
SELECT coalesce(jsonb_agg(jsonb_build_object('id',id::text,'event_id',event_id,
 'kind',kind,'sender',sender,'payload',payload,'received_at',received_at)
 ORDER BY received_at,id),'[]'::jsonb) AS events,
 encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(events)
 ORDER BY received_at,id)::text,'[]'),'UTF8')),'hex') AS history_digest,
 (SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(x)
 ORDER BY received_at,id)::text,'[]'),'UTF8')),'hex')
 FROM (SELECT * FROM events ORDER BY received_at,id LIMIT 2) x) AS first_two_digest
FROM events`;

// Projection only, deliberately does not authenticate its input.
export function projectReplacementArchive(j,e,observedAt){
 if(!j||!Array.isArray(e?.events)||e.events.length!==3)deny('EXACT_THREE_EVENTS');
 const [b,c,d]=e.events;
 if(!b?.payload||!c?.payload||!d?.payload)deny('EVENT_PAYLOAD_REQUIRED');
 const p=b.payload,q=c.payload;
 return {
  id:j.id,source:j.source,idempotencyKey:j.idempotency_key,externalId:j.external_id,
  status:j.status,owner:j.owner,leaseFenceSha256:j.lease_fence_sha256,leaseUntil:iso(j.lease_until),
  callbackAbsent:j.callback_absent,resultUnverified:j.result_unverified,resultSummary:j.result_summary,
  eventCount:e.events.length,activeSessions:null,dbJobSha256:j.job_digest,
  dbFirstTwoEventsSha256:e.first_two_digest,dbHistorySha256:e.history_digest,
  reservation:{id:b.id,kind:b.kind,eventId:b.event_id,sender:b.sender,payloadSha256:evidenceHash(p),
   parentRowSha256:p.parentRowSha256,historySha256:p.historySha256,oldFenceSha256:p.oldFenceSha256,
   predecessorAcceptanceSha256:p.predecessorAcceptanceSha256,receivedAt:iso(b.received_at)},
  claim:{id:c.id,kind:c.kind,sender:c.sender,reservationReceiptId:q.reservationReceiptId,
   reservationSha256:q.reservationSha256,confirmationRecordSha256:q.confirmationRecordSha256,
   candidateSha:q.candidateSha,leaseFenceHash:q.leaseFenceHash,initial:q.initial,receivedAt:iso(c.received_at)},
  disposition:{id:d.id,kind:d.kind,eventId:d.event_id,sender:d.sender,payload:d.payload,receivedAt:iso(d.received_at)},
  observedAt:iso(observedAt)
 };
}

const intentFields=['successorId','candidateSha','reviewEvidenceSha256','parentRowSha256','historySha256',
 'oldFenceSha256','predecessorAcceptanceSha256','exclusionSha256','action','consentSha256',
 'issueNonceSha256','issuedAt','confirmedAt','expiresAt'];

// Count only the fixed collision domain; no raw row, key, or session is exported.
// Meaningful only after the exact replacement RLS fingerprint has been checked
// in this same transaction. A structural result alone is never authority.
export const REPLACEMENT_VISIBILITY_SQL=`
SELECT (SELECT count(job_id)::int FROM ai_task_bridge.sessions WHERE job_id=$1::uuid) AS archived_sessions,
 (SELECT count(job_id)::int FROM ai_task_bridge.sessions WHERE job_id=$2::uuid) AS replacement_sessions,
 (SELECT count(*)::int FROM ai_task_bridge.jobs WHERE id=$2::uuid OR
   (source='OPENCLAW' AND idempotency_key=$3) OR external_id=$4) AS replacement_jobs,
 (SELECT count(*)::int FROM ai_task_bridge.job_events WHERE event_id=$5) AS replacement_reservations`;
export async function readReplacementVisibility(client){
 const row=one(await client.query(REPLACEMENT_VISIBILITY_SQL,[REPLACEMENT_ARCHIVED_ID,
  REPLACEMENT_ID,REPLACEMENT_KEY,REPLACEMENT_KEY+':'+REPLACEMENT_ID,REPLACEMENT_EVENT_ID]));
 const keys=['archived_sessions','replacement_sessions','replacement_jobs','replacement_reservations'];
 if(Object.keys(row).length!==keys.length||keys.some(k=>!Number.isSafeInteger(row[k])||row[k]<0))
  deny('VISIBILITY_COUNT_INVALID');
 return Object.freeze({...row});
}

// No caller-supplied connection, scope, clock or SQL. This wrapper cannot
// verify absence of rows outside the historical RLS scope or OS exclusion.
export async function readReplacementArchive(){
 if(arguments.length!==0)deny('NO_CALLER_INPUT');
 return readArchive(false);
}
// Expanded reader only runs through the separately admitted one-shot window.
// The old reader cannot silently accept the new catalog.
export async function readReplacementArchiveWithExpandedScope(){
 if(arguments.length!==0)deny('NO_CALLER_INPUT');
 return readArchive(true);
}
async function readArchive(expanded){
 if(process.env.APP_ENV!=='development'||process.env.NODE_ENV!=='development'||
  process.env.B00106_REPLACEMENT_ARCHIVE_READ_ENABLED!=='true'||
  process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true')deny('DEFAULT_OFF');
 if(expanded&&process.env.B00106_REPLACEMENT_SCOPE_READ_ENABLED!=='true')
  deny('EXPANDED_SCOPE_DEFAULT_OFF');
 if(process.env.NODE_TEST_CONTEXT!==undefined||
  Object.keys(process.env).some(k=>k.startsWith('B00106_')&&k.includes('FIXTURE')))
  deny('FIXTURE_CONTEXT_FORBIDDEN');
 const window=expanded?await (await import('./b00106-replacement-observer-window.mjs')).openReplacementObserverWindow():null;
 const {connectAuthenticatedB00106ObserverClient}=await import('./b00106-postnative-direct-reader.mjs');
 const {requireSuccessorObserverScope,requireReplacementObserverScope}=await import('../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs');
 const {requireParentDatabaseFence}=await import('../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs');
 const {SUCCESSOR_KEY,SUCCESSOR_PARENT_FACTS_SQL,inspectSuccessorReservationIntent,
  inspectSuccessorInitialClaimBinding,inspectSuccessorParentFacts}=await import('../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs');
 const {B00106_PREDECESSOR_BRIDGE,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}=
  await import('../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs');
 const pinnedScope=scope(),client=await connectAuthenticatedB00106ObserverClient();
 let begun=false,failed=false,result;
 client.on('error',()=>{failed=true});
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  await (expanded?requireReplacementObserverScope:requireSuccessorObserverScope)(client);
  if(window)await window.beginRead(client);
  await requireParentDatabaseFence(client);
  const j=one(await client.query(ARCHIVED_JOB_SQL,[REPLACEMENT_ARCHIVED_ID,SUCCESSOR_KEY]));
  const e=one(await client.query(ARCHIVED_EVENTS_SQL,[REPLACEMENT_ARCHIVED_ID]));
  const parent=one(await client.query(SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,B006_JOB,B006_RETIRED_OPERATION])).facts;
  const predecessor=inspectB00106SuccessorPredecessor(one(await client.query(B00106_PREDECESSOR_SQL,
   [B006_BATCH,'B001-05',B00106_PREDECESSOR_BRIDGE])).snapshot);
  const now=one(await client.query('SELECT clock_timestamp() AS at')).at;
  const archive=projectReplacementArchive(j,e,now);
  if(expanded){
   const visibility=await readReplacementVisibility(client);
   if(Object.values(visibility).some(n=>n!==0))deny('REPLACEMENT_COLLISION_OR_SESSION');
   archive.activeSessions=visibility.archived_sessions;
  }
  const facts=expanded?inspectReplacementArchive(pinnedScope,archive):inspectReplacementArchiveReadback(pinnedScope,archive);
  const [reservation,claim]=e.events;
  const plan=inspectSuccessorReservationIntent(Object.fromEntries(intentFields.map(k=>[k,reservation.payload[k]])),iso(reservation.received_at));
  inspectSuccessorInitialClaimBinding(plan,reservation,claim);
  inspectSuccessorParentFacts(parent,plan);
  if(plan.identity.bridgeJobId!==j.id||plan.identity.externalId!==j.external_id||
   plan.payload.authorizationManifestSha256!==pinnedScope.originalAuthorizationManifestSha256||
   plan.payload.exclusionSha256!==pinnedScope.originalExclusionSha256||
   plan.payload.candidateSha!==pinnedScope.originalCandidateSha||
   predecessor.acceptanceSha256!==facts.predecessorAcceptanceSha256)deny('HISTORICAL_BINDING_CHANGED');
  if(window)await window.endRead(client);
  await client.query('ROLLBACK');begun=false;
  result=Object.freeze({...facts,kind:'B00106_REPLACEMENT_ARCHIVE_READ_ONLY_RESULT',observedAt:archive.observedAt,
   readOnly:true,observerTransportAuthenticated:true,archiveReadbackVerified:true,
   independentDbAuthenticated:true,scopePolicyVerified:true,databaseFenceVerified:true,
   oldWorkerExclusionVerified:false,archivedSessionsVerified:expanded,replacementAbsenceVerified:expanded,
   authorityAuthenticated:false,releaseDecision:'NO_GO',grantsReservation:false});
 }finally{
  try{if(begun)await client.query('ROLLBACK')}finally{await client.end()}
 }
 if(failed)deny('OBSERVER_CONNECTION_FAILED');
 return window?await window.finish(result):result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==2)deny('NO_CALLER_INPUT');
  console.log(JSON.stringify(await readReplacementArchive()));
 }catch{
  // Do not emit driver errors, credentials, raw rows or event payloads.
  console.error('B00106_REPLACEMENT_ARCHIVE_READBACK_NO_GO');process.exitCode=2;
 }
}
