// Candidate writer; no request-selected connection, identity, statement or
// authority. Never retry an uncertain commit. No route until planner/native
// integration and disposable writer acceptance are reviewed.
import {requireGeneration3RuntimeWriter,connectGeneration3RuntimeWriter} from './b00106-generation3-runtime-db.mjs';
import {generation3RuntimeSettings} from './b00106-generation3-runtime-gate.mjs';
import {readB00106Generation3ReservationCheckpoint,requireB00106Generation3ReservationCheckpoint,readB00106Generation3OperationalCheckpoint} from './b00106-successor-checkpoint-client.mjs';
import {readClickConsent,requireAuthenticatedClickConsent} from './b00106-generation3-click-review.mjs';
import {buildGeneration3AtomicParameters,V3_ATOMIC_RESERVATION_SQL} from './b00106-generation3-atomic-reservation.mjs';
import {generation3Identity} from './b00106-generation3-identity.mjs';
import {SUCCESSOR_PARENT_LOCK_SQL,SUCCESSOR_PARENT_FACTS_SQL,inspectSuccessorParentFacts} from './b00106-successor-reservation.mjs';
import {requireParentDatabaseFence} from './b00106-parent-database-fence.mjs';
import {B00106_PREDECESSOR_SQL,B00106_PREDECESSOR_BRIDGE,inspectB00106SuccessorPredecessor} from './b00106-successor-predecessor.mjs';
import {canonicalJson} from './b00106-openai-solution.mjs';
const i=generation3Identity(),deny=x=>{throw Error('B00106_G3_RESERVATION_WRITER_'+x)};
const no={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const one=q=>{if(q.rowCount!==1||q.rows?.length!==1)deny('EXACT_ROW');return q.rows[0]};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
export function assertGeneration3LockedReservation(before,after,facts,predecessor){
 const a=before?.proposal,b=after?.proposal,m=b?.manifest;
 if(!a||!b||!m||a.manifestSha256!==b.manifestSha256||canonicalJson(a.manifest)!==canonicalJson(m)||
 canonicalJson(before.statement)!==canonicalJson(after.statement)||predecessor?.originalPredecessorProofMatched!==true||
 predecessor.acceptanceSha256!==m.predecessorAcceptanceSha256)deny('LOCKED_EVIDENCE_CHANGED');
 inspectSuccessorParentFacts(facts,{payload:{...m,historySha256:m.parentHistorySha256,oldFenceSha256:m.parentFenceSha256}});
 return true;
}
export async function reserveGeneration3Once(){
 if(arguments.length!==0)deny('CALLER_AUTHORITY_FORBIDDEN');
 const c=await connectGeneration3RuntimeWriter();let begun=false,committing=false,committed=false;
 try{
  requireGeneration3RuntimeWriter(c);
  const before=await readB00106Generation3ReservationCheckpoint();
  requireB00106Generation3ReservationCheckpoint(before);
  const settings=generation3RuntimeSettings();
  await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');begun=true;
  await c.query("SET LOCAL TIME ZONE 'UTC'");
  await c.query("SET LOCAL lock_timeout='2s'");
  // Collision domain includes the append-only ledger; all scoped facts
  // are read independently again after these locks, before any insert.
  await c.query('LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,ai_task_bridge.b00106_replacement_refresh_consumption IN SHARE ROW EXCLUSIVE MODE');
  const args=[i.batchId,i.jobKey,i.parentBridgeId];
  if(one(await c.query(SUCCESSOR_PARENT_LOCK_SQL,args)).id!==i.parentBridgeId)deny('PARENT_LOCK');
  if(one(await c.query("SELECT id::text AS id FROM public.autonomous_batches WHERE id=$1::uuid AND company_id='default' FOR SHARE",[i.batchId])).id!==i.batchId)deny('BATCH_LOCK');
  if(one(await c.query("SELECT bridge_job_id::text AS id FROM public.autonomous_batch_jobs WHERE batch_id=$1::uuid AND job_key='B001-05' FOR SHARE",[i.batchId])).id!==B00106_PREDECESSOR_BRIDGE)deny('PREDECESSOR_LOCK');
  if(one(await c.query("SELECT status FROM public.autonomous_batch_jobs WHERE batch_id=$1::uuid AND job_key='B001-07' FOR SHARE",[i.batchId])).status!=='PENDING')deny('NEXT_LOCK');
  if(one(await c.query("SELECT status FROM public.autonomous_batch_dispatch_outbox WHERE batch_id=$1::uuid AND job_key=$2 FOR SHARE",[i.batchId,i.jobKey])).status!=='DELIVERED')deny('OUTBOX_LOCK');
  await requireParentDatabaseFence(c);
  // GitHub approval is read only under the lock, then obtain the fresh DB
  // clock and independent pre-reservation snapshot. No old 5-second proof.
  const proof=await readClickConsent({expected:before.statement,prNumber:settings.consent.prNumber,approvalHead:settings.consent.approvalHead});
  requireAuthenticatedClickConsent(proof);
  const after=await readB00106Generation3ReservationCheckpoint();
  const current=requireB00106Generation3ReservationCheckpoint(after);
  const facts=one(await c.query(SUCCESSOR_PARENT_FACTS_SQL,args)).facts;
  const predecessor=inspectB00106SuccessorPredecessor(one(await c.query(B00106_PREDECESSOR_SQL,[i.batchId,'B001-05',B00106_PREDECESSOR_BRIDGE])).snapshot);
  assertGeneration3LockedReservation(before,current,facts,predecessor);
  requireGeneration3RuntimeWriter(c);requireAuthenticatedClickConsent(proof);
  requireB00106Generation3ReservationCheckpoint(after);
  const pair=buildGeneration3AtomicParameters({statement:current.statement,proof,checkpoint:current.checkpoint,manifest:current.proposal.manifest});
  const r=one(await c.query(V3_ATOMIC_RESERVATION_SQL,pair.parameters));
  const stamp=new Date(r.receivedAt).getTime(),deadline=Date.parse(current.statement.deadline);
  if(!uuid(r.receiptId)||r.successorId!==i.bridgeJobId||!Number.isFinite(stamp)||stamp<Date.parse(proof.reviewedAt)||stamp>=deadline)deny('ATOMIC_RECEIPT');
  requireGeneration3RuntimeWriter(c);requireAuthenticatedClickConsent(proof);
  if(Date.now()>=deadline)deny('CONSENT_EXPIRED_BEFORE_COMMIT');
  committing=true;await c.query('COMMIT');begun=false;committing=false;committed=true;
  // Only the independent root path can affirm the consumed ledger.
  const readback=await readB00106Generation3OperationalCheckpoint();
  if(readback.state.status!=='BLOCKED'||readback.state.eventCount!==1||readback.reservation.receiptId!==r.receiptId||
  readback.reservation.reservationSha256!==pair.reservationSha256)deny('READBACK_MISMATCH');
  return Object.freeze({kind:'B00106_GENERATION3_RESERVATION_COMMITTED',successorId:i.bridgeJobId,receiptId:r.receiptId,
   reservationSha256:pair.reservationSha256,authorizationManifestSha256:current.proposal.manifestSha256,proofSha256:proof.proofSha256,independentReservationVerified:true,...no});
 }catch(e){
  if(committing)deny('COMMIT_OUTCOME_UNCERTAIN_NO_RETRY');
  if(committed)deny('COMMITTED_READBACK_REQUIRED_NO_RETRY');
  throw e;
 }finally{if(begun)await c.query('ROLLBACK').catch(()=>{});await c.end().catch(()=>{})}
}
