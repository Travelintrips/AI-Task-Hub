import {rejectSpentContinuation} from './b00106-generation3-spent-recovery.mjs';
// Dedicated B001-06 successor lifecycle using the existing registry and
// normal-worker native validators. Historical parent is never a mutable
// operation. The complete runtime remains behind the reviewed DEV release
// hold; fixtures must prove actual transaction behavior without live IO.
import {randomUUID} from 'node:crypto';
import {B006_BATCH,B006_JOB,B006_WORKER,scopeFor,evidenceHash,canonicalJson,
 parseInitialFailure,parseSolver,parseExecution,phaseChronology,sealProof,findProof,functionalSummary}
 from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from './b00106-noeffect-reclaim.mjs';
import {B00106_PREDECESSOR_BRIDGE as PREDECESSOR,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}
 from './b00106-successor-predecessor.mjs';
import {SUCCESSOR_KEY,SUCCESSOR_EVENT_ID,SUCCESSOR_EVENT_KIND,SUCCESSOR_PARENT_LOCK_SQL,SUCCESSOR_PARENT_FACTS_SQL,
 successorIdentity,inspectSuccessorParentFacts,inspectSuccessorReservationIntent,requireConfirmedSuccessorLedgerFixture,
 requireConfirmedSuccessorLedgerLive,requireDurableSuccessorConsentLive,successorAuthorizationManifest,inspectSuccessorInitialClaimBinding,
 requireConfirmedReplacementLedgerFixture,inspectReplacementInitialClaimBindingFixture,inspectReplacementInitialClaimBinding,
 requireDurableReplacementRefreshConsentLive}
 from './b00106-successor-reservation.mjs';
import {requireParentDatabaseFence} from './b00106-parent-database-fence.mjs';
import {replacementIdentity,REPLACEMENT_ACTION,REPLACEMENT_ARCHIVED_ID} from './b00106-replacement-generation.mjs';
import {requireSuccessorObserverScope,requireReplacementLifecycleObserverScopeFixture,requireReplacementAckObserverScope} from './b00106-successor-observer-scope.mjs';
import {requireSuccessorRuntimeWriter} from './b00106-successor-db-client.mjs';
import {requireGeneration3FixturePlan,requireGeneration3FixtureLedger,inspectGeneration3InitialClaim,requireGeneration3Window} from './b00106-generation3-lifecycle-binding.mjs';
import {requireGeneration3ObserverScope} from './b00106-successor-observer-scope.mjs';
import {inspectGeneration3LifecyclePlan} from './b00106-generation3-lifecycle-binding.mjs';
import {G3_CONSUMED_LEDGER_SQL,inspectGeneration3ConsumedLedger,readGeneration3ConsumptionInTransaction} from './b00106-generation3-consumed-ledger.mjs';
import {isGeneration3RuntimeEnabled,generation3NativeConfig,generation3RootObserverConfigured} from './b00106-generation3-runtime-gate.mjs';
import {inspectGeneration3ContinuationHistory} from './b00106-generation3-continuation-history.mjs';
import {generation3ContinuationReviewSettings} from './b00106-generation3-continuation-review.mjs';
import {assertGeneration3ContinuationLockedAdmission,requireContinuationRenewalLeaseWindow} from './b00106-generation3-continuation-admission.mjs';
import {requireGeneration3RuntimeWriter} from './b00106-generation3-runtime-db.mjs';
import {readB00106Generation3OperationalCheckpoint,requireB00106Generation3OperationalCheckpoint,readAdmittedGeneration3Renewal,requireB00106Generation3ReceiverProof,readB00106Generation3ContinuationPair,assertGeneration3PairBinding,requireB00106Generation3ContinuationAdmission} from './b00106-successor-checkpoint-client.mjs';
import {requireCurrentSuccessorAuthorization,requireB00106SuccessorReceiverProof,requireCurrentReplacementStateAuthorization,requireB00106ReplacementReceiverProof} from './b00106-successor-checkpoint-client.mjs';
import {isB00106SuccessorLifecycleEnabled,isB00106SuccessorExecutionEnabled,isB00106ReplacementLiveEnabled} from './b00106-successor-runtime-gate.mjs';
const DENY=code=>{throw Error('B00106_SUCCESSOR_LIFECYCLE_'+code)};
const exact=(o,fields)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===fields.slice().sort().join('|');
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const stamp=v=>{const n=new Date(v).getTime();if(!Number.isFinite(n))DENY('CLOCK_INVALID');return n};
const one=q=>{if(q.rowCount!==1||q.rows?.length!==1)DENY('EXACT_ROW_REQUIRED');return q.rows[0]};
const FIXTURE_DB='b00106_successor_registry_qa';
const parentArgs=[B006_BATCH,B006_JOB,PARENT],predArgs=[B006_BATCH,'B001-05',PREDECESSOR];
const predecessorLock=`SELECT b.id::text AS id FROM public.autonomous_batch_jobs j
 JOIN public.autonomous_batches a ON a.id=j.batch_id JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
 WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key=$2 AND b.id=$3::uuid FOR SHARE OF j,b`;
const eventSequence=[SUCCESSOR_EVENT_KIND,'JOB_CLAIMED','WORKER_FAILED','JOB_CLAIMED','B00106_SUCCESSOR_SOLUTION','RESULT_RECORDED','CALLBACK_ACK','B00106_SUCCESSOR_ACCEPTED'];
const OWNER='cst-dev-successor-owner',RECEIVER='cst-dev-successor-receiver';
const RECONCILED_FIXTURE_EVENT='B00106_INITIAL_FAILURE_RECONCILED';
const RECONCILED_FIXTURE_SENDER='cst-dev-successor-reconciler';
const G3_NOEFFECT='B00106_G3_INITIAL_NO_EFFECT_DISPOSITION';
function requireNoEffectFixture(plan){
 requireGeneration3FixturePlan(plan);
 if(process.env.B00106_G3_NATIVE_NOEFFECT_FIXTURE!=='true')DENY('G3_NOEFFECT_FIXTURE_DEFAULT_OFF');
}
function checkNoEffectReceipt(r,plan,old,at){
 if(!exact(r,['kind','fixtureOnly','independentOriginAuthenticated','successorId','reservationSha256','reservationReceiptId','oldClaimReceiptId','oldLeaseFenceHash','oldLeaseExpiresAt','nativeRunId','nativeCaptureSha256','commandExecuted','qaArtifactAbsent','sourceCommit','grantsClaim','grantsExecution','grantsAck'])||
 r.kind!=='B00106_G3_NOEFFECT_SYNTHETIC_RECEIPT'||r.fixtureOnly!==true||r.independentOriginAuthenticated!==false||
 r.successorId!==plan.identity.bridgeJobId||r.reservationReceiptId!==plan.receiptId||r.reservationSha256!==plan.reservationSha256||
 r.oldClaimReceiptId!==old.id||r.oldLeaseFenceHash!==old.payload.leaseFenceHash||r.sourceCommit!==plan.payload.candidateSha||
 r.commandExecuted!==false||r.qaArtifactAbsent!==true||r.grantsClaim!==false||r.grantsExecution!==false||r.grantsAck!==false||
 !/^[a-f0-9]{64}$/.test(r.nativeCaptureSha256??'')||!/^[a-f0-9-]{36}$/.test(r.nativeRunId??'')||
 stamp(r.oldLeaseExpiresAt)>=stamp(at)||stamp(r.oldLeaseExpiresAt)<stamp(old.received_at))DENY('G3_NOEFFECT_RECEIPT');
}
function projectNoEffectFixtureHistory(raw,plan){
 requireNoEffectFixture(plan);
 const [reservation,old,disposition,next]=raw;
 if(raw.length<4||raw.length>10||disposition?.kind!==G3_NOEFFECT||
 disposition.sender!==RECONCILED_FIXTURE_SENDER||disposition.event_id!=='b00106-g3-noeffect:'+old.id||
 !exact(disposition.payload,['receipt','receiptSha256'])||evidenceHash(disposition.payload.receipt)!==disposition.payload.receiptSha256||
 next?.kind!=='JOB_CLAIMED'||next.sender!==B006_WORKER||
 next.payload?.noEffectDispositionId!==disposition.id||next.payload?.noEffectReceiptSha256!==disposition.payload.receiptSha256||
 next.payload?.leaseFenceHash===old.payload.leaseFenceHash||next.event_id===old.event_id||next.id===old.id||
 stamp(next.received_at)<stamp(disposition.received_at))DENY('G3_NOEFFECT_HISTORY');
 checkNoEffectReceipt(disposition.payload.receipt,plan,old,disposition.received_at);
 inspectGeneration3InitialClaim(plan,reservation,old);
 inspectGeneration3InitialClaim(plan,reservation,next);
 if(raw.some((e,n)=>n>0&&stamp(e.received_at)<stamp(raw[n-1].received_at)))DENY('G3_NOEFFECT_HISTORY');
 // Existing actual failure/solution/ACK validators see the continuation claim,
 // never the original consumed claim. The original bytes and disposition remain.
 return [reservation,next,...raw.slice(4)];
}

