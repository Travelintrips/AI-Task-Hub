// #596: detached, read-only investigation. Never dispatch from a readback.
// A missing event under RLS cannot prove that a delayed request had no effect.
import {createHash} from 'node:crypto';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {evidenceHash,B006_WORKER} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {readGeneration3ConsumptionInTransaction} from '../../artifacts/api-server/src/lib/b00106-generation3-consumed-ledger.mjs';
import {requireParentDatabaseFence} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {G3_PRIOR_CLAIM_FENCE_SQL,inspectExactGeneration3PriorClaim,inspectGeneration3PriorClaim} from '../../artifacts/api-server/src/lib/b00106-generation3-prior-claim.mjs';
import {inspectGeneration3ContinuationHistory,inspectGeneration3ContinuationHistoryFixture,inspectGeneration3ContinuationLease} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-history.mjs';
import {G3_STATE_SQL} from './b00106-generation3-consumed-state-reader.mjs';

const identity=generation3Identity();
const journalDigests=Object.freeze({
 'state.json':'f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836',
 'native-continuation-transport.json':'7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17',
 'native-continuation-transport-recovery.json':'996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0'
});
function requireEvidence(ok,reason){
 if(!ok)throw Error('B00106_RECONCILE_HOLD_'+reason);
}
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
const time=value=>value instanceof Date?value.getTime():typeof value==='string'?Date.parse(value):NaN;
function fresh(row,now){
 const age=now-time(row.observedAt);
 requireEvidence(Number.isFinite(age)&&age>=0&&age<15000,'CLOCK');
}
function project({row,events,plan,leaseFenceHash},fixture,now){
 fresh(row,now);
 requireEvidence(row.id===identity.bridgeJobId&&row.identityCount===1&&row.sessionCount===0&&
  row.parentStatus==='BLOCKED'&&row.nextStatus==='PENDING','IDENTITY');
 requireEvidence(Array.isArray(events)&&events.length===row.eventCount&&[2,4,5,6,7,8,10].includes(events.length),'PHASE');
 requireEvidence(new Set(events.map(e=>e.id)).size===events.length&&
  new Set(events.map(e=>e.event_id)).size===events.length,'DUPLICATE');
 const observed=time(row.observedAt);
 for(const [index,event] of events.entries()){
  const stamp=time(event.received_at);
  requireEvidence(event.job_id===row.id&&uuid(event.id)&&typeof event.event_id==='string'&&event.event_id.length>0&&
   stamp<=observed&&(!index||stamp>=time(events[index-1].received_at)),'EVENT');
 }
 const old=events[1];
 requireEvidence(old.sender===B006_WORKER&&old.payload.initial===true,'ORIGINAL_CLAIM');
 if(!fixture){
  requireEvidence(plan.receiptId===G3_REPAIR.receiptId&&plan.reservationSha256===G3_REPAIR.reservationSha256&&
   plan.payload.candidateSha===G3_REPAIR.priorHead&&plan.payload.mergeSha===G3_REPAIR.priorMerge,'RESERVATION');
  if(events.length>2)requireEvidence(events[2].payload.receipt.oldLeaseExpiresAt==='2026-12-23T10:42:23.229Z','HISTORICAL_LEASE');
 }
 const oldToken=old.event_id.slice(8);
 requireEvidence(old.event_id.startsWith('claimed:')&&uuid(oldToken)&&
  evidenceHash(oldToken)===old.payload.leaseFenceHash,'OLD_FENCE');
 // Invariant across incident numbers, requests, snapshots and process restarts.
 const key=evidenceHash({successorId:row.id,reservationSha256:plan.reservationSha256,
  receiptId:plan.receiptId,oldClaimReceiptId:old.id});
 let reason='UNRESOLVED_PRIOR_INTENT',logical=2;
 if(events.length===2){
  const inspect=fixture?inspectGeneration3PriorClaim:inspectExactGeneration3PriorClaim;
  inspect({plan,row,events,leaseFenceHash,now});
 }else{
  const receipt=events[2].payload.receipt;
  const inspect=fixture?inspectGeneration3ContinuationHistoryFixture:inspectGeneration3ContinuationHistory;
  const h=inspect({plan,row,events,noEffectReceiptSha256:evidenceHash(receipt)});
  requireEvidence(h.continuationContext.newLeaseFenceHash!==old.payload.leaseFenceHash,'REUSED_FENCE');
  logical=h.eventCount;
  reason='CONTINUATION_VISIBLE_NO_REPLAY';
  if(events.length===4){
   const expires=inspectGeneration3ContinuationLease({history:h,row,claim:events[3],leaseFenceHash,
    deadline:receipt.renewalDeadline??plan.payload.refreshDeadline});
   reason=time(expires)<=observed?'EXPIRED_CONTINUATION':'MISSING_DURABLE_HANDOFF';
  }
  if(events.length===8)reason='WAITING_FOR_ACK';
  if(events.length===10)reason='TERMINAL_CHAIN_REQUIRES_INDEPENDENT_REVIEW';
 }
 // Do not return event IDs (can contain tokens), payloads, or lease credentials.
 return Object.freeze({kind:'B00106_EXISTING_RESERVATION_RECONCILIATION_V1',decision:'HOLD',reason,
  duplicateKey:key,successorId:row.id,receiptId:plan.receiptId,reservationSha256:plan.reservationSha256,
  physicalEventCount:events.length,logicalEventCount:logical,status:row.status,observedAt:new Date(observed).toISOString(),
  orderedHistorySha256:evidenceHash(events.map(e=>[e.id,e.event_id,e.kind,e.sender,e.payload,new Date(time(e.received_at)).toISOString()])),
  structuralOnly:true,commitOutcome:'UNDETERMINED',externalEffectsExcluded:false,finalAckVerified:false,
  remainingAttempts:0,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}

export function projectDisposableReconciliation(input){
 requireEvidence(process.env.NODE_ENV==='test'&&process.env.NODE_TEST_CONTEXT==='child-v8'&&
  process.env.APP_ENV==='development'&&input.plan?.fixtureOnly===true&&input.plan.authorityAuthenticated===false&&
  input.plan.receiptId!==G3_REPAIR.receiptId&&input.plan.reservationSha256!==G3_REPAIR.reservationSha256,'FIXTURE');
 return project(input,true,Date.now());
}

const eventSql=`SELECT job_id::text,id::text,event_id,kind,sender,payload,received_at
 FROM ai_task_bridge.job_events WHERE job_id=$1::uuid ORDER BY received_at,id LIMIT 11`;
function one(result){
 requireEvidence(result.rowCount===1&&result.rows.length===1,'CARDINALITY');
 return result.rows[0];
}
async function immutableJournals(){
 const {readSuccessorRootProtectedFile:read,SUCCESSOR_ACTIVATION_ROOT:root}=await import('./b00106-successor-host-checkpoint.mjs');
 for(const [name,expected] of Object.entries(journalDigests)){
  const bytes=await read(root+'/coordinator/'+identity.bridgeJobId+'/'+name,4194304);
  requireEvidence(createHash('sha256').update(bytes).digest('hex')===expected,'JOURNAL_DRIFT');
 }
}

// Internal observer component only. No CLI, credential acquisition, route or writer.
// A separately reviewed caller must enforce release, consent and custody before
// and after this read. It owns a fresh, dedicated authenticated observer client.
export async function reconcileExistingReservationInTransaction(client){
 requireEvidence(arguments.length===1&&process.platform==='linux'&&process.geteuid?.()===0&&
  process.env.APP_ENV==='development'&&process.env.NODE_ENV==='development'&&
  process.env.NODE_TEST_CONTEXT===undefined&&process.env.AI_TASK_DEV_B00106_ADMIN_HOLD==='true'&&
  ['B00106_GENERATION3_RUNTIME_ENABLED','B00106_GENERATION3_RESERVATION_ENABLED',
   'B00106_GENERATION3_EXECUTION_ENABLED','B00106_GENERATION3_RECEIVER_ENABLED',
   'AI_DISPATCHER_ENABLED','AI_PRODUCTION_WORKERS_ALLOWED','AI_DEV_SAFE_WORKERS_ENABLED'].every(k=>process.env[k]==='false'),'DEFAULT_OFF');
 await immutableJournals();
 const role=one(await client.query(`SELECT current_user AS principal,current_setting('transaction_read_only') AS ro,
 current_setting('transaction_isolation') AS isolation,rolvaliduntil>clock_timestamp() AS active
 FROM pg_roles WHERE rolname=current_user`));
 requireEvidence(role.principal==='ai_task_b00106_observer_dev'&&role.ro==='on'&&
  role.isolation==='repeatable read'&&role.active===true,'OBSERVER');
 await requireParentDatabaseFence(client);
 const ledger=await readGeneration3ConsumptionInTransaction(client,G3_REPAIR.reservationSha256);
 requireEvidence(ledger.replacementId===identity.bridgeJobId&&ledger.receiptId===G3_REPAIR.receiptId&&
  ledger.reservationSha256===G3_REPAIR.reservationSha256&&ledger.scopePolicyVerified===true&&ledger.ledgerRlsVerified===true,'CONSUMPTION');
 const row=one(await client.query(G3_STATE_SQL,[identity.bridgeJobId,identity.idempotencyKey,identity.externalId]));
 const q=await client.query(eventSql,[identity.bridgeJobId]);
 requireEvidence(q.rowCount===q.rows.length&&q.rowCount===row.eventCount&&q.rowCount>=2,'INCOMPLETE');
 const events=q.rows;
 requireEvidence(events[0].id===ledger.receiptId&&evidenceHash(events[0].payload)===ledger.reservationSha256,'RECEIPT');
 const plan={identity,payload:events[0].payload,reservationSha256:ledger.reservationSha256,receiptId:ledger.receiptId};
 const leaseFenceHash=[2,4].includes(row.eventCount)?one(await client.query(G3_PRIOR_CLAIM_FENCE_SQL,[row.id])).leaseFenceHash:null;
 const result=project({row,events,plan,leaseFenceHash},false,Date.now());
 await immutableJournals();
 fresh(row,Date.now());
 return result;
}
