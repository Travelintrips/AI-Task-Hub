// Existing CST-DEV observer only. No new connector, role, writer or authority.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {B006_BATCH,B006_JOB,B006_RETIRED_OPERATION,canonicalJson,evidenceHash}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {REPLACEMENT_ARCHIVED_ID,REPLACEMENT_ID,REPLACEMENT_KEY,REPLACEMENT_EVENT_ID,
 inspectReplacementArchive,inspectReplacementArchiveReadback,buildReplacementGenerationProposal}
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
// The only acceptable reservation-only observations are exact absence or a single persisted pair.
// Counts must still be obtained under the exact scoped observer transaction.
export function classifyReplacementBlockedVisibility(v){
 if(!v||v.archived_sessions!==0||v.replacement_sessions!==0)deny('REPLACEMENT_COLLISION_OR_SESSION');
 if(v.replacement_jobs===0&&v.replacement_reservations===0)return 'ABSENT';
 if(v.replacement_jobs===1&&v.replacement_reservations===1)return 'PRESENT';
 deny('REPLACEMENT_COLLISION_OR_SESSION');
}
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
// Pure sanity check on a plan already validated by the existing root loader.
// Never use a shaped object as proof of root custody.
export function inspectReplacementRootPlanBinding(plan,pinnedScope){
 const commit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
 const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(plan?.successorId!==REPLACEMENT_ID||pinnedScope?.successorId!==REPLACEMENT_ARCHIVED_ID||
  !commit(plan.candidateSha)||!commit(plan.mergeSha)||
  [pinnedScope.originalCandidateSha,pinnedScope.originalMergeSha,'65ffdc029a5f9f4b84eca7759408108943b9f371'].includes(plan.candidateSha)||
  [pinnedScope.originalCandidateSha,pinnedScope.originalMergeSha].includes(plan.mergeSha)||
  !sha(plan.exclusionSha256)||plan.exclusionSha256===pinnedScope.originalExclusionSha256||
  !sha(plan.configSha256)||plan.config?.sourceCommit!==plan.candidateSha||
  evidenceHash(plan.config)!==plan.configSha256||plan.administrativeCustodyRequired!==true)
  deny('REPLACEMENT_ROOT_PLAN_BINDING_REQUIRED');
 return Object.freeze({successorId:REPLACEMENT_ID,candidateSha:plan.candidateSha,mergeSha:plan.mergeSha,
  exclusionSha256:plan.exclusionSha256,configSha256:plan.configSha256});
}
// The existing legacy exclusion receipt covers the original managed execution,
// not the later archived V4 successor. Only the same root administrative custody
// boundary may supply its separate observation. A shaped object is not custody,
// and a zero OS process listing or an old inventory alone is not revocation.
const exclusionFields=['kind','version','environment','host','archivedSuccessorId','replacementId',
 'candidateSha','mergeSha','configSha256','legacyExclusionSha256','archivalReceiptSha256',
 'archivedJobSha256','archivedHistorySha256','observedAt','observationId','scope',
 'managedOldProcessCount','managedOldServiceCount','managedOldExecutionTaskCount','oldAdmissionRevoked',
 'protectedArchiveAclVerified','independentAdministratorReadback','grantsClaim','grantsExecution','grantsAck'];