const intentFields=['successorId','candidateSha','reviewEvidenceSha256','parentRowSha256','historySha256','oldFenceSha256','predecessorAcceptanceSha256','exclusionSha256','action','consentSha256','issueNonceSha256','issuedAt','confirmedAt','expiresAt'];
function configCheck(config,p){
 if(!exact(config,['releaseId','sourceCommit','provider','model','node'])||
 config.sourceCommit!==p.candidateSha||config.provider!=='openai'||typeof config.releaseId!=='string'||
 !/^[A-Za-z0-9._:-]{1,120}$/.test(config.releaseId)||typeof config.model!=='string'||
 !/^[A-Za-z0-9._:-]{1,100}$/.test(config.model)||/codex/i.test(config.model)||
 typeof config.node!=='string'||! /^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(config.node))
 DENY('REVIEWED_CONFIGURATION_REQUIRED');
}
// Fixture compatibility is deliberately not available to the live lifecycle
// or default receiver. The append is not a WORKER_FAILED event.
function verifyReconciledFixtureFailure(j,events,plan,f,q){
 const e=events[2],c=events[1],r=e.payload.receipt;
 if(!exact(e.payload,['receipt','proof'])||
  !exact(r,['kind','fingerprint','successorId','claimReceiptId','reservationReceiptId','reservationSha256',
   'originalLeaseExpiresAt','leaseFenceHash','nativeRunId','observedFailureExit','bundleSha256','inputHash',
   'intentHash','failedRequestAt','failedRequestError','capturedAt','artifactRecordedAt','observedAt','recordedAt',
   'fixtureOnly','independentOriginAuthenticated','grantsClaim','grantsExecution','grantsAck'])||
  r.kind!=='B00106_EXPIRED_INITIAL_FIXTURE_RECONCILIATION'||r.fixtureOnly!==true||
  r.independentOriginAuthenticated!==false||r.grantsClaim!==false||r.grantsExecution!==false||r.grantsAck!==false||
  f.fixtureOnly!==true||f.reconciliationReceiptSha256!==evidenceHash(r)||
  e.sender!==RECONCILED_FIXTURE_SENDER||e.event_id!=='b00106-initial-reconciled:'+c.id||
  r.successorId!==j.id||r.claimReceiptId!==c.id||r.reservationReceiptId!==events[0].id||
  r.reservationSha256!==plan.reservationSha256||r.nativeRunId!==q.native.runId||r.observedFailureExit!==65||
  r.leaseFenceHash!==f.leaseFenceHash||r.inputHash!==f.inputHash||
  r.originalLeaseExpiresAt!==q.report.release.leaseExpiresAt||r.artifactRecordedAt!==q.artifact.recordedAt||
  r.failedRequestError!=='B00106_SUCCESSOR_COORDINATOR_HTTP_409'||
  [r.fingerprint,r.bundleSha256,r.inputHash,r.intentHash].some(v=>!/^[a-f0-9]{64}$/.test(v??''))||
  r.inputHash!==evidenceHash({native:q.native,observation:q.observation,leaseFenceHash:f.leaseFenceHash})||
  r.intentHash!==evidenceHash({inputHash:r.inputHash,bundleSha256:r.bundleSha256})||
  r.observedAt!==r.recordedAt||r.recordedAt!==f.recordedAt||
  stamp(r.recordedAt)>stamp(e.received_at)||stamp(r.originalLeaseExpiresAt)>=stamp(r.recordedAt))
  DENY('RECONCILED_FIXTURE_PROOF_CHANGED');
 const times=[events[0].received_at,c.received_at,q.report.release.issuedAt,r.artifactRecordedAt,r.capturedAt,r.failedRequestAt,r.originalLeaseExpiresAt,r.recordedAt,e.received_at].map(stamp);
 if(times.some((v,i)=>i>0&&v<times[i-1])||times[5]>=times[6])DENY('RECONCILED_FIXTURE_CHRONOLOGY');
 if(events.length===3&&(evidenceHash(j.lease_token)!==r.leaseFenceHash||stamp(j.lease_until)!==stamp(r.originalLeaseExpiresAt)||
   j.result_summary!==JSON.stringify({kind:r.kind,receiptId:e.id,fingerprint:r.fingerprint})))
  DENY('RECONCILED_FIXTURE_STATE_CHANGED');
}
function historyProofs(j,events,config,plan,reconciledFixture){
 const s=scopeFor(j.id),p={};
 if(events.length>=3){
  p.failure=findProof([JSON.stringify(events[2].payload.proof)],'B00106_FAILURE_PROOF',s,config);
  const q=parseInitialFailure({workerRun:p.failure.native,observation:p.failure.observation},s,config);
  if(!same(q.report,p.failure.report)||p.failure.failureReceiptId!==events[2].id||
     p.failure.normalClaimReceiptId!==events[1].id||p.failure.leaseFenceHash!==events[1].payload.leaseFenceHash||
     p.failure.report.release.leaseFenceHash!==p.failure.leaseFenceHash)DENY('FAILURE_CHAIN_CHANGED');
  if(reconciledFixture)verifyReconciledFixtureFailure(j,events,plan,p.failure,q);
  else if(Object.hasOwn(p.failure,'reconciliationReceiptSha256')||p.failure.fixtureOnly===true)DENY('FIXTURE_FAILURE_DENIED');
 }
 if(events.length>=5){
  p.solution=findProof([JSON.stringify(events[4].payload.proof)],'B00106_SOLUTION_PROOF',s,config);
  const q=parseSolver({workerRun:p.solution.native,observation:{solutionBytes:p.solution.solutionBytes}},s,config,p.failure);
  if(q.solutionHash!==p.solution.solutionHash||!same(q.solution,p.solution.solution)||
     p.solution.failureProofHash!==p.failure.proofHash||p.solution.claimReceiptId!==events[3].id||
     p.solution.leaseFenceHash!==events[3].payload.leaseFenceHash)DENY('SOLUTION_CHAIN_CHANGED');
 }
 if(events.length>=6){
  p.execution=findProof([JSON.stringify(events[5].payload.proof)],'B00106_EXECUTION_PROOF',s,config);
  const q=parseExecution({workerRun:p.execution.native,observation:p.execution.observation},s,config,p.failure,p.solution);
  if(p.execution.resultReceiptId!==events[5].id||p.execution.claimReceiptId!==events[3].id||
     p.execution.failureProofHash!==p.failure.proofHash||p.execution.solutionProofHash!==p.solution.proofHash||
     p.execution.summary!==functionalSummary(q,p.failure,p.solution)||j.result_summary!==p.execution.summary)
   DENY('RESULT_CHAIN_CHANGED');
 }
 return p;
}
function replacementGate(plan){
 fixtureGate();
 if(plan?.identity?.generation===3)return requireGeneration3FixturePlan(plan);
 if(process.env.APP_ENV!=='development'||process.env.B00106_REPLACEMENT_E2E_FIXTURE!=='true'||
  !plan||!same(plan.identity,replacementIdentity())||plan.payload?.action!==REPLACEMENT_ACTION||
  plan.payload.scope!=='CST-DEV-B00106-REPLACEMENT'||plan.sourceOnly!==true||plan.grantsReservation!==false||
  plan.authorityAuthenticated!==false||plan.reservationSha256!==evidenceHash(plan.payload))DENY('REPLACEMENT_FIXTURE_DEFAULT_OFF');
}
function rootReplacementReadGate(plan){
 if(process.platform!=='linux'||process.geteuid?.()!==0||process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||
  process.env.NODE_TEST_CONTEXT!==undefined||Object.keys(process.env).some(k=>k.startsWith('B00106_')&&k.includes('FIXTURE'))||
  process.env.B00106_REPLACEMENT_RUNTIME_ENABLED!=='true'||process.env.B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED!=='true'||
  !plan||!same(plan.identity,replacementIdentity())||plan.payload?.action!==REPLACEMENT_ACTION||
  !(plan.payload.version===1&&plan.payload.scope==='CST-DEV-B00106-REPLACEMENT'||
    plan.payload.version===2&&plan.payload.scope==='CST-DEV-B00106-REPLACEMENT-REFRESH'&&plan.refreshConsumption?.independentReadback===true)||
  plan.reservationSha256!==evidenceHash(plan.payload)||
  !/^[0-9a-f-]{36}$/.test(plan.receiptId??'')||
  ['grantsReservation','grantsClaim','grantsExecution','grantsAck'].some(k=>plan[k]!==false))DENY('REPLACEMENT_ROOT_READ_DEFAULT_OFF');
}
const initialBinding=(plan,reservation,claim,replacement,rootReadOnly=false)=>replacement?.identity?.generation===3?inspectGeneration3InitialClaim(plan,reservation,claim):replacement?
 (rootReadOnly?inspectReplacementInitialClaimBinding:inspectReplacementInitialClaimBindingFixture)(plan,reservation,claim):inspectSuccessorInitialClaimBinding(plan,reservation,claim);
