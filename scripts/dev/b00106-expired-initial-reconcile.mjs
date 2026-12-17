// Existing-registry reconciliation. Fixture entrypoints stay disposable-only.
// The administrative entrypoint is a separately reviewed one-shot, never an
// HTTP/worker route. It cannot mint its root-custodied Owner decision or
// administrative origin receipt, and it never grants execution or ACK.
import {readAutomaticEvidence} from './b00106-automatic-archival-check.mjs';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {ACTUAL_SCOPE_SHA} from './b00106-expired-initial-admin-authority.mjs';
import {requireDeterministicReviewGates,buildDeterministicComparisonReport} from './b00106-deterministic-review-report.mjs';
import {canonicalJson,evidenceHash,B006_BATCH,B006_JOB,B006_WORKER,scopeFor,sealProof,b006Admission}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {B00106_PREDECESSOR_BRIDGE as PREDECESSOR,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}
 from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {SUCCESSOR_KEY,SUCCESSOR_PARENT_LOCK_SQL,SUCCESSOR_PARENT_FACTS_SQL,
 inspectSuccessorReservationIntent,inspectSuccessorInitialClaimBinding,inspectSuccessorParentFacts,
 requireConfirmedSuccessorLedgerFixture,requireDurableSuccessorConsentLive}
 from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {requireParentDatabaseFence,PARENT_GUARD_SQL,inspectParentDatabaseFenceResult} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {requireSuccessorObserverScope} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {inspectSuccessorNativePhase} from './b00106-successor-native-readback.mjs';
import {loadSuccessorRootPlan,readSuccessorRootProtectedFile,SUCCESSOR_ACTIVATION_ROOT as ROOT} from './b00106-successor-host-checkpoint.mjs';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {connectSuccessorRuntimeWriter,requireSuccessorRuntimeWriter} from '../../artifacts/api-server/src/lib/b00106-successor-db-client.mjs';
import {isB00106SuccessorLifecycleEnabled,successorReviewSettings} from '../../artifacts/api-server/src/lib/b00106-successor-runtime-gate.mjs';
import {readB00106RecoveryGithubReview,requireB00106RecoveryGithubReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {inspectExpiredInitialAdminAuthority,verifyExpiredInitialScopeBinding,requireExpiredInitialAdminOffGates} from './b00106-expired-initial-admin-authority.mjs';
import {verifyExpiredInitialReviewedSource} from './b00106-expired-initial-reviewed-source.mjs';
import {ARCHIVAL_POLICY_SHA,requireArchivalAdminGates,inspectArchivalAdminInputs,readArchivalReviewStatement} from './b00106-archival-admin-authority.mjs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const DENY=x=>{throw Error('B00106_EXPIRED_INITIAL_'+x)};
const one=q=>{if(q.rowCount!==1||q.rows?.length!==1)DENY('EXACT_ROW');return q.rows[0]};
const at=v=>{const n=new Date(v).getTime();if(!Number.isFinite(n))DENY('CLOCK');return n};
const iso=v=>new Date(at(v)).toISOString();
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const intentFields=['successorId','candidateSha','reviewEvidenceSha256','parentRowSha256','historySha256','oldFenceSha256','predecessorAcceptanceSha256','exclusionSha256','action','consentSha256','issueNonceSha256','issuedAt','confirmedAt','expiresAt'];
const admitted=new WeakMap();
const flags={fixtureOnly:true,independentOriginAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false};
export const RECONCILED_EVENT='B00106_INITIAL_FAILURE_RECONCILED';
export const ARCHIVAL_DISPOSITION_KIND='B00106_ARCHIVED_INITIAL_ADMIN_DISPOSITION';
const archivalPolicy=ARCHIVAL_POLICY_SHA;
const admittedArchivalAdmin=new WeakSet();
function archivalFixtureGate(){
 if(process.env.B00106_ARCHIVAL_DISPOSITION_FIXTURE!=='true')DENY('ARCHIVAL_DISPOSITION_DEFAULT_OFF');
}
const SENDER='cst-dev-successor-reconciler';
async function gate(c,reader){
 if(process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development'||
 process.env.NODE_TEST_CONTEXT!=='child-v8'||process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true'||
 process.env.B00106_INITIAL_RECONCILE_FIXTURE!=='true')DENY('DISPOSABLE_ONLY');
 const p=one(await c.query("SELECT current_database() AS db,current_setting('cst.b00106_successor_fixture',true) AS marker,(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS local,current_user::text AS actor,session_user::text AS login"));
 if(p.db!=='b00106_successor_registry_qa'||p.marker!=='DISPOSABLE_REGISTRY_ONLY'||p.local!==true||
 p.actor!==(reader?'ai_task_b00106_observer_dev':'postgres')||p.actor!==p.login)DENY('EXACT_FIXTURE_CLIENT');
}
async function lockHistoricalDependencies(c){
  const pred=one(await c.query("SELECT b.id::text AS id FROM public.autonomous_batch_jobs j JOIN public.autonomous_batches a ON a.id=j.batch_id JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key='B001-05' AND b.id=$2::uuid FOR SHARE OF j,b",[B006_BATCH,PREDECESSOR]));
  if(pred.id!==PREDECESSOR||one(await c.query(SUCCESSOR_PARENT_LOCK_SQL,[B006_BATCH,B006_JOB,PARENT])).id!==PARENT)DENY('PARENT_LOCK');
}
async function read(c,lock){
 if(lock)await lockHistoricalDependencies(c);
 await requireParentDatabaseFence(c);
 const parent=one(await c.query(SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,B006_JOB,PARENT])).facts;
 const job=one(await c.query("SELECT to_jsonb(j) AS row,encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS digest FROM ai_task_bridge.jobs j WHERE j.source='OPENCLAW' AND j.idempotency_key=$1"+(lock?' FOR UPDATE':''),[SUCCESSOR_KEY]));
 const j=job.row;
 const events=(await c.query("SELECT id::text,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 ORDER BY received_at,id LIMIT 4"+(lock?' FOR SHARE':''),[j.id])).rows.map(x=>({...x,received_at:iso(x.received_at)}));
 const predecessor=inspectB00106SuccessorPredecessor(one(await c.query(B00106_PREDECESSOR_SQL,[B006_BATCH,'B001-05',PREDECESSOR])).snapshot);
 const digests=one(await c.query("SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'[]'),'UTF8')),'hex') AS digest FROM (SELECT * FROM ai_task_bridge.job_events WHERE job_id=$1 ORDER BY received_at,id LIMIT 2) e",[j.id]));
 const now=one(await c.query('SELECT clock_timestamp() AS at')).at;
 return {j,events,parent,predecessor,dbJobSha256:job.digest,dbFirstTwoEventsSha256:digests.digest,observedAt:iso(now)};
}