// Historical custody is usable for an inert reservation only. It does not establish current OS exclusion.
export function inspectReplacementAdministrativeExclusion(input={}){return inspectReplacementExclusion(input,false)}
export function inspectReplacementHistoricalExclusion(input={}){return inspectReplacementExclusion(input,true)}
function inspectReplacementExclusion({receipt,rootPlan,archiveFacts,now=Date.now()}={},historical){
 const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 const at=Date.parse(receipt?.observedAt);
 if(!receipt||typeof receipt!=='object'||Array.isArray(receipt)||
  Object.keys(receipt).length!==exclusionFields.length||exclusionFields.some(k=>!Object.hasOwn(receipt,k))||
  receipt.kind!=='B00106_REPLACEMENT_ADMINISTRATIVE_EXCLUSION_V1'||receipt.version!==1||
  receipt.environment!=='CST-DEV'||receipt.host!=='DELL'||receipt.scope!=='MANAGED_ARCHIVED_SUCCESSOR_ONLY'||
  receipt.archivedSuccessorId!==REPLACEMENT_ARCHIVED_ID||receipt.replacementId!==REPLACEMENT_ID||
  rootPlan?.successorId!==REPLACEMENT_ID||archiveFacts?.archivedSuccessorId!==REPLACEMENT_ARCHIVED_ID||
  !/^[a-f0-9]{40}$/.test(rootPlan.candidateSha??'')||!/^[a-f0-9]{40}$/.test(rootPlan.mergeSha??'')||
  !digest(rootPlan.configSha256)||!digest(rootPlan.exclusionSha256)||
  receipt.candidateSha!==rootPlan.candidateSha||receipt.mergeSha!==rootPlan.mergeSha||
  receipt.configSha256!==rootPlan.configSha256||receipt.legacyExclusionSha256!==rootPlan.exclusionSha256||
  ['archivalReceiptSha256','archivedJobSha256','archivedHistorySha256'].some(k=>!digest(receipt[k])||receipt[k]!==archiveFacts[k])||
  !Number.isFinite(now)||!Number.isFinite(at)||new Date(at).toISOString()!==receipt.observedAt||
  at>now+5000||(!historical&&now-at>3600000)||!/^[a-z0-9_.:-]{12,180}$/i.test(receipt.observationId??'')||
  ['managedOldProcessCount','managedOldServiceCount','managedOldExecutionTaskCount'].some(k=>receipt[k]!==0)||
  ['oldAdmissionRevoked','protectedArchiveAclVerified','independentAdministratorReadback'].some(k=>receipt[k]!==true)||
  ['grantsClaim','grantsExecution','grantsAck'].some(k=>receipt[k]!==false))
  deny('ARCHIVED_SUCCESSOR_EXCLUSION_REQUIRED');
 return Object.freeze({exclusionSha256:evidenceHash(canonicalJson(receipt)+'\n'),
  observedAt:receipt.observedAt,managedScopeOnly:true,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
// R11 only: custody can be refreshed without rewriting the consent-bound receipt.
 // Neither the historical reservation nor the four-hour Owner deadline is renewed.
const R11_CUSTODY=Object.freeze({
 exclusion:'34653c8fa9a8d723069474e88592082a6caff8504bbd562ac592d5ce8141369d',
 original:'e0f290149d2cec763cc68a4853774bd3ee0940aefc5aaef6548c0c956a297cce',
 renewal:'7dbe272623319f49b72220b0f0d990d2f16955baaf11a3577b2bef454c09d865',
 receiptId:'7699bebd-b27e-4a11-96bd-37bc9094021f',
 reservation:'7d27a10a8f363f9adb4bc50d86ac46d31dce94434fcd310001b8044067626a63',
 proof:'19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a',
 manifest:'12dc8638b7e586793480a0f1a595bdd33fb15ae7ad83db009995d50f7441c513',
 approvalHead:'ef05f8ad97ce44c5ba7362e3304a5413d4d02b01',approvalPr:549,
 deadline:'2026-12-22T14:47:21.806Z',
 directory:'administrative-observation-548-20261222T103819Z'});
export function inspectR11CustodyRenewalPair({original,renewal,receiptObservedAt,now}={}){
 const parse=b=>{try{return JSON.parse(b.toString('utf8').replace(/^\uFEFF/,''))}catch{deny('R11_CUSTODY_JSON')}};
 const a=parse(original),b=parse(renewal);
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)||Array.isArray(b))deny('R11_CUSTODY_JSON');
 const {kind:ak,observedAtUtc:at,...af}=a,{kind:bk,observedAtUtc:bt,...bf}=b;
 const x=Date.parse(at),y=Date.parse(bt);
 if(ak!=='B00106_DELL_R11_ADMIN_INDEPENDENT_READONLY'||bk!=='B00106_DELL_R11_RENEWAL_ADMIN_INDEPENDENT_READONLY'||
  !Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(now)||new Date(x).toISOString()!==receiptObservedAt||
  y<=x||y>now+5000||now-y>3600000||
  canonicalJson(af)!==canonicalJson(bf)||bf.archivedSuccessorId!==REPLACEMENT_ARCHIVED_ID||
  ['managedOldProcessCount','managedOldServiceCount','managedOldExecutionTaskCount'].some(k=>bf[k]!==0)||
  ['elevatedAdministratorTokenObserved','legacySourcePathAbsent','protectedArchiveAclVerified','programDataParentSafe',
   'archiveManifestPinned','retirementManifestPinned','noPersistentChanges'].some(k=>bf[k]!==true)||
  ['grantsClaim','grantsExecution','grantsAck'].some(k=>bf[k]!==false)||bf.releaseDecision!=='NO_GO')
  deny('R11_CUSTODY_RENEWAL_INVALID');
 return Object.freeze({observedAt:new Date(y).toISOString(),grantsClaim:false,grantsExecution:false,grantsAck:false});
}
export function inspectPinnedR11CustodyRenewal({original,renewal,receiptObservedAt,now}={}){
 if(evidenceHash(original)!==R11_CUSTODY.original||evidenceHash(renewal)!==R11_CUSTODY.renewal)
  deny('R11_CUSTODY_PIN');
 return inspectR11CustodyRenewalPair({original,renewal,receiptObservedAt,now});
}
function requireR11ConsumedCustody(event,exclusionSha256,now){
 const p=event?.payload,r=R11_CUSTODY;
 if(exclusionSha256!==r.exclusion||event?.id!==r.receiptId||p?.version!==2||
  evidenceHash(p)!==r.reservation||p.refreshProofSha256!==r.proof||p.authorizationManifestSha256!==r.manifest||
  p.refreshApprovalHead!==r.approvalHead||p.refreshApprovalPr!==r.approvalPr||p.refreshDeadline!==r.deadline||
  !Number.isFinite(now)||now>=Date.parse(r.deadline))deny('R11_CUSTODY_CONSUMED_SCOPE');
}
function requireR11CustodyLedger(ledger){
 const r=R11_CUSTODY;
 if(ledger?.independentReadback!==true||ledger.receiptId!==r.receiptId||ledger.proofSha256!==r.proof||
  ledger.manifestSha256!==r.manifest||ledger.approvalHead!==r.approvalHead||ledger.approvalPr!==r.approvalPr||
  ledger.deadline!==r.deadline||['grantsClaim','grantsExecution','grantsAck'].some(k=>ledger[k]!==false))
  deny('R11_CUSTODY_LEDGER');
}
// Existing root plan / exact authenticated TLS observer, current ACK catalog.
// This CLI is strictly read-only, before OTP or reservation; fixture input
// cannot reach it. Never creates an activation plan or evidence receipt.
export async function readReplacementOperationalPreflight(){
 if(arguments.length!==0)deny('NO_CALLER_INPUT');
 return readOperationalReplacement(false);
}
export async function readReplacementOperationalState(){
 if(arguments.length!==0)deny('NO_CALLER_INPUT');
 return readOperationalReplacement(true);
}
// Fixed no-input entrypoint; the same observation distinguishes absent, BLOCKED and collision.
// The historical proof is never returned through OTP, lifecycle or receiver entrypoints.
export async function readReplacementBlockedReservation(){
 if(arguments.length!==0)deny('NO_CALLER_INPUT');
 return readOperationalReplacement(false,true);
}
async function readOperationalReplacement(reserved,reservationOnly=false){
 if(process.env.APP_ENV!=='development'||process.env.NODE_ENV!=='development'||
  process.env.B00106_REPLACEMENT_ARCHIVE_READ_ENABLED!=='true'||
  process.env.B00106_REPLACEMENT_SCOPE_READ_ENABLED!=='true'||
  process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true'||
  process.env.NODE_TEST_CONTEXT!==undefined||
  Object.keys(process.env).some(k=>k.startsWith('B00106_')&&k.includes('FIXTURE')))
  deny('OPERATIONAL_PREFLIGHT_DEFAULT_OFF');
 const {loadSuccessorRootPlan,readSuccessorRootProtectedFile,SUCCESSOR_ACTIVATION_ROOT}=await import('./b00106-successor-host-checkpoint.mjs');
 const root=inspectReplacementRootPlanBinding(await loadSuccessorRootPlan(),scope());
 // Use the existing review settings and exact independent review adapter.
 // The operator must provision the fixed root file; nothing here creates it.
 const bytes=await readSuccessorRootProtectedFile(SUCCESSOR_ACTIVATION_ROOT+'/replacement-exclusion.json',32768);
 let receipt;try{receipt=JSON.parse(bytes.toString('utf8'))}catch{deny('EXCLUSION_CANONICAL_JSON_REQUIRED')}
 if(bytes.toString('utf8')!==canonicalJson(receipt)+'\n')deny('EXCLUSION_CANONICAL_JSON_REQUIRED');
 const e=process.env;
 if(!/^[1-9][0-9]{0,8}$/.test(e.B00106_SUCCESSOR_REVIEW_PR??'')||
  e.B00106_SUCCESSOR_REVIEW_HEAD!==root.candidateSha||e.B00106_SUCCESSOR_REVIEW_MERGE!==root.mergeSha)
  deny('EXACT_REPLACEMENT_REVIEW_REQUIRED');
 const settings={prNumber:Number(e.B00106_SUCCESSOR_REVIEW_PR),candidateSha:root.candidateSha,expectedMergeSha:root.mergeSha};
 const {readB00106RecoveryGithubReview}=await import('../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs');
 const review=await readB00106RecoveryGithubReview(settings);
 // Only the original exact consumed receipt may use this supplemental root evidence.
 let custodyRenewal=null;
 if(reserved&&!reservationOnly&&evidenceHash(bytes)===R11_CUSTODY.exclusion){
  const dir=SUCCESSOR_ACTIVATION_ROOT+'/'+R11_CUSTODY.directory;
  const original=await readSuccessorRootProtectedFile(dir+'/dell-independent-audit-full-r11.json',32768);
  const renewal=await readSuccessorRootProtectedFile(dir+'/dell-independent-audit-renewal2-r11.json',32768);
  custodyRenewal={original,renewal};
 }
 return readArchive(true,{...root,receipt,review,settings,reserved,reservationOnly,custodyRenewal});
}
async function readArchive(expanded,operationalRoot=null){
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
 const {requireSuccessorObserverScope,requireReplacementObserverScope,requireReplacementAckObserverScope}=await import('../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs');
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
  await (operationalRoot?requireReplacementAckObserverScope:expanded?requireReplacementObserverScope:requireSuccessorObserverScope)(client);
  await requireParentDatabaseFence(client);
  const j=one(await client.query(ARCHIVED_JOB_SQL,[REPLACEMENT_ARCHIVED_ID,SUCCESSOR_KEY]));
  const e=one(await client.query(ARCHIVED_EVENTS_SQL,[REPLACEMENT_ARCHIVED_ID]));
  const parent=one(await client.query(SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,B006_JOB,B006_RETIRED_OPERATION])).facts;
  const predecessor=inspectB00106SuccessorPredecessor(one(await client.query(B00106_PREDECESSOR_SQL,
   [B006_BATCH,'B001-05',B00106_PREDECESSOR_BRIDGE])).snapshot);
  const now=one(await client.query('SELECT clock_timestamp() AS at')).at;
  const archive=projectReplacementArchive(j,e,now);
  if(operationalRoot&&(!Number.isFinite(Date.parse(parent.dbObservedAt))||
    !Number.isFinite(Date.parse(predecessor.dbObservedAt))||
    Math.abs(Date.parse(parent.dbObservedAt)-Date.parse(archive.observedAt))>5000||
    Math.abs(Date.parse(predecessor.dbObservedAt)-Date.parse(archive.observedAt))>5000||
    Math.abs(Date.now()-Date.parse(archive.observedAt))>5000))deny('OPERATIONAL_FRESH_READBACK_REQUIRED');
  let persisted=null;
  if(expanded){
   const visibility=await readReplacementVisibility(client);
   const reservationOnly=operationalRoot?.reservationOnly===true;
   if(reservationOnly?classifyReplacementBlockedVisibility(visibility)==='PRESENT':operationalRoot?.reserved){
    if(visibility.archived_sessions!==0||visibility.replacement_sessions!==0||
     visibility.replacement_jobs!==1||visibility.replacement_reservations!==1)deny('REPLACEMENT_COLLISION_OR_SESSION');
    const child=one(await client.query(`SELECT id::text AS id,status,owner IS NOT NULL AS has_owner,
     lease_token IS NOT NULL OR lease_until IS NOT NULL AS has_lease,
     callback_id IS NOT NULL OR callback_received_at IS NOT NULL AS has_callback,
     result_summary IS NOT NULL OR result_verified_at IS NOT NULL AS has_result,
     (SELECT count(*)::int FROM ai_task_bridge.job_events e WHERE e.job_id=$1::uuid) AS event_count
     FROM ai_task_bridge.jobs WHERE id=$1::uuid AND source='OPENCLAW' AND idempotency_key=$2 AND external_id=$3`,
     [REPLACEMENT_ID,REPLACEMENT_KEY,REPLACEMENT_KEY+':'+REPLACEMENT_ID]));
    const allowedCounts={BLOCKED:[1],RUNNING:[2,4,5],FAILED:[3],WAITING_FOR_ACK:[6],COMPLETED:[8]};
    if((reservationOnly&&child.status!=='BLOCKED')||!allowedCounts[child.status]?.includes(child.event_count)||
     (child.status==='BLOCKED'&&[child.has_owner,child.has_lease,child.has_callback,child.has_result].some(Boolean))||
     parent.batchStatus!==(child.status==='COMPLETED'?'PASS':'PENDING'))deny('REPLACEMENT_STATE_CHANGED');
    const event=one(await client.query(`SELECT id::text AS id,event_id AS "eventId",kind,sender,payload,received_at AS "receivedAt"
     FROM ai_task_bridge.job_events WHERE job_id=$1::uuid AND event_id=$2`,[REPLACEMENT_ID,REPLACEMENT_EVENT_ID]));
    if(Date.parse(iso(event.receivedAt))>Date.parse(archive.observedAt))deny('REPLACEMENT_STATE_CLOCK'); 
    persisted={child,event:{...event,receivedAt:iso(event.receivedAt)}};
   }else if(Object.values(visibility).some(n=>n!==0))deny('REPLACEMENT_COLLISION_OR_SESSION');
   archive.activeSessions=visibility.archived_sessions;
  }
  const facts=expanded?inspectReplacementArchive(pinnedScope,archive):inspectReplacementArchiveReadback(pinnedScope,archive);
  const [reservation,claim]=e.events;
  const plan=inspectSuccessorReservationIntent(Object.fromEntries(intentFields.map(k=>[k,reservation.payload[k]])),iso(reservation.received_at));
  inspectSuccessorInitialClaimBinding(plan,reservation,claim);
  inspectSuccessorParentFacts(persisted?.child.status==='COMPLETED'?{...parent,batchStatus:'PENDING'}:parent,plan);
  if(plan.identity.bridgeJobId!==j.id||plan.identity.externalId!==j.external_id||
   plan.payload.authorizationManifestSha256!==pinnedScope.originalAuthorizationManifestSha256||
   plan.payload.exclusionSha256!==pinnedScope.originalExclusionSha256||
   plan.payload.candidateSha!==pinnedScope.originalCandidateSha||
   predecessor.acceptanceSha256!==facts.predecessorAcceptanceSha256)deny('HISTORICAL_BINDING_CHANGED');
  if(window)await window.endRead(client);
  let operational;
  if(operationalRoot){
   const {receipt,review,settings,reserved,reservationOnly,custodyRenewal,...rootPlan}=operationalRoot;
   const now=Date.parse(archive.observedAt);
   const exclusion=(reservationOnly||custodyRenewal?inspectReplacementHistoricalExclusion:inspectReplacementAdministrativeExclusion)({receipt,rootPlan,archiveFacts:facts,now});
   if(custodyRenewal){
    requireR11ConsumedCustody(persisted?.event,exclusion.exclusionSha256,now);
    inspectPinnedR11CustodyRenewal({...custodyRenewal,receiptObservedAt:receipt.observedAt,now});
   }
   const {requireB00106RecoveryGithubReview}=await import('../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs');
   requireB00106RecoveryGithubReview(review,settings);
   const proposal=buildReplacementGenerationProposal({scope:pinnedScope,archive,review:{
    candidateSha:rootPlan.candidateSha,reviewEvidenceSha256:evidenceHash(review),exclusionSha256:exclusion.exclusionSha256}});
   // The proposal binds the exact new managed exclusion; it remains NO_GO.
   // No review object, receipt payload, or root-only bytes escape this path.
   let replacementReservation;
   if(persisted){
    const reservationModule=await import('../../artifacts/api-server/src/lib/b00106-replacement-reservation.mjs');
    if(persisted.event.payload?.version===2){
     const {readRefreshConsumptionInTransaction,refreshConsumptionExpectedFromReservation}=await import('../../artifacts/api-server/src/lib/b00106-refresh-consumption.mjs');
     const expected=refreshConsumptionExpectedFromReservation(persisted.event);
     const refreshConsumption=await readRefreshConsumptionInTransaction({client,expected,principalRole:'ai_task_b00106_observer_dev'});
     if(custodyRenewal)requireR11CustodyLedger(refreshConsumption);
     replacementReservation=reservationModule.inspectPersistedReplacementRefreshReservation({manifest:proposal.manifest,
      manifestSha256:proposal.manifestSha256,event:persisted.event,refreshConsumption});
    }else replacementReservation=reservationModule.inspectPersistedReplacementReservation({manifest:proposal.manifest,
     manifestSha256:proposal.manifestSha256,event:persisted.event});
   }
   operational={rootPlan,rootPlanCustodyVerified:true,ackEventScopeVerified:true,
    ...(reservationOnly?{archivedSuccessorHistoricalExclusionVerified:true}:{archivedSuccessorManagedExclusionVerified:true}),reviewEvidenceVerified:true,
    proposalManifestSha256:proposal.manifestSha256,proposalManifest:proposal.manifest,
    archivedDispositionAt:archive.disposition.receivedAt,
    ...(persisted?{replacementStatus:persisted.child.status,replacementReservation}: {})};
  }
  await client.query('ROLLBACK');begun=false;
  // Deliberately export only a pinned, redacted preflight projection. The
  // root plan supplies custody, not Owner consent or runtime admission.
  result=Object.freeze({...facts,kind:operationalRoot?(persisted?'B00106_REPLACEMENT_OPERATIONAL_STATE':'B00106_REPLACEMENT_OPERATIONAL_PREFLIGHT'):'B00106_REPLACEMENT_ARCHIVE_READ_ONLY_RESULT',observedAt:archive.observedAt,
   ...operational,
   readOnly:true,observerTransportAuthenticated:true,archiveReadbackVerified:true,
   independentDbAuthenticated:true,scopePolicyVerified:true,databaseFenceVerified:true,
   oldWorkerExclusionVerified:false,archivedSessionsVerified:expanded,replacementAbsenceVerified:expanded&&!persisted,
   authorityAuthenticated:false,releaseDecision:'NO_GO',grantsReservation:false});
 }finally{
  try{if(begun)await client.query('ROLLBACK')}finally{await client.end()}
 }
 if(failed)deny('OBSERVER_CONNECTION_FAILED');
 return window?await window.finish(result):result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length===2)console.log(JSON.stringify(await readReplacementArchive()));
  else if(process.argv.length===3&&process.argv[2]==='--operational-preflight'){
   await readReplacementOperationalPreflight();
   // Host output contains no database digests, credentials or archive bytes.
   console.log('B00106_REPLACEMENT_OPERATIONAL_PREFLIGHT=PASS; read-only; NO_GO for execution');
  }else deny('NO_CALLER_INPUT');
 }catch{
  // Do not emit driver errors, credentials, raw rows or event payloads.
  console.error('B00106_REPLACEMENT_ARCHIVE_READBACK_NO_GO');process.exitCode=2;
 }
}