async function requireArchivedFixtureUnchanged(c,plan,lock){
 const archiveId=plan.identity.generation===3?plan.identity.archivedSuccessorId:REPLACEMENT_ARCHIVED_ID;
 const q=one(await c.query(`SELECT status,callback_id IS NULL AND callback_received_at IS NULL AND result_verified_at IS NULL AS no_result,
  encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS digest
  FROM ai_task_bridge.jobs j WHERE id=$1`+(lock?' FOR UPDATE':''),[archiveId]));
 const e=one(await c.query(`SELECT count(*)::int AS n,encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'[]'),'UTF8')),'hex') AS digest
  FROM ai_task_bridge.job_events e WHERE job_id=$1`,[archiveId]));
 const sessions=one(await c.query('SELECT count(job_id)::int AS n FROM ai_task_bridge.sessions WHERE job_id=$1',[archiveId]));
 if(q.status!=='FAILED'||q.no_result!==true||q.digest!==plan.payload.archivedJobSha256||e.n!==3||
  e.digest!==plan.payload.archivedHistorySha256||sessions.n!==0)DENY('REPLACEMENT_ARCHIVE_CHANGED');
}
async function readGeneration3LockedLedger(c,plan){
 requireGeneration3RuntimeWriter(c);
 const l=inspectGeneration3ConsumedLedger(one(await c.query(G3_CONSUMED_LEDGER_SQL)),plan.reservationSha256);
 if(l.receiptId!==plan.receiptId||l.reservationSha256!==plan.reservationSha256)DENY('GENERATION3_LIVE_LEDGER_BINDING');
 return l;
}
function requireRootGeneration3Read(plan,terminal=false){
 if(process.platform!=='linux'||process.geteuid?.()!==0||!generation3RootObserverConfigured(process.env,Date.now(),terminal)||
 process.env.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED!=='true'||process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true')DENY('GENERATION3_ROOT_READ_DEFAULT_OFF');
 return inspectGeneration3LifecyclePlan(plan);
}
async function load(c,config,{lock=false,terminal=false,allowReconciledFixture=false,allowNoEffectFixture=false,replacementPlan=null,rootReadOnly=false,liveReplacement=false,liveGeneration3=false,rootGeneration3=false,continuationState=null}={}){
 if(liveGeneration3){
  requireGeneration3RuntimeWriter(c);
  if(!lock||rootReadOnly||liveReplacement||allowReconciledFixture||!isGeneration3RuntimeEnabled())DENY('GENERATION3_LIVE_CONTEXT');
  inspectGeneration3LifecyclePlan(replacementPlan);
 }else if(rootGeneration3){
  if(lock||rootReadOnly||liveReplacement||allowReconciledFixture)DENY('GENERATION3_ROOT_READ_ONLY');
  requireRootGeneration3Read(replacementPlan,terminal);
 }else if(liveReplacement){
  if(!isB00106ReplacementLiveEnabled()||!replacementPlan||!same(replacementPlan.identity,replacementIdentity())||
   replacementPlan.payload?.action!==REPLACEMENT_ACTION||replacementPlan.reservationSha256!==evidenceHash(replacementPlan.payload))DENY('REPLACEMENT_LIVE_PLAN_REQUIRED');
 }else if(rootReadOnly){
  if(lock||allowReconciledFixture||!replacementPlan)DENY('REPLACEMENT_ROOT_READ_ONLY');
  rootReplacementReadGate(replacementPlan);
 }else if(replacementPlan)replacementGate(replacementPlan);
 if(lock){
  if(one(await c.query(predecessorLock,predArgs)).id!==PREDECESSOR)DENY('PREDECESSOR_LOCK');
  if(one(await c.query(SUCCESSOR_PARENT_LOCK_SQL,parentArgs)).id!==PARENT)DENY('PARENT_LOCK');
 }
 const parent=one(await c.query(SUCCESSOR_PARENT_FACTS_SQL,parentArgs)).facts;
 await requireParentDatabaseFence(c);
 const j=one(await c.query("SELECT * FROM ai_task_bridge.jobs WHERE source='OPENCLAW' AND idempotency_key=$1"+(lock?' FOR UPDATE':''),[replacementPlan?replacementPlan.identity.idempotencyKey:SUCCESSOR_KEY]));
 const s=replacementPlan?replacementPlan.identity:successorIdentity(j.id);
 if(j.id!==s.bridgeJobId||j.external_id!==s.externalId)DENY('CHILD_IDENTITY_CHANGED');
 if(allowNoEffectFixture){if(liveGeneration3||liveReplacement||rootReadOnly||rootGeneration3||allowReconciledFixture)DENY('G3_NOEFFECT_FIXTURE_ONLY');requireNoEffectFixture(replacementPlan)}
 const liveContinuation=Boolean((liveGeneration3||rootGeneration3)&&continuationState?.continuationContext&&generation3ContinuationReviewSettings(process.env));
 if(continuationState?.continuationContext&&!liveContinuation)DENY('G3_CONTINUATION_CONTEXT');
 const rawEvents=(await c.query('SELECT id::text,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 ORDER BY received_at,id LIMIT '+(allowNoEffectFixture||liveContinuation?'11':'9'),[j.id])).rows;
 const continuedFixture=allowNoEffectFixture&&rawEvents[2]?.kind===G3_NOEFFECT;
 let continuationHistory=null;
 if(liveContinuation){
  const next=one(await c.query("SELECT status FROM public.autonomous_batch_jobs WHERE batch_id=$1 AND job_key='B001-07'",[B006_BATCH]));
  if(!same(rawEvents[2]?.payload?.receipt,continuationState.continuationReceipt))DENY('G3_CONTINUATION_RECEIPT_CHANGED');
  continuationHistory=inspectGeneration3ContinuationHistory({plan:replacementPlan,events:rawEvents,
   row:{id:j.id,eventCount:rawEvents.length,status:j.status,batchStatus:parent.batchStatus,nextStatus:next.status,hasResult:j.result_summary!==null,
    hasCallback:j.callback_id!==null,callbackReceived:j.callback_received_at!==null,resultVerified:j.result_verified_at!==null},
   noEffectReceiptSha256:continuationState.continuationContext.noEffectReceiptSha256});
  if(continuationHistory.physicalEventCount!==continuationState.physicalEventCount||
   continuationHistory.continuationBindingSha256!==continuationState.continuationBindingSha256||
   !same(continuationHistory.continuationContext,continuationState.continuationContext))DENY('G3_CONTINUATION_HISTORY_CHANGED');
 }
 const continued=continuedFixture||liveContinuation;
 const events=continuedFixture?projectNoEffectFixtureHistory(rawEvents,replacementPlan):liveContinuation?[rawEvents[0],rawEvents[3],...rawEvents.slice(4)]:rawEvents;
 // Archival administrative disposition is not a native failure proof, even
 // when disposable reconciliation compatibility was explicitly enabled.
 if(events[2]?.kind===RECONCILED_FIXTURE_EVENT&&
  events[2]?.payload?.receipt?.kind==='B00106_ARCHIVED_INITIAL_ADMIN_DISPOSITION')
  DENY('ARCHIVAL_DISPOSITION_NON_EXECUTABLE');
 const reconciledFixture=events[2]?.kind===RECONCILED_FIXTURE_EVENT&&allowReconciledFixture===true;
 if(events.length<1||events.length>8||events.some((e,i)=>e.kind!==(reconciledFixture&&i===2?RECONCILED_FIXTURE_EVENT:eventSequence[i])||
   i>0&&stamp(e.received_at)<stamp(events[i-1].received_at)))DENY('EXACT_HISTORY_REQUIRED');
 const first=events[0],p=first.payload;
 if(first.event_id!==(replacementPlan?replacementPlan.identity.reservationEventId:SUCCESSOR_EVENT_ID)||first.sender!=='cst-dev-successor-producer')DENY('RESERVATION_RECEIPT_REQUIRED');
 const plan=replacementPlan??inspectSuccessorReservationIntent(Object.fromEntries(intentFields.map(k=>[k,p[k]])),first.received_at);
 if(replacementPlan)await requireArchivedFixtureUnchanged(c,plan,lock);
 if(replacementPlan?.identity?.generation===3){if(liveGeneration3)await readGeneration3LockedLedger(c,plan);else if(rootGeneration3)await readGeneration3ConsumptionInTransaction(c,plan.reservationSha256);else await requireGeneration3FixtureLedger(c,plan)}
 if(!same(plan.payload,p)||plan.identity.bridgeJobId!==j.id||((rootReadOnly||liveReplacement||liveGeneration3||rootGeneration3)&&first.id!==plan.receiptId))DENY('RESERVATION_CHANGED');
 configCheck(config,p);
 // Logical progress remains PENDING until exact independent ACK acceptance.
 if(terminal&&events.length===8){
  if(parent.batchStatus!=='PASS')DENY('ACCEPTED_LOGICAL_STATE_CHANGED');
  inspectSuccessorParentFacts({...parent,batchStatus:'PENDING'},plan);
 }else inspectSuccessorParentFacts(parent,plan);
 const predecessor=inspectB00106SuccessorPredecessor(one(await c.query(B00106_PREDECESSOR_SQL,predArgs)).snapshot);
 if(predecessor.acceptanceSha256!==p.predecessorAcceptanceSha256)DENY('PREDECESSOR_CHANGED');
 const expectedStatus=['BLOCKED','RUNNING','FAILED','RUNNING','RUNNING','WAITING_FOR_ACK','COMPLETED','COMPLETED'][events.length-1];
 if(j.status!==expectedStatus||events.length===1&&(j.owner!==null||j.lease_token!==null||j.lease_until!==null)||
    events.length>1&&j.owner!==B006_WORKER||events.length<6&&(j.callback_id!==null||j.callback_received_at!==null||j.result_verified_at!==null)||
    events.length>=6&&j.callback_id!==s.callbackId||events.length>=7&&(!j.result_verified_at||!j.callback_received_at))
 DENY('STATE_HISTORY_MISMATCH');
 for(const idx of [1,3])if(events[idx]&&(events[idx].sender!==B006_WORKER||
   events[idx].payload.candidateSha!==config.sourceCommit||
   events[idx].payload.reservationSha256!==plan.reservationSha256||
   !/^[a-f0-9]{64}$/.test(events[idx].payload.leaseFenceHash??'')))DENY('CLAIM_CHAIN_CHANGED');
 if(events.length>=2)initialBinding(plan,events[0],events[1],replacementPlan,rootReadOnly||liveReplacement);
 for(const idx of [2,4,5])if(events[idx]&&events[idx].sender!==(reconciledFixture&&idx===2?RECONCILED_FIXTURE_SENDER:B006_WORKER))DENY('WORKER_SENDER_CHANGED');
 if(events.length>=7&&(events[6].sender!==RECEIVER||events[6].payload.callbackId!==s.callbackId))DENY('RECEIVER_CHAIN_CHANGED');
 const proofs=historyProofs(j,events,config,plan,reconciledFixture);
 return {j,s,events,rawEvents,continued,continuationHistory,plan,parent,proofs,predecessor};
}
function lease(s,input,report,at,claim){
 const j=s.j;
 if(j.status!=='RUNNING'||j.lease_token!==input.leaseToken||!j.lease_until||stamp(j.lease_until)<=stamp(at)||
 report.release.leaseFenceHash!==evidenceHash(input.leaseToken)||claim.payload.leaseFenceHash!==evidenceHash(input.leaseToken)||
 stamp(report.release.leaseExpiresAt)!==stamp(j.lease_until)||stamp(report.release.issuedAt)<stamp(claim.received_at)||
 stamp(report.release.issuedAt)>stamp(at)+5000)DENY('ACTIVE_EXACT_LEASE_REQUIRED');
}
const clock=async c=>one(await c.query('SELECT clock_timestamp() AS at')).at;
const leaseDeadline=(at,remedial)=>new Date(stamp(at)+(remedial?900000:600000));
async function observerCoversLease(c,leaseUntil){
 const q=await c.query(`SELECT rolcanlogin AND rolvaliduntil IS NOT NULL
   AND isfinite(rolvaliduntil) AND rolvaliduntil > $1::timestamptz AS covers
   FROM pg_catalog.pg_roles WHERE rolname='ai_task_b00106_observer_dev'`,[leaseUntil]);
 return q.rowCount===1&&q.rows?.length===1&&q.rows[0]?.covers===true;
}
function phase(s,n){if(s.events.length!==n)DENY('PHASE_ORDER_OR_REPLAY');}
async function insert(c,s,{id=randomUUID(),eventId,kind,sender,payload,at}){
 const r=one(await c.query('INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload,received_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,GREATEST($7::timestamptz,clock_timestamp())) RETURNING id::text AS id',[id,s.j.id,eventId,kind,sender,JSON.stringify(payload),at]));
 return r.id;
}
function inputHash(input,parsed){return evidenceHash({native:parsed.native,observation:input.observation,leaseFenceHash:evidenceHash(input.leaseToken)});}
function fixtureGate(){
 if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||
 process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true')DENY('UNMOUNTED_TEST_ONLY');
}
function reconciledFixtureGate(){
 fixtureGate();
 if(process.env.APP_ENV!=='development'||process.env.B00106_INITIAL_RECONCILE_FIXTURE!=='true')DENY('RECONCILED_FIXTURE_DEFAULT_OFF');
}
async function fixtureClient(c,reader){
 fixtureGate();
 const q=one(await c.query("SELECT current_database() AS db,current_setting('cst.b00106_successor_fixture',true) AS marker,(inet_server_addr() IS NULL OR inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet) OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS local, current_user::text AS actor,session_user::text AS login"));
 if(q.db!==FIXTURE_DB||q.marker!=='DISPOSABLE_REGISTRY_ONLY'||q.local!==true||
 q.actor!==(reader?'ai_task_b00106_observer_dev':'postgres')||q.actor!==q.login)DENY('EXACT_FIXTURE_CLIENT_REQUIRED');
}
async function tx(c,fn,reader=false,live=false,replacementPlan=null,liveGeneration3=false){
 if(live){if(reader)DENY('ROOT_OBSERVER_SEPARATE_REQUIRED');if(liveGeneration3)requireGeneration3RuntimeWriter(c);else requireSuccessorRuntimeWriter(c)}else await fixtureClient(c,reader);
 let begun=false;
 try{
  await c.query(reader?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN ISOLATION LEVEL READ COMMITTED');begun=true;
  await c.query("SET LOCAL TIME ZONE 'UTC'");
  if(reader){if(replacementPlan?.identity?.generation===3)await requireGeneration3ObserverScope(c);else if(replacementPlan)await requireReplacementLifecycleObserverScopeFixture(c,replacementPlan.fixtureObserverPolicySha);else await requireSuccessorObserverScope(c)}
  const r=await fn(c);if(liveGeneration3)requireGeneration3RuntimeWriter(c);await c.query(reader?'ROLLBACK':'COMMIT');begun=false;return r;
 }finally{if(begun)await c.query('ROLLBACK').catch(()=>{})}
}
const publicProof=(s)=>Object.freeze({successorId:s.j.id,parentBridgeId:PARENT,status:s.j.status,
 eventCount:s.events.length,...(s.continued?{physicalEventCount:s.rawEvents.length}:{}),reservationSha256:s.plan.reservationSha256,grantsExecution:false,fixtureOnly:true});
const admittedReceiver=new WeakMap();
// Read-only result view for the independent observer. No raw token, writable
// connection, claim or ACK. The root connector separately authenticates TLS.
export async function readSuccessorResultRegistry({client,config,terminal=false,allowReconciledFixture=false,allowNoEffectFixture=false,replacementPlan=null,rootReplacementPlan=null,rootGeneration3Plan=null,rootContinuationState=null}={}){
 const rootReadOnly=rootReplacementPlan!==null,rootGeneration3=rootGeneration3Plan!==null;
 if(rootGeneration3){
  if(rootReadOnly||replacementPlan||allowReconciledFixture)DENY('GENERATION3_ROOT_READ_ONLY');
  replacementPlan=requireRootGeneration3Read(rootGeneration3Plan,terminal);
 }else if(rootReadOnly){
  if(replacementPlan||allowReconciledFixture)DENY('REPLACEMENT_ROOT_READ_ONLY');
  rootReplacementReadGate(rootReplacementPlan);replacementPlan=rootReplacementPlan;
 }else if(replacementPlan){replacementGate(replacementPlan);await fixtureClient(client,true)}
 if(allowReconciledFixture===true){reconciledFixtureGate();await fixtureClient(client,true)}
 if(allowNoEffectFixture){if(rootReadOnly||rootGeneration3)DENY('G3_NOEFFECT_FIXTURE_ONLY');requireNoEffectFixture(replacementPlan);await fixtureClient(client,true)}
 if(!client||typeof client.query!=='function')DENY('READER_REQUIRED');
 let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  if(rootReadOnly)await requireReplacementAckObserverScope(client);
  else if(replacementPlan?.identity?.generation===3)await requireGeneration3ObserverScope(client);
  else if(replacementPlan)await requireReplacementLifecycleObserverScopeFixture(client,replacementPlan.fixtureObserverPolicySha);else await requireSuccessorObserverScope(client);
  const s=await load(client,config,{terminal,allowReconciledFixture:allowReconciledFixture===true,allowNoEffectFixture,replacementPlan,rootReadOnly,rootGeneration3,continuationState:rootContinuationState});
  phase(s,terminal?8:6);
  const p=s.proofs;
  initialBinding(s.plan,s.events[0],s.events[1],replacementPlan,rootReadOnly);
  const data={successorId:s.j.id,parentBridgeId:PARENT,bridgeStatus:s.j.status,logicalStatus:s.parent.batchStatus,
   reservationSha256:s.plan.reservationSha256,authorizationManifestSha256:s.plan.payload.authorizationManifestSha256,
   exclusionSha256:s.plan.payload.exclusionSha256,candidateSha:s.plan.payload.candidateSha,
   failureProof:p.failure,solutionProof:p.solution,executionProof:p.execution,
   resultReceiptId:p.execution.resultReceiptId,callbackId:s.s.callbackId,summaryHash:evidenceHash(s.j.result_summary),
   eventCount:s.events.length,...(s.continued?{physicalEventCount:s.rawEvents.length}:{}),...(s.continuationHistory?{continuationContext:s.continuationHistory.continuationContext,continuationBindingSha256:s.continuationHistory.continuationBindingSha256}:{}),dbObservedAt:(await clock(client)).toISOString(),
   independentDbAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false};
  if(rootGeneration3){
   const l=await readGeneration3ConsumptionInTransaction(client,s.plan.reservationSha256),e=s.events[0];
   if(l.receiptId!==e.id)DENY('GENERATION3_RECEIVER_LEDGER_CHANGED');
   data.generation3Reservation={id:e.id,eventId:e.event_id,kind:e.kind,sender:e.sender,receivedAt:new Date(e.received_at).toISOString(),payload:e.payload};
   data.generation3Consumption=l;
  }
  if(terminal){
   const ack=s.events[6],accept=s.events[7];
   const q=one(await client.query('SELECT evidence,checkpoint,bridge_job_id,bridge_callback_id FROM public.autonomous_batch_jobs WHERE batch_id=$1 AND job_key=$2',[B006_BATCH,B006_JOB]));
   const proof=findProof(q.evidence,'B00106_FUNCTIONAL_ACCEPTANCE',s.s,config);
   if(accept.sender!==OWNER||!same(accept.payload.proof,proof)||proof.parentBridgeId!==PARENT||
    proof.reservationSha256!==s.plan.reservationSha256||proof.resultReceiptId!==p.execution.resultReceiptId||
    proof.ackReceiptId!==ack.id||proof.executionProofHash!==p.execution.proofHash||
    proof.failureProofHash!==p.failure.proofHash||proof.solutionProofHash!==p.solution.proofHash||
    ack.payload.executionProofHash!==p.execution.proofHash||ack.payload.resultReceiptId!==p.execution.resultReceiptId||
    ack.payload.summaryHash!==data.summaryHash||q.bridge_job_id!==PARENT||q.bridge_callback_id!=='b00106-owner-'+PARENT||
    q.checkpoint!=='FUNCTIONAL_COMPLETE_B00106 successor '+s.j.id)DENY('FINAL_ACCEPTANCE_CHANGED');
   Object.assign(data,{ackReceiptId:ack.id,acceptanceReceiptId:accept.id,acceptanceProofHash:proof.proofHash,receiverProof:ack.payload});
  }
  await client.query('ROLLBACK');begun=false;return Object.freeze(data);
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}

// Explicit isolated integration: the distinct observer reads actual rows, and
// an independent file adapter supplies observations. A plain result/callback
// or caller-constructed proof cannot be passed to the ACK method.
export async function observeSuccessorResultFixture({client,config,observed,allowReconciledFixture=false,allowNoEffectFixture=false,replacementPlan=null}={}){
 if(replacementPlan)replacementGate(replacementPlan);
 if(allowReconciledFixture===true)reconciledFixtureGate();
 return tx(client,async c=>{
  const s=await load(c,config,{allowReconciledFixture:allowReconciledFixture===true,allowNoEffectFixture,replacementPlan});phase(s,6);
  const {failure,solution,execution}=s.proofs;
  const a=parseInitialFailure(observed?.initial,s.s,config);
  const b=parseSolver(observed?.solve,s.s,config,failure);
  const d=parseExecution(observed?.execute,s.s,config,failure,solution);
  if(!same(a.native,failure.native)||!same(b.native,solution.native)||!same(d.native,execution.native)||
   !same(a.observation,failure.observation)||b.solutionHash!==solution.solutionHash||
   !same(d.observation,execution.observation))DENY('INDEPENDENT_OBSERVATION_MISMATCH');
  const proof=Object.freeze({kind:'B00106_SUCCESSOR_INDEPENDENT_FIXTURE_OBSERVATION',...publicProof(s),
   failureProofHash:failure.proofHash,solutionProofHash:solution.proofHash,executionProofHash:execution.proofHash,
   resultReceiptId:execution.resultReceiptId,callbackId:s.s.callbackId,summaryHash:evidenceHash(s.j.result_summary),
   observedAt:(await clock(c)).toISOString(),independentDbRoleChecked:true,syntheticNativeAllowed:true});
  admittedReceiver.set(proof,{client,config,allowReconciledFixture:allowReconciledFixture===true,allowNoEffectFixture,replacementPlan});return proof;
 },true,false,replacementPlan);
}
// The independent reader, live writer and both snapshots must agree on the
// exact immutable reservation; callers cannot supply an alternative job.
export function assertReplacementLockedRefresh({before,after,lockedStatus,lockedReceiptId,lockedReservationHash}={}){
 if(!before||!after||!same(before.reservation,after.reservation)||
  before.manifestSha256!==after.manifestSha256||
  before.checkpoint.replacementStatus!==after.checkpoint.replacementStatus||
  after.checkpoint.replacementStatus!==lockedStatus||after.reservation.receiptId!==lockedReceiptId||
  after.reservation.reservationSha256!==lockedReservationHash)DENY('LIVE_REPLACEMENT_HOST_STATE_CHANGED');
 return after;
}
// Structural compare under writer row lock. Authentication is performed
// by the caller using the fixed-root checkpoint WeakSet, not this helper.
export function assertGeneration3LockedCheckpoint({before,after,lockedStatus,lockedEventCount,lockedReceiptId,lockedReservationHash,lockedPhysicalEventCount,lockedLeaseExpiresAt}={}){
 if(!before||!after||!same(before.reservation,after.reservation)||
 before.state.status!==after.state.status||before.state.eventCount!==after.state.eventCount||
 before.state.physicalEventCount!==after.state.physicalEventCount||
 before.state.continuationBindingSha256!==after.state.continuationBindingSha256||
 before.state.continuationLeaseExpiresAt!==after.state.continuationLeaseExpiresAt||
 (after.state.physicalEventCount===4&&(typeof after.state.continuationLeaseExpiresAt!=='string'||after.state.continuationLeaseExpiresAt!==new Date(lockedLeaseExpiresAt).toISOString()))||
 !same(before.state.continuationContext??null,after.state.continuationContext??null)||
 after.state.status!==lockedStatus||after.state.eventCount!==lockedEventCount||
 (after.state.physicalEventCount!==undefined&&after.state.physicalEventCount!==lockedPhysicalEventCount)||
 after.reservation.receiptId!==lockedReceiptId||after.reservation.reservationSha256!==lockedReservationHash||
 before.custody.exclusionSha256!==after.custody.exclusionSha256||
 before.reviewEvidenceSha256!==after.reviewEvidenceSha256)DENY('GENERATION3_LOCKED_CHECKPOINT_CHANGED');
 return after;
}
function createLifecycle({client,config,consentReadback,refreshConsentReadback,authority,refreshAuthority,allowReconciledFixture=false,allowNoEffectFixture=false,replacementPlan=null}={},live=false,liveGeneration3=false){
 const liveReplacement=live&&replacementPlan!==null&&!liveGeneration3;
 if(allowNoEffectFixture){if(live||allowReconciledFixture)DENY('G3_NOEFFECT_FIXTURE_ONLY');requireNoEffectFixture(replacementPlan)}
 if(replacementPlan){
  if(live&&replacementPlan.identity?.generation===3&&!liveGeneration3)DENY('GENERATION3_LIVE_NOT_MOUNTED');
  if(allowReconciledFixture)DENY('REPLACEMENT_FIXTURE_DEFAULT_OFF');
  if(liveGeneration3){
   const a=requireB00106Generation3OperationalCheckpoint(authority);
   if(a.reservation!==replacementPlan)DENY('GENERATION3_AUTHENTICATED_PLAN_REQUIRED');
  }else if(liveReplacement){
   const a=requireCurrentReplacementStateAuthorization(authority);
   if(a.reservation!==replacementPlan||typeof refreshAuthority!=='function')DENY('AUTHENTICATED_REPLACEMENT_STATE_REQUIRED');
  }else replacementGate(replacementPlan);
 }
 if(allowReconciledFixture===true){if(live)DENY('RECONCILED_FIXTURE_DEFAULT_OFF');reconciledFixtureGate()}
 if(liveGeneration3){requireGeneration3RuntimeWriter(client);requireB00106Generation3OperationalCheckpoint(authority)}else if(live){requireSuccessorRuntimeWriter(client);if(liveReplacement)requireCurrentReplacementStateAuthorization(authority);else requireCurrentSuccessorAuthorization(authority)}else fixtureGate();
 config=Object.freeze({...config});
 // Scope the new consent to the authenticated, locked original reservation.
 // Before the disposition, only the exact continuation operation may write.
 const writeWindow=(s,at,purpose,leaseUntil=at)=>{
  const renewal=liveGeneration3?readAdmittedGeneration3Renewal(authority,stamp(at)):null;
  if(!renewal)return requireGeneration3Window(s.plan,at,leaseUntil);
  const state=authority.state;
  if(purpose==='initial'||(!s.continued&&purpose!=='continuation')||
     (s.continued&&purpose==='continuation')||
     (s.continued&&(!state.continuationReceipt||
       !Object.keys(renewal).every(k=>state.continuationReceipt[k]===renewal[k])))||
     stamp(leaseUntil)<stamp(at)||stamp(leaseUntil)>stamp(renewal.renewalDeadline))
   DENY('GENERATION3_RENEWAL_WRITE_SCOPE');
  return renewal;
 };
 const write=(fn,readOnly=false,purpose='lifecycle',initialAdmission=null)=>{
 if(live&&!readOnly&&!(liveGeneration3?isGeneration3RuntimeEnabled():isB00106SuccessorExecutionEnabled()))DENY('EXECUTION_DEFAULT_OFF');
 // Validate before waiting. Preserve immutable bindings for comparison only.
 // Every write below must use a fresh authenticated post-lock observation.
 const priorRenewal=liveGeneration3?readAdmittedGeneration3Renewal(authority):null;
 const paired=liveGeneration3&&purpose==='continuation';
 const before=paired?requireB00106Generation3ContinuationAdmission(initialAdmission):null;
 if(paired)assertGeneration3PairBinding(authority,before);
 return tx(client,async c=>{
  let after;
  const s=await load(c,config,{lock:true,terminal:true,allowReconciledFixture:!live&&allowReconciledFixture===true,allowNoEffectFixture,replacementPlan,liveReplacement,liveGeneration3,continuationState:liveGeneration3?authority.state:null});
  if(liveGeneration3){
   // Refresh independently after the parent/child/archive rows are locked.
   // A checkpoint fetched before the lock can expire or refer to another phase.
   const pair=paired?await readB00106Generation3ContinuationPair():null;
   const a=requireB00106Generation3OperationalCheckpoint(paired?pair.checkpoint:await readB00106Generation3OperationalCheckpoint());
   if(paired)after=requireB00106Generation3ContinuationAdmission(pair.admission);
   const nextRenewal=readAdmittedGeneration3Renewal(a);
   if(!same(priorRenewal,nextRenewal))DENY('GENERATION3_LOCKED_RENEWAL_CHANGED');
   authority=assertGeneration3LockedCheckpoint({before:authority,after:a,lockedStatus:s.j.status,
    lockedEventCount:s.events.length,lockedPhysicalEventCount:s.continued?s.rawEvents.length:undefined,lockedLeaseExpiresAt:s.j.lease_until,lockedReceiptId:s.events[0].id,lockedReservationHash:s.plan.reservationSha256});
   const l=await readGeneration3LockedLedger(c,s.plan);
   if(l.approvalPr!==a.state.approvalPr||l.approvalHead!==a.state.approvalHead||l.deadline!==a.state.deadline||
    l.priorDispositionEventId!==a.state.priorDispositionEventId||l.priorDispositionSha256!==a.state.priorDispositionSha256)DENY('GENERATION3_LOCKED_LEDGER_CHANGED');
  }else if(liveReplacement){
   // Do not re-use the pre-lock clock value. The old admitted checkpoint was
   // validated in the factory; only its immutable binding is retained here.
   const prior={checkpoint:authority.checkpoint,manifestSha256:authority.checkpoint.manifestSha256,reservation:replacementPlan};
   const refreshed=await refreshAuthority();
   const a=requireCurrentReplacementStateAuthorization(refreshed?.authority);
   assertReplacementLockedRefresh({before:prior,after:a,lockedStatus:s.j.status,
    lockedReceiptId:s.events[0].id,lockedReservationHash:s.plan.reservationSha256});
   authority=refreshed.authority;refreshConsentReadback=refreshed.refreshConsentReadback;
   // Also validate the independently authenticated ledger for event-count 1
   // before preflight or initial claim. This issues no additional write.
   await requireDurableReplacementRefreshConsentLive(c,s.plan,s.events[0],s.events[1],authority,refreshConsentReadback);
  }else if(live){
   const a=requireCurrentSuccessorAuthorization(authority);
   if(a.checkpoint.successor?.id!==s.j.id||a.checkpoint.successor.status!==s.j.status||
      successorAuthorizationManifest(a.manifest).manifestSha256!==s.plan.payload.authorizationManifestSha256)
    DENY('LIVE_HOST_RESERVATION_CHANGED');
   if(s.events.length===1&&(a.checkpoint.reservation?.receiptId!==s.events[0].id||
      a.checkpoint.reservation.reservationSha256!==s.plan.reservationSha256))
    DENY('INDEPENDENT_RESERVATION_READBACK_REQUIRED');
   if(s.events.length>1)await requireDurableSuccessorConsentLive(c,s.plan,s.events[0],s.events[1]);
  }
  if(replacementPlan&&!liveReplacement&&replacementPlan.identity.generation!==3)await requireConfirmedReplacementLedgerFixture(c,s.plan,consentReadback);
  const at=await clock(c);
  if(replacementPlan?.identity?.generation===3&&!readOnly)writeWindow(s,at,purpose);
  const result=await fn(c,s,at,before,after);
  if(liveGeneration3&&!readOnly){writeWindow(s,await clock(c),purpose);requireB00106Generation3OperationalCheckpoint(authority)}
  return result;
 },false,live,null,liveGeneration3);
 };
 const claim=async(c,s,at,remedial)=>{
  phase(s,remedial?3:1);
  if(remedial&&stamp(s.j.lease_until)>stamp(at))DENY('WAIT_FOR_ORIGINAL_LEASE_EXPIRY');
  if(!remedial){
   // Recheck the exact current Owner review, V2 reservation and append-only
   // one-time refresh ledger. The old OTP remains historical evidence only.
   if(replacementPlan?.identity?.generation===3){if(liveGeneration3)await readGeneration3LockedLedger(c,s.plan);else await requireGeneration3FixtureLedger(c,s.plan);if(stamp(s.plan.payload.refreshDeadline)<=stamp(at))DENY('GENERATION3_CONSENT_EXPIRED');}
   else if(liveReplacement)await requireDurableReplacementRefreshConsentLive(c,s.plan,s.events[0],undefined,authority,refreshConsentReadback);
   else if(live)await requireConfirmedSuccessorLedgerLive(c,s.plan,consentReadback);
   else if(!replacementPlan)await requireConfirmedSuccessorLedgerFixture(c,s.plan,consentReadback);
  }
  const leaseToken=randomUUID(),leaseUntil=leaseDeadline(at,remedial);
  if(replacementPlan?.identity?.generation===3)writeWindow(s,at,remedial?'lifecycle':'initial',leaseUntil);
  // Preflight is advisory; recheck the exact DB-derived deadline under lock.
  if(!await observerCoversLease(c,leaseUntil))DENY('OBSERVER_WINDOW_INSUFFICIENT');
  const task=one(await c.query("UPDATE ai_task_bridge.jobs SET status='RUNNING',owner=$2,lease_token=$3,lease_until=$4,updated_at=$5 WHERE id=$1 RETURNING id,status,owner,lease_token,lease_until",[s.j.id,B006_WORKER,leaseToken,leaseUntil,at]));
  const claimId=await insert(c,s,{eventId:(remedial?'b00106-solution-claimed:':'claimed:')+leaseToken,kind:'JOB_CLAIMED',sender:B006_WORKER,at,
   payload:{candidateSha:config.sourceCommit,reservationSha256:s.plan.reservationSha256,leaseFenceHash:evidenceHash(leaseToken),
   ...(remedial?{failureProofHash:s.proofs.failure.proofHash}:{initial:true,reservationReceiptId:s.events[0].id,confirmationRecordSha256:replacementPlan?.identity?.generation===3?s.plan.payload.priorConfirmationRecordSha256:liveReplacement?refreshConsentReadback.priorConfirmationRecordSha256:consentReadback.confirmationRecordSha256})}});
  if(!remedial){
   const initial=one(await c.query('SELECT id::text,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE id=$1',[claimId]));
   initialBinding(s.plan,s.events[0],initial,replacementPlan,liveReplacement);
  }
  return {accepted:true,task:{...task,lease_until:new Date(task.lease_until).toISOString()},fixtureOnly:!live,
   reservationSha256:s.plan.reservationSha256,...(remedial?{failureProof:s.proofs.failure,config}:{})};
 };
 const verifyReceiver=(s,observation,at)=>{
  phase(s,6);
  if(liveGeneration3)requireB00106Generation3ReceiverProof(observation,authority);
  else if(liveReplacement)requireB00106ReplacementReceiverProof(observation,authority,stamp(at));
  else if(live)requireB00106SuccessorReceiverProof(observation,authority,stamp(at));
  else {
   const trusted=admittedReceiver.get(observation);
   if(!trusted||trusted.client===client||!same(trusted.config,config)||trusted.allowReconciledFixture!==(allowReconciledFixture===true)||trusted.allowNoEffectFixture!==allowNoEffectFixture||trusted.replacementPlan!==replacementPlan)DENY('INDEPENDENT_CURRENT_RECEIVER_REQUIRED');
  }
  const p=s.proofs;
  if(observation.successorId!==s.j.id||observation.reservationSha256!==s.plan.reservationSha256||
     observation.callbackId!==s.s.callbackId||observation.resultReceiptId!==p.execution.resultReceiptId||
     observation.executionProofHash!==p.execution.proofHash||observation.failureProofHash!==p.failure.proofHash||
     observation.solutionProofHash!==p.solution.proofHash||observation.summaryHash!==evidenceHash(s.j.result_summary)||
     stamp(at)-stamp(observation.observedAt)>120000||stamp(at)<stamp(observation.observedAt))
   DENY('INDEPENDENT_CURRENT_RECEIVER_REQUIRED');
 };
 async function commitAck(c,s,at,observation){
  verifyReceiver(s,observation,at);
  const id=await insert(c,s,{eventId:'b00106-successor-ack:'+s.j.id,kind:'CALLBACK_ACK',sender:RECEIVER,at,payload:{...observation}});
  await c.query("UPDATE ai_task_bridge.jobs SET status='COMPLETED',callback_received_at=$2,result_verified_at=$2,updated_at=$2 WHERE id=$1",[s.j.id,at]);
  return {id,payload:observation,status:'COMPLETED'};
 }
 async function commitAcceptance(c,s,at,ack){
   const {failure,solution,execution}=s.proofs;
   if(ack.payload.resultReceiptId!==execution.resultReceiptId||ack.payload.executionProofHash!==execution.proofHash||
    ack.payload.failureProofHash!==failure.proofHash||ack.payload.solutionProofHash!==solution.proofHash||
    ack.payload.summaryHash!==evidenceHash(s.j.result_summary))DENY('ACK_PROOF_MISMATCH');
   const proof=sealProof('B00106_FUNCTIONAL_ACCEPTANCE',{...s.s,...config,recordedAt:at.toISOString(),parentBridgeId:PARENT,
    reservationSha256:s.plan.reservationSha256,failureProofHash:failure.proofHash,solutionProofHash:solution.proofHash,
    executionProofHash:execution.proofHash,resultReceiptId:execution.resultReceiptId,ackReceiptId:ack.id,receiver:RECEIVER});
   const changed=await c.query("UPDATE public.autonomous_batch_jobs SET status='PASS',checkpoint=$3,evidence=evidence||jsonb_build_array($4::text),assigned_worker=$5,updated_at=$6 WHERE batch_id=$1 AND job_key=$2 AND status='PENDING' AND bridge_job_id=$7 AND bridge_callback_id=$8",[B006_BATCH,B006_JOB,'FUNCTIONAL_COMPLETE_B00106 successor '+s.j.id,JSON.stringify(proof),B006_WORKER,at,PARENT,'b00106-owner-'+PARENT]);
   if(changed.rowCount!==1)DENY('LOGICAL_ACCEPTANCE_CHANGED');
   const acceptanceReceiptId=await insert(c,s,{eventId:'b00106-successor-accepted:'+s.j.id,kind:'B00106_SUCCESSOR_ACCEPTED',sender:OWNER,at,payload:{proof}});
   return {status:'PASS',successorId:s.j.id,proof,ackReceiptId:ack.id,acceptanceReceiptId,nextJobIntentQueued:false,fixtureOnly:!live};
 }
 return Object.freeze({
  preflight:()=>write(async(c,s,at)=>{
   const recoveryEligible=s.events.length===3&&stamp(s.j.lease_until)<=stamp(at);
   const initialObserverWindowReady=s.events.length===1&&await observerCoversLease(c,leaseDeadline(at,false));
   const remedialObserverWindowReady=recoveryEligible&&await observerCoversLease(c,leaseDeadline(at,true));
   return {successorId:s.j.id,parentBridgeId:PARENT,bridgeStatus:s.j.status,
    reservationSha256:s.plan.reservationSha256,proofs:s.proofs,config,leaseExpiresAt:s.j.lease_until,
    recoveryEligible,initialObserverWindowReady,remedialObserverWindowReady,eventCount:s.events.length,fixtureOnly:!live};
  },true),
  claimInitial:()=>write((c,s,at)=>claim(c,s,at,false),false,'initial'),
  // Disposable integration only. One transaction appends the disposition and
  // the continuation lease under the existing reservation row lock.
  continueInitialNoEffectLive:admission=>write(async(c,s,at,before,after)=>{
   if(!liveGeneration3||!live||allowNoEffectFixture)DENY('G3_NOEFFECT_LIVE_DEFAULT_OFF');
   rejectSpentContinuation(s.plan);
   phase(s,2);
   requireB00106Generation3ContinuationAdmission(after);
   const current=await clock(c);
   const receipt=assertGeneration3ContinuationLockedAdmission({before,after,plan:s.plan,events:s.rawEvents,job:s.j,at:current});
   const renewal=readAdmittedGeneration3Renewal(authority,stamp(current));
   if(renewal?!Object.keys(renewal).every(k=>receipt[k]===renewal[k]):Object.hasOwn(receipt,'renewalProofSha256'))
    DENY('GENERATION3_RENEWAL_ADMISSION_CHANGED');
   const digest=evidenceHash(receipt),leaseUntil=leaseDeadline(current,false);
   if(Object.hasOwn(receipt,'renewalProofSha256'))requireContinuationRenewalLeaseWindow({admission:after,plan:s.plan,at:current,leaseUntil});
   else requireGeneration3Window(s.plan,current,leaseUntil);
   if(!await observerCoversLease(c,leaseUntil))DENY('OBSERVER_WINDOW_INSUFFICIENT');
   const old=s.events[1],dispositionId=await insert(c,s,{eventId:'b00106-g3-noeffect:'+old.id,kind:G3_NOEFFECT,sender:RECONCILED_FIXTURE_SENDER,at:current,payload:{receipt,receiptSha256:digest}});
   const token=randomUUID(),task=one(await c.query("UPDATE ai_task_bridge.jobs SET lease_token=$2,lease_until=$3,updated_at=$4 WHERE id=$1 AND lease_token=$5 AND lease_until<clock_timestamp() AND status='RUNNING' RETURNING id,status,owner,lease_token,lease_until",[s.j.id,token,leaseUntil,current,s.j.lease_token]));
   const id=await insert(c,s,{eventId:'b00106-g3-noeffect-claimed:'+old.id,kind:'JOB_CLAIMED',sender:B006_WORKER,at:current,
    payload:{candidateSha:config.sourceCommit,reservationSha256:s.plan.reservationSha256,leaseFenceHash:evidenceHash(token),initial:true,
     reservationReceiptId:s.events[0].id,confirmationRecordSha256:s.plan.payload.priorConfirmationRecordSha256,
     noEffectDispositionId:dispositionId,noEffectReceiptSha256:digest}});
   requireB00106Generation3ContinuationAdmission(after);
   return {accepted:true,fixtureOnly:false,reservationSha256:s.plan.reservationSha256,dispositionId,claimReceiptId:id,task:{...task,lease_until:new Date(task.lease_until).toISOString()}};
  },false,'continuation',admission),
  continueInitialNoEffect:receipt=>write(async(c,s,at)=>{
   if(live||!allowNoEffectFixture)DENY('G3_NOEFFECT_FIXTURE_ONLY');
   requireNoEffectFixture(s.plan);phase(s,2);
   if(s.continued||s.rawEvents.length!==2||s.j.status!=='RUNNING'||stamp(s.j.lease_until)>=stamp(at)||
    s.j.result_summary!==null||s.j.callback_id!==null)DENY('G3_NOEFFECT_ALREADY_CONTINUED_OR_EFFECT');
   const old=s.events[1];
   checkNoEffectReceipt(receipt,s.plan,old,at);
   if(stamp(receipt.oldLeaseExpiresAt)!==stamp(s.j.lease_until)||evidenceHash(s.j.lease_token)!==receipt.oldLeaseFenceHash)DENY('G3_NOEFFECT_OLD_FENCE');
   const leaseUntil=leaseDeadline(at,false);
   requireGeneration3Window(s.plan,at,leaseUntil);
   if(!await observerCoversLease(c,leaseUntil))DENY('OBSERVER_WINDOW_INSUFFICIENT');
   const digest=evidenceHash(receipt);
   const dispositionId=await insert(c,s,{eventId:'b00106-g3-noeffect:'+old.id,kind:G3_NOEFFECT,sender:RECONCILED_FIXTURE_SENDER,at,payload:{receipt,receiptSha256:digest}});
   const token=randomUUID(),task=one(await c.query("UPDATE ai_task_bridge.jobs SET lease_token=$2,lease_until=$3,updated_at=$4 WHERE id=$1 AND lease_token=$5 AND lease_until<clock_timestamp() AND status='RUNNING' RETURNING id,status,owner,lease_token,lease_until",[s.j.id,token,leaseUntil,at,s.j.lease_token]));
   const id=await insert(c,s,{eventId:'b00106-g3-noeffect-claimed:'+old.id,kind:'JOB_CLAIMED',sender:B006_WORKER,at,
    payload:{candidateSha:config.sourceCommit,reservationSha256:s.plan.reservationSha256,leaseFenceHash:evidenceHash(token),initial:true,
     reservationReceiptId:s.events[0].id,confirmationRecordSha256:s.plan.payload.priorConfirmationRecordSha256,
     noEffectDispositionId:dispositionId,noEffectReceiptSha256:digest}});
   return {accepted:true,fixtureOnly:true,reservationSha256:s.plan.reservationSha256,dispositionId,claimReceiptId:id,
    task:{...task,lease_until:new Date(task.lease_until).toISOString()}};
  }),
  recordFailure:input=>write(async(c,s,at)=>{
   phase(s,2);const parsed=parseInitialFailure(input,s.s,config);
   lease(s,input,parsed.report,at,s.events[1]);phaseChronology(parsed.artifact.recordedAt,parsed.report.release,at);
   const id=randomUUID(),proof=sealProof('B00106_FAILURE_PROOF',{...s.s,...config,recordedAt:at.toISOString(),native:parsed.native,report:parsed.report,observation:parsed.observation,
    normalClaimReceiptId:s.events[1].id,failureReceiptId:id,leaseFenceHash:evidenceHash(input.leaseToken),inputHash:inputHash(input,parsed),previousCheckpoint:null});
   await insert(c,s,{id,eventId:'b00106-failure:'+parsed.native.runId,kind:'WORKER_FAILED',sender:B006_WORKER,at,payload:{proof}});
   await c.query("UPDATE ai_task_bridge.jobs SET status='FAILED',result_summary=$2,updated_at=$3 WHERE id=$1",[s.j.id,JSON.stringify({kind:'B00106_WORKER_FAILURE',failureProofHash:proof.proofHash,exitCode:65}),at]);
   return {recorded:true,proof,status:'FAILED',failureReceiptId:id};
  }),
  claimRemedial:()=>write((c,s,at)=>claim(c,s,at,true)),
  recordSolution:input=>write(async(c,s,at)=>{
   phase(s,4);const failure=s.proofs.failure,parsed=parseSolver(input,s.s,config,failure);
   lease(s,input,parsed.report,at,s.events[3]);
   const proof=sealProof('B00106_SOLUTION_PROOF',{...s.s,...config,recordedAt:at.toISOString(),native:parsed.native,report:parsed.report,
    solution:parsed.solution,solutionBytes:parsed.solutionBytes,solutionHash:parsed.solutionHash,failureProofHash:failure.proofHash,
    claimReceiptId:s.events[3].id,leaseFenceHash:evidenceHash(input.leaseToken),inputHash:inputHash(input,parsed)});
   await insert(c,s,{eventId:'b00106-solution:'+parsed.native.runId,kind:'B00106_SUCCESSOR_SOLUTION',sender:B006_WORKER,at,payload:{proof}});
   return {recorded:true,proof,status:'SOLUTION_READY'};
  }),
  recordResult:input=>write(async(c,s,at)=>{
   phase(s,5);const {failure,solution}=s.proofs,parsed=parseExecution(input,s.s,config,failure,solution);
   lease(s,input,parsed.report,at,s.events[3]);phaseChronology(parsed.artifact.recordedAt,parsed.report.release,at);
   if(stamp(parsed.report.release.issuedAt)<stamp(solution.recordedAt))DENY('EXECUTION_PRECEDES_SOLUTION');
   const id=randomUUID(),summary=functionalSummary(parsed,failure,solution),proof=sealProof('B00106_EXECUTION_PROOF',{...s.s,...config,
    recordedAt:at.toISOString(),native:parsed.native,report:parsed.report,observation:parsed.observation,failureProofHash:failure.proofHash,
    solutionProofHash:solution.proofHash,claimReceiptId:s.events[3].id,resultReceiptId:id,inputHash:inputHash(input,parsed),summary});
   await insert(c,s,{id,eventId:'b00106-result:'+parsed.native.runId,kind:'RESULT_RECORDED',sender:B006_WORKER,at,payload:{proof}});
   await c.query("UPDATE ai_task_bridge.jobs SET status='WAITING_FOR_ACK',callback_id=$2,result_summary=$3,updated_at=$4 WHERE id=$1",[s.j.id,s.s.callbackId,summary,at]);
   return {recorded:true,proof,receiptId:id,status:'WAITING_FOR_ACK'};
  }),
  // Separate legacy fixture methods remain for regressions; the live
  // receiver uses ONE transaction for ACK and logical acceptance.
  ack:observation=>write(async(c,s,at)=>{
   if(live)DENY('ATOMIC_COMPLETION_REQUIRED');
   const r=await commitAck(c,s,at,observation);return {receiptId:r.id,status:r.status};
  }),
  accept:()=>write(async(c,s,at)=>{
   if(live)DENY('ATOMIC_COMPLETION_REQUIRED');
   phase(s,7);return commitAcceptance(c,s,at,s.events[6]);
  }),
  complete:observation=>write(async(c,s,at)=>{
   const ack=await commitAck(c,s,at,observation);
   return commitAcceptance(c,s,at,ack);
  })
 });
}

export const createSuccessorLifecycleFixture=input=>createLifecycle(input,false);
export function createSuccessorLifecycleRuntime(input){
 if(!isB00106SuccessorLifecycleEnabled())DENY("DEFAULT_OFF");
 return createLifecycle(input,true);
}


export function createReplacementLifecycleRuntime(input={}){
 if(!isB00106ReplacementLiveEnabled())DENY('REPLACEMENT_RUNTIME_DEFAULT_OFF');
 const a=requireCurrentReplacementStateAuthorization(input.authority);
 return createLifecycle({...input,replacementPlan:a.reservation},true);
}

// Source-only lifecycle port; the dedicated route and independent receiver
// remain separate. No generic live factory can admit generation 3.
export function createGeneration3LifecycleRuntime({client,authority}={}){
 if(arguments.length!==1||!isGeneration3RuntimeEnabled())DENY('GENERATION3_RUNTIME_DEFAULT_OFF');
 const a=requireB00106Generation3OperationalCheckpoint(authority);
 requireGeneration3RuntimeWriter(client);
 const config=generation3NativeConfig(process.env);
 if(!config||evidenceHash(config)!==a.reservation.payload.configSha256)DENY('GENERATION3_NATIVE_CONFIG');
 return createLifecycle({client,config,authority:a,replacementPlan:a.reservation},true,true);
}