// The archival writer's two snapshots preserve the existing locks and checks,
// while evaluating the same fixed read expressions in one PostgreSQL statement.
// Native paths retain the original sequential reader. No clock substitution,
// timeout relaxation, new SQL function, role grant or injected SQL.
const archivalSnapshotSql=lock=>`
WITH guard AS MATERIALIZED (${PARENT_GUARD_SQL}),
parent AS MATERIALIZED (${SUCCESSOR_PARENT_FACTS_SQL}),
predecessor AS MATERIALIZED (${B00106_PREDECESSOR_SQL.replace(/\$2\b/g,'$4').replace(/\$3\b/g,'$5')}),
child AS MATERIALIZED (
 SELECT j.id AS job_id,to_jsonb(j) AS row,
  encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS digest
 FROM ai_task_bridge.jobs j WHERE j.source='OPENCLAW' AND j.idempotency_key=$6
 ${lock?'FOR UPDATE OF j':''}
),
event_set AS MATERIALIZED (
 SELECT e.* FROM ai_task_bridge.job_events e JOIN child ON e.job_id=child.job_id
 ORDER BY e.received_at,e.id LIMIT 4 ${lock?'FOR SHARE OF e':''}
),
event_facts AS MATERIALIZED (
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'event_id',e.event_id,
  'kind',e.kind,'sender',e.sender,'payload',e.payload,'received_at',e.received_at)
  ORDER BY e.received_at,e.id),'[]'::jsonb) AS events,
 (SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(x) ORDER BY received_at,id)::text,'[]'),'UTF8')),'hex')
  FROM (SELECT * FROM event_set ORDER BY received_at,id LIMIT 2) x) AS digest
 FROM event_set e
)
SELECT to_jsonb(guard) AS guard,parent.facts AS parent_facts,predecessor.snapshot AS predecessor_snapshot,
 child.row AS job_row,child.digest AS job_digest,event_facts.events,event_facts.digest AS events_digest,
 clock_timestamp() AS at
FROM guard CROSS JOIN parent CROSS JOIN predecessor CROSS JOIN child CROSS JOIN event_facts`;
async function readArchivalSnapshot(c,lock){
 if(lock)await lockHistoricalDependencies(c);
 const s=one(await c.query(archivalSnapshotSql(lock),
  [B006_BATCH,B006_JOB,PARENT,'B001-05',PREDECESSOR,SUCCESSOR_KEY]));
 inspectParentDatabaseFenceResult({rowCount:1,rows:[s.guard]});
 if(!Array.isArray(s.events)||s.events.length>4)DENY('ARCHIVAL_SNAPSHOT_EVENTS');
 const events=s.events.map(x=>({...x,received_at:iso(x.received_at)}));
 return {j:s.job_row,events,parent:s.parent_facts,
  predecessor:inspectB00106SuccessorPredecessor(s.predecessor_snapshot),
  dbJobSha256:s.job_digest,dbFirstTwoEventsSha256:s.events_digest,observedAt:iso(s.at)};
}
function reservationPlan(reservation){
 return inspectSuccessorReservationIntent(Object.fromEntries(intentFields.map(k=>[k,reservation.payload[k]])),reservation.received_at);
}
function assess({j,events,parent,predecessor,observedAt},config,bundle,state){
 if(events.length!==2||j.status!=='RUNNING'||j.owner!==B006_WORKER||!j.lease_token||!j.lease_until||
 j.result_summary!==null||j.callback_id!==null||j.callback_received_at!==null||j.result_verified_at!==null||
 at(j.lease_until)>=at(observedAt))DENY('EXPIRED_TWO_EVENT_CLAIM_REQUIRED');
 const [reservation,claim]=events;
 const plan=reservationPlan(reservation);
 inspectSuccessorInitialClaimBinding(plan,reservation,claim);
 inspectSuccessorParentFacts(parent,plan);
 if(plan.identity.bridgeJobId!==j.id||plan.identity.externalId!==j.external_id||
 plan.identity.idempotencyKey!==undefined&&plan.identity.idempotencyKey!==j.idempotency_key||
 predecessor.acceptanceSha256!==plan.payload.predecessorAcceptanceSha256||
 claim.payload.candidateSha!==config.sourceCommit||plan.payload.candidateSha!==config.sourceCommit)DENY('REGISTRY_BINDING');
 if(!exact(state,['version','planHash','steps'])||state.version!==1||!hex(state.planHash)||
 !exact(state.steps,['reserve','claim-initial','handoff-initial','failure']))DENY('DURABLE_INTENT_REQUIRED');
 const {reserve,'claim-initial':claimed,'handoff-initial':handoff,failure}=state.steps;
 const task=claimed?.result?.task;
 if(reserve?.intent!==true||claimed?.intent!==true||handoff?.intent!==true||
 reserve.result?.receiptId!==reservation.id||reserve.result?.successorId!==j.id||
 reserve.result?.reservationSha256!==plan.reservationSha256||
 task?.id!==j.id||task.status!=='RUNNING'||task.owner!==j.owner||
 task.lease_token!==j.lease_token||at(task.lease_until)!==at(j.lease_until)||
 failure?.intent!==true||Object.hasOwn(failure,'result')||failure.error!=='B00106_SUCCESSOR_COORDINATOR_HTTP_409'||
 !hex(failure.inputHash))DENY('JOURNAL_BINDING');
 const a=inspectSuccessorNativePhase({bundle,phase:'initial',config,reservation:{parentBridgeId:PARENT,successorId:j.id,reservationSha256:plan.reservationSha256}});
 const {parsed,observed}=a,release=parsed.report.release,leaseFenceHash=evidenceHash(j.lease_token);
 if(!handoff.instruction||evidenceHash(handoff.instruction)!==handoff.inputHash||
 handoff.result?.instructionSha256!==a.filesSha256['initial-instruction.json']||
 evidenceHash(canonicalJson(handoff.instruction)+'\n')!==a.filesSha256['initial-instruction.json']||
 release.releaseHash!==handoff.instruction.release.releaseHash||
 release.leaseFenceHash!==leaseFenceHash||claim.payload.leaseFenceHash!==leaseFenceHash||
 at(release.leaseExpiresAt)!==at(j.lease_until))DENY('FENCE_OR_HANDOFF');
 const inputHash=evidenceHash({native:parsed.native,observation:observed.observation,leaseFenceHash});
 if(failure.inputHash!==evidenceHash({inputHash,bundleSha256:a.bundleSha256}))DENY('FAILURE_INTENT_HASH');
 const t=[reservation.received_at,claim.received_at,release.issuedAt,parsed.artifact.recordedAt,bundle.capturedAt,failure.requestedAt,j.lease_until,observedAt].map(at);
 if(t.some((v,i)=>i>0&&v<t[i-1])||!(t[5]<t[6]&&t[6]<t[7]))DENY('HISTORICAL_CHRONOLOGY');
 const fingerprint=evidenceHash({row:j,events,reservationSha256:plan.reservationSha256,
  parentRowSha256:parent.parentRowSha256,historySha256:parent.historySha256,oldFenceSha256:parent.oldFenceSha256,
  predecessorAcceptanceSha256:predecessor.acceptanceSha256,bundleSha256:a.bundleSha256,intentHash:failure.inputHash});
 return {fingerprint,successorId:j.id,claimReceiptId:claim.id,reservationReceiptId:reservation.id,
  reservationSha256:plan.reservationSha256,originalLeaseExpiresAt:iso(j.lease_until),leaseFenceHash,
  nativeRunId:parsed.native.runId,observedFailureExit:parsed.artifact.exitCode,bundleSha256:a.bundleSha256,
  inputHash,intentHash:failure.inputHash,failedRequestAt:iso(failure.requestedAt),failedRequestError:failure.error,
  capturedAt:iso(bundle.capturedAt),artifactRecordedAt:iso(parsed.artifact.recordedAt),observedAt:iso(observedAt)};
}
export async function observeExpiredInitialFixture({client,config,bundle,state}={}){
 await gate(client,true);
 let began=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');began=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  await requireSuccessorObserverScope(client);
  const snapshot=await read(client,false),data=assess(snapshot,config,bundle,state);
  await client.query('ROLLBACK');began=false;
  const proof=Object.freeze({kind:'B00106_EXPIRED_INITIAL_FIXTURE_READBACK',...data,...flags});
  admitted.set(proof,{client,config:structuredClone(config),bundle:structuredClone(bundle),state:structuredClone(state),dbJobSha256:snapshot.dbJobSha256,dbFirstTwoEventsSha256:snapshot.dbFirstTwoEventsSha256,originalJob:structuredClone(snapshot.j)});
  return proof;
 }finally{if(began)await client.query('ROLLBACK').catch(()=>{})}
}
export async function reconcileExpiredInitialFixture({client,proof}={}){
 await gate(client,false);
 const a=admitted.get(proof);
 if(!a||a.client===client)DENY('INDEPENDENT_FIXTURE_READBACK_REQUIRED');
 return commitReconciliation({client,a,proof,live:false});
}
// Candidate for separate policy review. Neither this method nor its receipt
// is live authority. It uses the same protected fixture registry transaction.
export async function reconcileArchivedInitialDispositionFixture({client,proof}={}){
 archivalFixtureGate();
 await gate(client,false);
 const a=admitted.get(proof);
 if(!a||a.client===client)DENY('INDEPENDENT_FIXTURE_READBACK_REQUIRED');
 return commitReconciliation({client,a,proof,live:false,archivalOnly:true});
}
// Not exported. Live callers must pass the internal root admission and the
// original V4 writer identity; fixtures cannot obtain that identity.
async function commitReconciliation({client,a,proof,live,archivalOnly=false}){
 // Separate root admission. The original DELL-origin path never admits
 // archival evidence, and fixture flags cannot authorize the live branch.
 if(archivalOnly){
  if(live){
   requireArchivalAdminGates(process.env,true);
   if(!admittedArchivalAdmin.has(a)||a.archivalProof!==proof)DENY('ARCHIVAL_ADMIN_ADMISSION_REQUIRED');
  }else archivalFixtureGate();
 }
 if(live){
  if(!archivalOnly)requireExpiredInitialAdminOffGates(process.env);
  requireSuccessorRuntimeWriter(client);
 }else await gate(client,false);
 let began=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');began=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const s=await (archivalOnly?readArchivalSnapshot:read)(client,true),current=assess(s,a.config,a.bundle,a.state);
  if(current.fingerprint!==proof.fingerprint||at(current.observedAt)<at(proof.observedAt)||
  at(current.observedAt)-at(proof.observedAt)>5000)DENY('CURRENT_FINGERPRINT_REQUIRED');
  if(archivalOnly&&(s.dbJobSha256!==a.dbJobSha256||s.dbFirstTwoEventsSha256!==a.dbFirstTwoEventsSha256))DENY('ARCHIVAL_FINGERPRINT_CHANGED');
  const plan=reservationPlan(s.events[0]);
  if(live){
   verifyExpiredInitialScopeBinding({authority:a.authority,snapshot:s,assessment:current});
   await requireDurableSuccessorConsentLive(client,plan,s.events[0],s.events[1]);
  }else await requireConfirmedSuccessorLedgerFixture(client,plan,{
   kind:'B00106_SUCCESSOR_CONSENT_READBACK_SOURCE_ONLY',manifestSha256:plan.payload.authorizationManifestSha256,
   successorId:s.j.id,exactLedgerBinding:true,confirmationRecordSha256:s.events[1].payload.confirmationRecordSha256});
  if(live){
   if(archivalOnly)requireArchivalAdminGates(process.env,true);
   else requireExpiredInitialAdminOffGates(process.env);
   await a.recheckFiles();
   a.recheckReview();
  }
  const recordedAt=iso(one(await client.query('SELECT clock_timestamp() AS at')).at);
  if(at(recordedAt)<at(proof.observedAt)||at(recordedAt)-at(proof.observedAt)>5000)DENY('CURRENT_FINGERPRINT_REQUIRED');
  if(live&&at(recordedAt)>=at(a.authority.approval.expiresAt))DENY('ADMIN_APPROVAL_EXPIRED');
  const id=randomUUID();
  // The fixture retains its historical receipt shape. The live administrative
  // record is deliberately distinct and is not an ordinary WORKER_FAILED.
  if(live && archivalOnly && a.authority.approval.version===2 &&
     at(recordedAt)>=a.evidenceReview.validUntil)DENY('AUTOMATIC_EVIDENCE_EXPIRED');
  const receipt=Object.freeze(archivalOnly?{
   kind:ARCHIVAL_DISPOSITION_KIND,
   policyProposalSha256:archivalPolicy,
   classification:'ADMINISTRATIVE_DISPOSITION_NOT_NATIVE_WORKER_RESULT',
   fingerprint:current.fingerprint,successorId:current.successorId,
   claimReceiptId:current.claimReceiptId,reservationReceiptId:current.reservationReceiptId,
   reservationSha256:current.reservationSha256,originalLeaseExpiresAt:current.originalLeaseExpiresAt,
   leaseFenceHash:current.leaseFenceHash,bundleSha256:current.bundleSha256,
   intentHash:current.intentHash,archivedArtifactExit:current.observedFailureExit,
   dbFirstTwoEventsSha256:s.dbFirstTwoEventsSha256,dbOriginalJobSha256:s.dbJobSha256,
   observedAt:current.observedAt,recordedAt,
   fixtureOnly:!live,nativeOriginAuthenticated:false,independentOriginAuthenticated:false,
   independentDbAuthenticated:live,scopedFixtureObserverReadback:!live,
   originalConsentVerified:true,ownerDecisionAuthorized:live,independentPolicyReviewAccepted:live,
   ...(live?{scopeSha256:a.authority.scopeSha256,administrativeApprovalSha256:a.authority.approvalSha256,
    reviewedSourceSha256:a.reviewSha256,independentEvidenceReviewSha256:a.evidenceReview.statementSha256,
    ...(a.authority.approval.version===2?{evidenceMode:'AUTOMATED_V3'}:{}),
    rootAdministrativeCustodyVerified:true}:{}),
   grantsClaim:false,grantsExecution:false,grantsAck:false,
   grantsResult:false,hold:true
  }:live?{kind:'B00106_EXPIRED_INITIAL_ADMIN_RECONCILIATION',...current,recordedAt,
   fixtureOnly:false,independentOriginAuthenticated:false,rootAdministrativeCustodyVerified:true,
   independentDbAuthenticated:true,originalConsentVerified:true,scopeSha256:a.authority.scopeSha256,
   administrativeApprovalSha256:a.authority.approvalSha256,administrativeOriginSha256:a.authority.originSha256,
   reviewedSourceSha256:a.reviewSha256,grantsClaim:false,grantsExecution:false,grantsAck:false}:
   {kind:'B00106_EXPIRED_INITIAL_FIXTURE_RECONCILIATION',...current,observedAt:recordedAt,recordedAt,...flags});
  let payload;
  if(archivalOnly)payload={receipt};
  else{
  const archive=inspectSuccessorNativePhase({bundle:a.bundle,phase:'initial',config:a.config,
   reservation:{parentBridgeId:PARENT,successorId:current.successorId,reservationSha256:current.reservationSha256}});
  const failureProof=sealProof('B00106_FAILURE_PROOF',{...scopeFor(current.successorId),...a.config,
   recordedAt,native:archive.parsed.native,report:archive.parsed.report,observation:archive.parsed.observation,
   normalClaimReceiptId:current.claimReceiptId,failureReceiptId:id,leaseFenceHash:current.leaseFenceHash,
   inputHash:current.inputHash,previousCheckpoint:null,fixtureOnly:!live,
   reconciliationReceiptSha256:evidenceHash(receipt)});
  payload={receipt,proof:failureProof};
  }
  const expectedPayloadHash=evidenceHash(payload);
  const e=one(await client.query('INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload,received_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,clock_timestamp()) RETURNING id::text AS id',[id,current.successorId,'b00106-initial-reconciled:'+current.claimReceiptId,RECONCILED_EVENT,SENDER,JSON.stringify(payload)]));
  const row=await client.query("UPDATE ai_task_bridge.jobs SET status='FAILED',result_summary=$2,updated_at=clock_timestamp() WHERE id=$1 AND status='RUNNING' AND lease_token=$3 AND lease_until=$4::timestamptz AND lease_until<clock_timestamp() AND result_summary IS NULL AND callback_id IS NULL AND callback_received_at IS NULL AND result_verified_at IS NULL RETURNING id::text AS id",[current.successorId,JSON.stringify({kind:receipt.kind,receiptId:id,fingerprint:current.fingerprint}),s.j.lease_token,s.j.lease_until]);
  if(e.id!==id||one(row).id!==current.successorId)DENY('ATOMIC_RECONCILIATION_REQUIRED');
  if(archivalOnly){
   // Verify the exact proposed delta before commit, as well as with the
   // independent observer afterward. A trigger or unrelated field change
   // must roll back, rather than leave a bad administrative event committed.
   const post=await readArchivalSnapshot(client,false),last=post.events[2];
   const originalJob={...s.j},updatedJob={...post.j};
   for(const k of ['status','result_summary','updated_at']){delete originalJob[k];delete updatedJob[k]}
   if(!same(originalJob,updatedJob)||post.events.length!==3||
    post.dbFirstTwoEventsSha256!==s.dbFirstTwoEventsSha256||last?.id!==id||
    last.kind!==RECONCILED_EVENT||last.sender!==SENDER||
    last.event_id!=='b00106-initial-reconciled:'+current.claimReceiptId||
    evidenceHash(last.payload)!==expectedPayloadHash||
    post.j.status!=='FAILED'||post.j.result_summary!==JSON.stringify({kind:receipt.kind,receiptId:id,fingerprint:current.fingerprint}))
    DENY('ARCHIVAL_PRECOMMIT_DELTA_CHANGED');
   inspectSuccessorParentFacts(post.parent,plan);
   if(post.predecessor.acceptanceSha256!==plan.payload.predecessorAcceptanceSha256)
    DENY('PREDECESSOR_CHANGED');
   if(at(post.observedAt)<at(recordedAt)||at(post.observedAt)-at(proof.observedAt)>5000||
    (live&&at(post.observedAt)>=at(a.authority.approval.expiresAt)))
    DENY('CURRENT_FINGERPRINT_REQUIRED');
  }
  if(live && archivalOnly && a.authority.approval.version===2){
   await a.recheckFiles();
   a.recheckReview();
   const finalClock=at(one(await client.query('SELECT clock_timestamp() AS at')).at);
   if(finalClock>=a.evidenceReview.validUntil || finalClock-at(proof.observedAt)>5000 ||
      finalClock<at(recordedAt))DENY('AUTOMATIC_EVIDENCE_EXPIRED');
  }
  await client.query('COMMIT');began=false;
  return Object.freeze({receiptId:id,status:'FAILED',...receipt,...((live||archivalOnly)?{expectedPayloadHash}:{})});
 }finally{if(began)await client.query('ROLLBACK').catch(()=>{})}
}
export async function readArchivedInitialDispositionFixture({client,proof,result}={}){
 archivalFixtureGate();
 await gate(client,true);
 const a=admitted.get(proof);
 if(!a||a.client!==client)DENY('ARCHIVAL_READBACK_REQUIRED');
 return readArchivalDisposition({client,a,proof,result,live:false});
}
async function readArchivalDisposition({client,a,proof,result,live}){
 if(live){
  requireArchivalAdminGates(process.env);
  if(!admittedArchivalAdmin.has(a)||a.archivalProof!==proof)DENY('ARCHIVAL_ADMIN_ADMISSION_REQUIRED');
 }
 if(result?.kind!==ARCHIVAL_DISPOSITION_KIND||
    result.policyProposalSha256!==archivalPolicy||!hex(result.expectedPayloadHash))
  DENY('ARCHIVAL_READBACK_REQUIRED');
 let began=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');began=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");await requireSuccessorObserverScope(client);
  const s=await read(client,false),e=s.events[2],r=e?.payload?.receipt;
  if(s.events.length!==3||!exact(e?.payload,['receipt'])||r?.kind!==ARCHIVAL_DISPOSITION_KIND||
   evidenceHash(e.payload)!==result.expectedPayloadHash||
   e.id!==result.receiptId||e.kind!==RECONCILED_EVENT||e.sender!==SENDER||
   e.event_id!=='b00106-initial-reconciled:'+proof.claimReceiptId||
   s.j.id!==proof.successorId||s.j.status!=='FAILED'||s.j.callback_id!==null||
   s.j.callback_received_at!==null||s.j.result_verified_at!==null||
   s.events[0].id!==proof.reservationReceiptId||s.events[1].id!==proof.claimReceiptId||
   s.dbFirstTwoEventsSha256!==r.dbFirstTwoEventsSha256||r.dbFirstTwoEventsSha256!==a.dbFirstTwoEventsSha256||r.dbOriginalJobSha256!==a.dbJobSha256||
   r.policyProposalSha256!==archivalPolicy||r.fingerprint!==proof.fingerprint||
   r.successorId!==proof.successorId||r.claimReceiptId!==proof.claimReceiptId||
   r.reservationReceiptId!==proof.reservationReceiptId||
   r.reservationSha256!==proof.reservationSha256||r.bundleSha256!==proof.bundleSha256||
   r.intentHash!==proof.intentHash||r.archivedArtifactExit!==65||
   r.leaseFenceHash!==proof.leaseFenceHash||r.originalLeaseExpiresAt!==proof.originalLeaseExpiresAt||
   evidenceHash(s.j.lease_token)!==proof.leaseFenceHash||iso(s.j.lease_until)!==proof.originalLeaseExpiresAt||
   at(r.recordedAt)<=at(proof.originalLeaseExpiresAt)||at(r.recordedAt)>at(e.received_at)||
   at(r.recordedAt)>at(s.observedAt)||
   r.classification!=='ADMINISTRATIVE_DISPOSITION_NOT_NATIVE_WORKER_RESULT'||
   ['nativeOriginAuthenticated','independentOriginAuthenticated','grantsClaim','grantsExecution','grantsAck','grantsResult'].some(k=>r[k]!==false)||
   ['independentDbAuthenticated','ownerDecisionAuthorized','independentPolicyReviewAccepted'].some(k=>r[k]!==live)||
   r.hold!==true||r.fixtureOnly!==!live||r.scopedFixtureObserverReadback!==!live||
   (live&&(r.scopeSha256!==a.authority.scopeSha256||r.administrativeApprovalSha256!==a.authority.approvalSha256||
    r.reviewedSourceSha256!==a.reviewSha256||r.independentEvidenceReviewSha256!==a.evidenceReview.statementSha256||
    r.rootAdministrativeCustodyVerified!==true))||
   s.j.result_summary!==JSON.stringify({kind:r.kind,receiptId:e.id,fingerprint:r.fingerprint}))
    DENY('ARCHIVAL_READBACK_CHANGED');
  const originalJob={...a.originalJob},readJob={...s.j};
  for(const k of ['status','result_summary','updated_at']){delete originalJob[k];delete readJob[k]}
  if(!same(originalJob,readJob))DENY('ARCHIVAL_UNRELATED_JOB_FIELDS_CHANGED');
  const plan=reservationPlan(s.events[0]);inspectSuccessorParentFacts(s.parent,plan);
  if(s.predecessor.acceptanceSha256!==plan.payload.predecessorAcceptanceSha256)DENY('PREDECESSOR_CHANGED');
  await client.query('ROLLBACK');began=false;
  return Object.freeze({kind:live?'B00106_ARCHIVAL_DISPOSITION_ADMIN_READBACK':'B00106_ARCHIVAL_DISPOSITION_FIXTURE_READBACK',receiptId:e.id,
   successorId:s.j.id,status:'FAILED',eventCount:3,originalEventsPreserved:true,originalLeasePreserved:true,
   fixtureOnly:!live,nativeOriginAuthenticated:false,independentDbAuthenticated:live,
   grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false,hold:true});
 }finally{if(began)await client.query('ROLLBACK').catch(()=>{})}
}
function parseRoot(bytes){
 const value=JSON.parse(bytes.toString('utf8'));
 if(!bytes.equals(Buffer.from(canonicalJson(value)+'\n')))DENY('ROOT_CANONICAL_FILE_REQUIRED');
 return value;
}
async function readAdminInputs(){
 requireExpiredInitialAdminOffGates(process.env);
 if(process.platform!=='linux'||process.geteuid?.()!==0||!isB00106SuccessorLifecycleEnabled())DENY('ORIGINAL_REVIEWED_RUNTIME_REQUIRED');
 const p=await loadSuccessorRootPlan(),config=b006Admission(process.env),original=successorReviewSettings();
 if(!config||!same(config,p.config)||original.candidateSha!==p.candidateSha||original.expectedMergeSha!==p.mergeSha)DENY('ORIGINAL_MANIFEST_CHANGED');
 const names=['reconciliation/scope.json','reconciliation/approval.json','reconciliation/origin.json',
 'reconciliation/source-manifest.json','plan.json','coordinator/state.json','receiver/'+p.successorId+'/initial.json'];
 const readFiles=()=>Promise.all(names.map(n=>readSuccessorRootProtectedFile(join(ROOT,n),4194304)));
 const files=await readFiles(),[scope,approval,origin,sourceManifest]=files.slice(0,4).map(parseRoot);
 const state=parseRoot(files[5]),bundle=parseRoot(files[6]);
 const authority=inspectExpiredInitialAdminAuthority({scope,approval,origin,sourceManifest,
  rootPlan:p,planFileSha256:evidenceHash(files[4]),journalFileSha256:evidenceHash(files[5]),
  archiveFileSha256:evidenceHash(files[6]),now:Date.now()});
 // No root authority file is produced by this program. Its presence is a
 // deliberate DBA/Owner administrative admission, not an OTP or a signature.
 await verifyExpiredInitialReviewedSource({sourceManifest,approval,sourceRoot:resolve(fileURLToPath(new URL('../..',import.meta.url)))});
 const newReviewOptions={prNumber:approval.reviewPr,candidateSha:approval.reviewHead,expectedMergeSha:approval.reviewMerge};
 const [oldReview,newReview]=await Promise.all([
  readB00106RecoveryGithubReview(original),readB00106RecoveryGithubReview(newReviewOptions)]);
 const recheckReview=()=>{requireB00106RecoveryGithubReview(oldReview,original);requireB00106RecoveryGithubReview(newReview,newReviewOptions)};
 recheckReview();
 const recheckFiles=async()=>{
  const again=await readFiles();
  if(again.some((b,i)=>!b.equals(files[i])))DENY('ROOT_AUTHORITY_OR_ARCHIVE_CHANGED');
 };
 return {config,bundle,state,authority,oldReviewSha256:evidenceHash(oldReview),reviewSha256:evidenceHash(newReview),recheckFiles,recheckReview};
}
// Archive-based admission is a different, non-executable administrative
// decision. All authority files must be placed by the authorized administrator;
// this program never writes or manufactures them.
async function readArchivalAdminInputs(){
 requireArchivalAdminGates(process.env);
 if(process.platform!=='linux'||process.geteuid?.()!==0||!isB00106SuccessorLifecycleEnabled())DENY('ORIGINAL_REVIEWED_RUNTIME_REQUIRED');
 const p=await loadSuccessorRootPlan(),config=b006Admission(process.env),original=successorReviewSettings();
 if(!config||!same(config,p.config)||original.candidateSha!==p.candidateSha||original.expectedMergeSha!==p.mergeSha)DENY('ORIGINAL_MANIFEST_CHANGED');
 const names=['archival-reconciliation/scope.json','archival-reconciliation/policy.json',
  'archival-reconciliation/approval.json','archival-reconciliation/source-manifest.json',
  'plan.json','coordinator/state.json','receiver/'+p.successorId+'/initial.json'];
 const readFiles=()=>Promise.all(names.map(n=>readSuccessorRootProtectedFile(join(ROOT,n),4194304)));
 const files=await readFiles(),[scope,proposal,approval,sourceManifest]=files.slice(0,4).map(parseRoot);
 const authority=inspectArchivalAdminInputs({scope,proposal,approval,sourceManifest,rootPlan:p,
  planFileSha256:evidenceHash(files[4]),journalFileSha256:evidenceHash(files[5]),archiveFileSha256:evidenceHash(files[6])});
 const state=parseRoot(files[5]),bundle=parseRoot(files[6]);
 await verifyExpiredInitialReviewedSource({sourceManifest,approval,sourceRoot:resolve(fileURLToPath(new URL('../..',import.meta.url)))});
 const newReviewOptions={prNumber:approval.reviewPr,candidateSha:approval.reviewHead,expectedMergeSha:approval.reviewMerge,
  reviewStatementSha256:approval.reviewStatementSha256,reviewWindowSha256:approval.reviewWindowSha256};
 const [oldReview,newReview]=await Promise.all([readB00106RecoveryGithubReview(original),readB00106RecoveryGithubReview(newReviewOptions)]);
 const automatic = approval.version === 2;
 const evidenceReview = automatic
  ? await readAutomaticEvidence(authority)
  : await readArchivalReviewStatement({authority,review:newReview});
 const recheckReview=()=>{requireB00106RecoveryGithubReview(oldReview,original);requireB00106RecoveryGithubReview(newReview,newReviewOptions)};
 recheckReview();
 const recheckFiles=async()=>{
  const again=await readFiles();
  if(again.some((b,i)=>!b.equals(files[i])))DENY('ROOT_AUTHORITY_OR_ARCHIVE_CHANGED');
  if(automatic && (await readAutomaticEvidence(authority)).statementSha256!==evidenceReview.statementSha256)
   DENY('AUTOMATIC_EVIDENCE_CHANGED');
 };
 const a={config,bundle,state,authority,oldReviewSha256:evidenceHash(oldReview),reviewSha256:evidenceHash(newReview),evidenceReview,recheckFiles,recheckReview};
 return a;
}
async function observeAdmin(a){
 const c=await connectAuthenticatedB00106ObserverClient();let began=false;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');began=true;
  await c.query("SET LOCAL TIME ZONE 'UTC'");await requireSuccessorObserverScope(c);
  if(admittedArchivalAdmin.has(a) && a.authority.approval.version===2){
   const role=one(await c.query(`SELECT rolvaliduntil > clock_timestamp()
    AND rolvaliduntil <= $1::timestamptz AS bounded FROM pg_roles
    WHERE rolname=current_user AND current_user=session_user`,[a.authority.approval.expiresAt]));
   if(role.bounded!==true)DENY('AUTOMATIC_OBSERVER_WINDOW_REQUIRED');
  }
  const s=await read(c,false),assessment=assess(s,a.config,a.bundle,a.state);
  verifyExpiredInitialScopeBinding({authority:a.authority,snapshot:s,assessment});
  if(s.events[0].payload.reviewEvidenceSha256!==a.oldReviewSha256)DENY('ORIGINAL_REVIEW_CHANGED');
  await c.query('ROLLBACK');began=false;
  const proof=Object.freeze(assessment);
  if(admittedArchivalAdmin.has(a)){
   a.archivalProof=proof;a.dbJobSha256=s.dbJobSha256;
   a.dbFirstTwoEventsSha256=s.dbFirstTwoEventsSha256;a.originalJob=structuredClone(s.j);
  }
  return proof;
 }finally{if(began)await c.query('ROLLBACK').catch(()=>{});await c.end()}
}
// Compare the complete committed payload with the writer's in-memory digest.
// Read one extra row so a fourth event cannot hide behind the expected three.
export function requireExactAdminAppend(events,result){
 if(events.length!==3||events[2]?.id!==result.receiptId||!hex(result.expectedPayloadHash)||
    !exact(events[2]?.payload,['receipt','proof'])||
    evidenceHash(events[2].payload)!==result.expectedPayloadHash)
  DENY('ADMIN_APPEND_READBACK_CHANGED');
}
async function independentAdministrativeReadback(a,result){
 const c=await connectAuthenticatedB00106ObserverClient();let began=false;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');began=true;
  await c.query("SET LOCAL TIME ZONE 'UTC'");await requireSuccessorObserverScope(c);
  const s=await read(c,false),e=s.events[2],scope=a.authority.scope;
  requireExactAdminAppend(s.events,result);
  if(s.j.id!==scope.successorId||s.j.status!=='FAILED'||s.events.length!==3||
    s.dbFirstTwoEventsSha256!==scope.expectedEventsSha256||e?.id!==result.receiptId||
    e.kind!==RECONCILED_EVENT||e.sender!==SENDER||e.event_id!=='b00106-initial-reconciled:'+scope.originalClaimId||
    e.payload?.receipt?.scopeSha256!==a.authority.scopeSha256||e.payload.receipt.fingerprint!==result.fingerprint||
    e.payload.proof?.reconciliationReceiptSha256!==evidenceHash(e.payload.receipt)||
    evidenceHash(s.j.lease_token)!==scope.oldLeaseFenceSha256||iso(s.j.lease_until)!==scope.oldLeaseExpiresAt||
    s.j.callback_id!==null||s.j.callback_received_at!==null||s.j.result_verified_at!==null||
    s.j.result_summary!==JSON.stringify({kind:result.kind,receiptId:result.receiptId,fingerprint:result.fingerprint}))DENY('INDEPENDENT_READBACK_REQUIRED');
  const plan=reservationPlan(s.events[0]);inspectSuccessorParentFacts(s.parent,plan);
  if(s.predecessor.acceptanceSha256!==plan.payload.predecessorAcceptanceSha256)DENY('PREDECESSOR_CHANGED');
  await c.query('ROLLBACK');began=false;
  return {receiptId:e.id,successorId:s.j.id,status:'FAILED',eventCount:3,dbObservedAt:s.observedAt,
   independentDbAuthenticated:true,originalEventsPreserved:true,originalLeasePreserved:true,
   grantsClaim:false,grantsExecution:false,grantsAck:false,hold:true};
 }finally{if(began)await c.query('ROLLBACK').catch(()=>{});await c.end()}
}
// The only actual writer path is an explicit administrative one-shot. No
// caller-selected target, arbitrary SQL, injected client, or fixture proof.
// Normal lifecycle/receiver remains fail closed on the new administrative
// event until a separately reviewed and approved consumer is available.
export async function runExpiredInitialAdmin(mode){
 if(!['preflight','apply'].includes(mode))DENY('EXACT_ADMIN_MODE_REQUIRED');
 requireExpiredInitialAdminOffGates(process.env);
 if(mode==='apply'&&process.env.B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED!=='true')DENY('ADMIN_APPLY_DEFAULT_OFF');
 const a=await readAdminInputs();
 if(mode==='preflight'){
  const proof=await observeAdmin(a);
  return {kind:'B00106_EXPIRED_INITIAL_ADMIN_PREFLIGHT',scopeSha256:a.authority.scopeSha256,
   fingerprint:proof.fingerprint,dbObservedAt:proof.observedAt,independentDbAuthenticated:true,
   administrativeRootCustodyOnly:true,grantsClaim:false,grantsExecution:false,grantsAck:false,hold:true};
 }
 let c,result;
 try{
  // Establish the existing exact V4 writer before the short-lived observer
  // snapshot. The writer's existing direct TLS and build gates are unchanged.
  c=await connectSuccessorRuntimeWriter();
  const proof=await observeAdmin(a);
  result=await commitReconciliation({client:c,a,proof,live:true});
 }finally{if(c)await c.end()}
 // If this readback fails, never repeat apply or reset the old claim.
 return independentAdministrativeReadback(a,result);
}
// Explicit separate mode, never selected by the original admin entrypoint.
// No native failure proof or continuation permission is produced by apply.
export async function runArchivedInitialAdmin(mode){
 if(!['check-authority','preflight','apply'].includes(mode))DENY('EXACT_ARCHIVAL_ADMIN_MODE_REQUIRED');
 requireArchivalAdminGates(process.env,mode==='apply');
 const a=await readArchivalAdminInputs();
 if(mode==='check-authority'){
  await a.recheckFiles();
  a.recheckReview();
  if(Date.now()>=at(a.authority.approval.expiresAt))DENY('ADMIN_APPROVAL_EXPIRED');
  return Object.freeze({
   kind:'B00106_ARCHIVAL_AUTHORITY_CHECK', decision:'HOLD',
   scopeSha256:a.authority.scopeSha256, policySha256:a.authority.policySha256,
   databaseChecked:false, independentDbAuthenticated:false, nativeOriginAuthenticated:false,
   liveApplyAuthorized:false, grantsClaim:false, grantsExecution:false, grantsAck:false, grantsResult:false
  });
 }
 admittedArchivalAdmin.add(a);
 if(mode==='preflight'){
  const proof=await observeAdmin(a);
  return {kind:'B00106_ARCHIVAL_ADMIN_PREFLIGHT',scopeSha256:a.authority.scopeSha256,
   policySha256:a.authority.policySha256,fingerprint:proof.fingerprint,dbObservedAt:proof.observedAt,
   nativeOriginAuthenticated:false,independentDbAuthenticated:true,
   grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false,hold:true};
 }
 let c,result,proof;
 try{
  c=await connectSuccessorRuntimeWriter();
  proof=await observeAdmin(a);
  result=await commitReconciliation({client:c,a,proof,live:true,archivalOnly:true});
 }finally{if(c)await c.end()}
 // If commit/readback is uncertain, stop. Never repeat the write.
 const observer=await connectAuthenticatedB00106ObserverClient();
 try{return await readArchivalDisposition({client:observer,a,proof,result,live:true})}
 finally{await observer.end()}
}
// Separate report-only entrypoint: reuses the exact existing observer and
// assessment. No writer, admitted authority, signature, or database mutation.
export const runDeterministicArchivalReview = () => collectReadOnlyComparison(false);
export const runAutomatedArchivalReview = () => collectReadOnlyComparison(true);
async function collectReadOnlyComparison(automated){
 requireDeterministicReviewGates(process.env);
 if(process.platform!=='linux'||process.geteuid?.()!==0)DENY('DETERMINISTIC_REVIEW_ROOT_CUSTODY_REQUIRED');
 const sourceRoot=resolve(fileURLToPath(new URL('../..',import.meta.url)));
 const git=args=>execFileSync('/usr/bin/git',args,{cwd:sourceRoot,timeout:5000,maxBuffer:1048576,
  stdio:['ignore','pipe','ignore'],env:{PATH:'/usr/bin:/bin',HOME:'/nonexistent',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0'}}).toString().trim();
 const sourceCommit=git(['rev-parse','HEAD']);
 if(!/^[a-f0-9]{40}$/.test(sourceCommit)||git(['status','--porcelain=v1','--untracked-files=all'])!=='')
  DENY('DETERMINISTIC_REVIEW_CLEAN_SOURCE_REQUIRED');
 const scope=JSON.parse(readFileSync(new URL('../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url),'utf8'));
 if(evidenceHash(scope)!==ACTUAL_SCOPE_SHA)DENY('DETERMINISTIC_REVIEW_SCOPE_CHANGED');
 // The automated route has no caller-supplied target, report or client.
 const examiner=automated
  ? await (await import('./b00106-automated-review.mjs')).openAutomatedReview(scope)
  : null;
 const plan=await loadSuccessorRootPlan();
 if(plan.successorId!==scope.successorId||plan.candidateSha!==scope.originalCandidateSha||
 plan.mergeSha!==scope.originalMergeSha||plan.configSha256!==scope.originalConfigSha256||
 plan.exclusionSha256!==scope.originalExclusionSha256)DENY('DETERMINISTIC_REVIEW_PLAN_CHANGED');
 const names=['plan.json','coordinator/state.json','receiver/'+scope.successorId+'/initial.json'];
 const load=()=>Promise.all(names.map(n=>readSuccessorRootProtectedFile(join(ROOT,n),4194304)));
 const before=await load();
 const [planFileSha256,journalFileSha256,archiveFileSha256]=before.map(b=>evidenceHash(b));
 if(planFileSha256!==scope.protectedPlanFileSha256||journalFileSha256!==scope.coordinatorJournalFileSha256||
 archiveFileSha256!==scope.initialArchiveFileSha256)DENY('DETERMINISTIC_REVIEW_ARCHIVE_CHANGED');
 const state=parseRoot(before[1]),bundle=parseRoot(before[2]);
 if(!same(bundle.filesSha256,scope.initialFilesSha256))DENY('DETERMINISTIC_REVIEW_EIGHT_FILES_CHANGED');
 const client=await connectAuthenticatedB00106ObserverClient();
 let began=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');began=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const scopeProof=await requireSuccessorObserverScope(client);
  if(scopeProof.scopePolicyVerified!==true||scopeProof.readOnly!==true||scopeProof.grantsExecution!==false)
   DENY('DETERMINISTIC_REVIEW_OBSERVER_SCOPE_REQUIRED');
  if(examiner)await examiner.requireObserverWindow(client);
  const snapshot=await read(client,false),assessment=assess(snapshot,plan.config,bundle,state);
  let ledger;
  if(examiner){
   // Check the pinned job and original two events before contacting the
   // separate V4 reader. An event digest alone is insufficient.
   buildDeterministicComparisonReport({scope,snapshot,assessment,sourceCommit,planFileSha256,journalFileSha256,archiveFileSha256});
   ledger=await examiner.compare({snapshot,sourceCommit});
  }
  const after=await load();
  if(after.some((b,i)=>!b.equals(before[i])))DENY('DETERMINISTIC_REVIEW_ARCHIVE_CHANGED');
  const comparison=buildDeterministicComparisonReport({scope,snapshot,assessment,sourceCommit,planFileSha256,journalFileSha256,archiveFileSha256});
  await client.query('ROLLBACK');began=false;
  if(examiner)return await examiner.finish(comparison,ledger);
  // Authentication here is of the existing DB observer, not of bizportal
  // or a separately enrolled examiner. No signature or live trust is minted.
  return Object.freeze({...comparison,observerTransportAuthenticated:true,scopePolicyVerified:true,
   databaseFenceVerified:true,readOnly:true,independentExaminerAuthenticated:false,decision:'HOLD'});
 }finally{if(began)await client.query('ROLLBACK').catch(()=>{});await client.end()}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==3)DENY('EXACT_ADMIN_MODE_REQUIRED');
  const mode=process.argv[2];
  const result=mode==='archival-check-authority'?await runArchivedInitialAdmin('check-authority'):
   mode==='automated-review'?await runAutomatedArchivalReview():
   mode==='deterministic-review'?await runDeterministicArchivalReview():mode==='archival-preflight'?await runArchivedInitialAdmin('preflight'):
   mode==='archival-apply'?await runArchivedInitialAdmin('apply'):await runExpiredInitialAdmin(mode);
  console.log(canonicalJson(result));
 }catch(e){console.error(/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_EXPIRED_INITIAL_ADMIN_RECONCILE_REQUIRED');process.exitCode=2}
}
