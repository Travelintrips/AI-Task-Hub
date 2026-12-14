// Review candidate ONLY: an expired initial claim can be reconciled in the
// existing registry without a new claim, backdated event, or fake worker sender.
// This module is deliberately not imported by the live API/worker/receiver.
// Real Origin/Owner/review authorization is NOT provided by this fixture.
import {randomUUID} from 'node:crypto';
import {canonicalJson,evidenceHash,B006_BATCH,B006_JOB,B006_WORKER,scopeFor,sealProof}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {B00106_PREDECESSOR_BRIDGE as PREDECESSOR,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}
 from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {SUCCESSOR_KEY,SUCCESSOR_PARENT_LOCK_SQL,SUCCESSOR_PARENT_FACTS_SQL,
 inspectSuccessorReservationIntent,inspectSuccessorInitialClaimBinding,inspectSuccessorParentFacts}
 from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {requireParentDatabaseFence} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {requireSuccessorObserverScope} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {inspectSuccessorNativePhase} from './b00106-successor-native-readback.mjs';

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
const SENDER='cst-dev-successor-reconciler';
async function gate(c,reader){
 if(process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development'||
 process.env.NODE_TEST_CONTEXT!=='child-v8'||process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true'||
 process.env.B00106_INITIAL_RECONCILE_FIXTURE!=='true')DENY('DISPOSABLE_ONLY');
 const p=one(await c.query("SELECT current_database() AS db,current_setting('cst.b00106_successor_fixture',true) AS marker,(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS local,current_user::text AS actor,session_user::text AS login"));
 if(p.db!=='b00106_successor_registry_qa'||p.marker!=='DISPOSABLE_REGISTRY_ONLY'||p.local!==true||
 p.actor!==(reader?'ai_task_b00106_observer_dev':'postgres')||p.actor!==p.login)DENY('EXACT_FIXTURE_CLIENT');
}
async function read(c,lock){
 if(lock){
  const pred=one(await c.query("SELECT b.id::text AS id FROM public.autonomous_batch_jobs j JOIN public.autonomous_batches a ON a.id=j.batch_id JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key='B001-05' AND b.id=$2::uuid FOR SHARE OF j,b",[B006_BATCH,PREDECESSOR]));
  if(pred.id!==PREDECESSOR||one(await c.query(SUCCESSOR_PARENT_LOCK_SQL,[B006_BATCH,B006_JOB,PARENT])).id!==PARENT)DENY('PARENT_LOCK');
 }
 await requireParentDatabaseFence(c);
 const parent=one(await c.query(SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,B006_JOB,PARENT])).facts;
 const j=one(await c.query("SELECT to_jsonb(j) AS row FROM ai_task_bridge.jobs j WHERE j.source='OPENCLAW' AND j.idempotency_key=$1"+(lock?' FOR UPDATE':''),[SUCCESSOR_KEY])).row;
 const events=(await c.query("SELECT id::text,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 ORDER BY received_at,id LIMIT 3",[j.id])).rows.map(x=>({...x,received_at:iso(x.received_at)}));
 const predecessor=inspectB00106SuccessorPredecessor(one(await c.query(B00106_PREDECESSOR_SQL,[B006_BATCH,'B001-05',PREDECESSOR])).snapshot);
 const now=one(await c.query('SELECT clock_timestamp() AS at')).at;
 return {j,events,parent,predecessor,observedAt:iso(now)};
}
function assess({j,events,parent,predecessor,observedAt},config,bundle,state){
 if(events.length!==2||j.status!=='RUNNING'||j.owner!==B006_WORKER||!j.lease_token||!j.lease_until||
 j.result_summary!==null||j.callback_id!==null||j.callback_received_at!==null||j.result_verified_at!==null||
 at(j.lease_until)>=at(observedAt))DENY('EXPIRED_TWO_EVENT_CLAIM_REQUIRED');
 const [reservation,claim]=events;
 const plan=inspectSuccessorReservationIntent(Object.fromEntries(intentFields.map(k=>[k,reservation.payload[k]])),reservation.received_at);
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
  const data=assess(await read(client,false),config,bundle,state);
  await client.query('ROLLBACK');began=false;
  const proof=Object.freeze({kind:'B00106_EXPIRED_INITIAL_FIXTURE_READBACK',...data,...flags});
  admitted.set(proof,{client,config:structuredClone(config),bundle:structuredClone(bundle),state:structuredClone(state)});
  return proof;
 }finally{if(began)await client.query('ROLLBACK').catch(()=>{})}
}
export async function reconcileExpiredInitialFixture({client,proof}={}){
 await gate(client,false);
 const a=admitted.get(proof);
 if(!a||a.client===client)DENY('INDEPENDENT_FIXTURE_READBACK_REQUIRED');
 let began=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');began=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const s=await read(client,true),current=assess(s,a.config,a.bundle,a.state);
  if(current.fingerprint!==proof.fingerprint||at(current.observedAt)<at(proof.observedAt)||
  at(current.observedAt)-at(proof.observedAt)>5000)DENY('CURRENT_FINGERPRINT_REQUIRED');
  const id=randomUUID(),recordedAt=current.observedAt;
  const receipt=Object.freeze({kind:'B00106_EXPIRED_INITIAL_FIXTURE_RECONCILIATION',...current,recordedAt,...flags});
  const archive=inspectSuccessorNativePhase({bundle:a.bundle,phase:'initial',config:a.config,
   reservation:{parentBridgeId:PARENT,successorId:current.successorId,reservationSha256:current.reservationSha256}});
  // A historical evidence proof, not a newly submitted worker event.
  const failureProof=sealProof('B00106_FAILURE_PROOF',{...scopeFor(current.successorId),...a.config,
   recordedAt,native:archive.parsed.native,report:archive.parsed.report,observation:archive.parsed.observation,
   normalClaimReceiptId:current.claimReceiptId,failureReceiptId:id,leaseFenceHash:current.leaseFenceHash,
   inputHash:current.inputHash,previousCheckpoint:null,fixtureOnly:true,
   reconciliationReceiptSha256:evidenceHash(receipt)});
  const e=one(await client.query('INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload,received_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,clock_timestamp()) RETURNING id::text AS id',[id,current.successorId,'b00106-initial-reconciled:'+current.claimReceiptId,RECONCILED_EVENT,SENDER,JSON.stringify({receipt,proof:failureProof})]));
  const row=await client.query("UPDATE ai_task_bridge.jobs SET status='FAILED',result_summary=$2,updated_at=clock_timestamp() WHERE id=$1 AND status='RUNNING' AND lease_token=$3 AND lease_until=$4::timestamptz AND lease_until<clock_timestamp() AND result_summary IS NULL AND callback_id IS NULL AND callback_received_at IS NULL AND result_verified_at IS NULL RETURNING id::text AS id",[current.successorId,JSON.stringify({kind:'B00106_EXPIRED_INITIAL_FIXTURE_RECONCILIATION',receiptId:id,fingerprint:current.fingerprint}),s.j.lease_token,s.j.lease_until]);
  if(e.id!==id||one(row).id!==current.successorId)DENY('ATOMIC_RECONCILIATION_REQUIRED');
  await client.query('COMMIT');began=false;
  return Object.freeze({receiptId:id,status:'FAILED',...receipt});
 }finally{if(began)await client.query('ROLLBACK').catch(()=>{})}
}
