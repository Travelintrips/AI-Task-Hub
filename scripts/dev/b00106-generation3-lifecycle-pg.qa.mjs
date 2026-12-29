import {requireGeneration3Window} from '../../artifacts/api-server/src/lib/b00106-generation3-lifecycle-binding.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID,createHash} from 'node:crypto';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generation3Identity,V3_ATOMIC_RESERVATION_SQL} from '../../artifacts/api-server/src/lib/b00106-generation3-atomic-reservation.mjs';
import {CLICK_KIND} from '../../artifacts/api-server/src/lib/b00106-generation3-click-review.mjs';
import {createSuccessorLifecycleFixture,readSuccessorResultRegistry,observeSuccessorResultFixture} from '../../artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs';
import {B006_BATCH,B006_JOB,scopeFor,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT,B006_RECLAIM_CALLBACK} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {B00106_PREDECESSOR_BRIDGE as PREDECESSOR,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor} from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {predecessorFixture} from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.fixture.mjs';
import {SUCCESSOR_PARENT_FACTS_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {CONFIG,initialFixture,solverFixture,executionFixture,fixtureNative} from './b00106-evidence-fixture.mjs';
import {runB006Qa,stageB006Solution} from './b00106-qa-operation.mjs';
import {G3_CONSUMED_LEDGER_SQL,inspectGeneration3FixtureConsumption} from '../../artifacts/api-server/src/lib/b00106-generation3-consumed-ledger.mjs';
const raw=process.env.B00106_SUCCESSOR_TEST_DSN,u=new URL(raw);
if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||process.env.APP_ENV!=='development'||process.env.B00106_GENERATION3_LIFECYCLE_FIXTURE!=='true'||process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true'||u.hostname!=='127.0.0.1'||u.username!=='postgres'||u.password||u.search||u.hash||u.pathname!=='/b00106_successor_registry_qa')throw Error('DISPOSABLE_G3_ONLY');
const {Client}=createRequire(new URL('../../artifacts/api-server/package.json',import.meta.url))('pg');
const i=generation3Identity(),oldId=i.archivedSuccessorId,ng={grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const open=async(role='postgres')=>{const url=new URL(raw);url.username=role;const c=new Client({connectionString:url.href,connectionTimeoutMillis:5000,query_timeout:15000});await c.connect();return c};
const one=async(c,q,p=[])=>{const r=await c.query(q,p);assert.equal(r.rowCount,1);return r.rows[0]};
async function seed(c){
 const gate=await one(c,"SELECT current_database() AS db,current_setting('cst.b00106_successor_fixture',true) AS marker,current_user AS actor");
 assert.deepEqual(gate,{db:'b00106_successor_registry_qa',marker:'DISPOSABLE_REGISTRY_ONLY',actor:'postgres'});
 await c.query("SET TIME ZONE 'UTC'");
 const s=predecessorFixture(),b5Lease=randomUUID(),parentKey='batch:'+B006_BATCH+':job:'+B006_JOB;
 await c.query("UPDATE ai_task_bridge.jobs SET external_id=$2,idempotency_key=$2,status='RUNNING',owner='gpt02-dev',lease_token=gen_random_uuid(),lease_until=clock_timestamp()-interval '1 hour' WHERE id=$1",[PARENT,parentKey]);
 await c.query("INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status,owner,lease_token,lease_until,callback_id,result_summary,callback_received_at,result_verified_at) VALUES($1,'OPENCLAW',$2,$2,'fixture predecessor','COMPLETED',$3,$4,clock_timestamp()-interval '1 hour',$5,$6,$7,$8)",[PREDECESSOR,s.externalId,s.owner,b5Lease,s.callbackId,s.resultSummary,s.callbackReceivedAt,s.resultVerifiedAt]);
 await c.query("INSERT INTO public.autonomous_batches(id,company_id,label) VALUES($1,'default','disposable G3 registry')",[B006_BATCH]);
 await c.query("INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title,status) VALUES($1,'B001-04','fixture trigger','PENDING'),($1,'B001-07','future fixture','PENDING')",[B006_BATCH]);
 await c.query("INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title,status,checkpoint,evidence,bridge_job_id,bridge_callback_id) VALUES($1,'B001-05','fixture predecessor','PASS',$2,$3::jsonb,$4,$5)",[B006_BATCH,s.checkpoint,JSON.stringify(s.evidence),PREDECESSOR,s.callbackId]);
 await c.query("INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title,status,bridge_job_id,bridge_callback_id) VALUES($1,'B001-06','fixture parent','PENDING',$2,$3)",[B006_BATCH,PARENT,B006_RECLAIM_CALLBACK]);
 await c.query("INSERT INTO public.autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key,status) VALUES($1,'B001-05','B001-04','DELIVERED'),($1,'B001-06','B001-05','DELIVERED')",[B006_BATCH]);
 for(let n=0;n<s.events.length;n++){
  const e=s.events[n],eventId=e.kind==='JOB_CLAIMED'?(n===1?'claimed:'+randomUUID():'b00105-recovery-claimed:'+(n===4?b5Lease:randomUUID())):e.eventId;
  if(e.kind==='RESULT_RECORDED')e.payload.resultHash=createHash('sha256').update(JSON.stringify([B006_BATCH,'B001-05',s.owner,b5Lease,s.callbackId,s.resultSummary,e.payload.admissionId])).digest('hex');
  await c.query('INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload,received_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)',[e.id,PREDECESSOR,eventId,e.kind,e.sender,JSON.stringify(e.payload),e.receivedAt]);
 }
 const facts=()=>one(c,SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,B006_JOB,PARENT]).then(r=>r.facts);
 const before=await facts();
 await c.query("SET cst.b00106_parent_quarantine_fixture='DISPOSABLE_ONLY'");
 for(const [name,value] of [['parent',before.parentRowSha256],['history',before.historySha256],['fence',before.oldFenceSha256]])await c.query('SELECT set_config($1,$2,false)',['cst.b00106_fixture_'+name+'_sha',value]);
 await c.query(await readFile(new URL('./b00106-parent-quarantine-review-candidate.sql',import.meta.url),'utf8'));
 const parent=await facts(),pred=inspectB00106SuccessorPredecessor((await one(c,B00106_PREDECESSOR_SQL,[B006_BATCH,'B001-05',PREDECESSOR])).snapshot);
 // Explicit synthetic historical disposition, never admitted by the real reader.
 await c.query("UPDATE ai_task_bridge.jobs SET status='FAILED',lease_until=clock_timestamp()-interval '1 minute',owner='gpt02-dev',lease_token=gen_random_uuid() WHERE id=$1",[oldId]);
 await c.query("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) VALUES($1,'fixture-r11-claim','JOB_CLAIMED','gpt02-dev')",[oldId]);
 const dispositionId=randomUUID();
 await c.query("INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload) VALUES($1,$2,'fixture-r11-disposition','B00106_R11_ADMIN_NO_EFFECT_DISPOSITION','cst-dev-successor-reconciler',$3)",[dispositionId,oldId,JSON.stringify({kind:'B00106_R11_ADMIN_NO_EFFECT_DISPOSITION_V1',r11Id:oldId,nextId:i.bridgeJobId,administrativeOnly:true,commandExecuted:false,fixtureOnly:true,...ng})]);
 const old=await one(c,"SELECT l.receipt_id::text AS receipt,l.proof_sha256 AS proof,l.prior_confirmation_sha256 AS confirmation,l.authorization_scope AS scope,encode(sha256(convert_to((to_jsonb(l)-'prior_disposition_event_id'-'prior_disposition_sha256')::text,'UTF8')),'hex') AS digest FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE replacement_id=$1",[oldId]);
 const history=async()=>one(c,"SELECT to_jsonb(j) AS row,(SELECT jsonb_agg(to_jsonb(e) ORDER BY received_at,id) FROM ai_task_bridge.job_events e WHERE job_id=j.id) AS events,(SELECT to_jsonb(l) FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE replacement_id=j.id) AS ledger FROM ai_task_bridge.jobs j WHERE id=$1",[oldId]);
 const preserved=await history(),arch=await one(c,"SELECT encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS row,(SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'UTF8')),'hex') FROM ai_task_bridge.job_events e WHERE job_id=j.id) AS events FROM ai_task_bridge.jobs j WHERE id=$1",[oldId]);
 const dispositionSha=(await one(c,"SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS digest FROM ai_task_bridge.job_events WHERE id=$1",[dispositionId])).digest;
 const now=(await one(c,'SELECT clock_timestamp() AS at')).at,reviewed=new Date(now-1000).toISOString(),deadline=new Date(+now+3600000).toISOString();
 const p={...i,kind:'B00106_SUCCESSOR_RESERVED',version:3,scope:'CST-DEV-B00106-GENERATION3-REFRESH',refreshProofDomain:CLICK_KIND,refreshProofSha256:'1'.repeat(64),authorizationManifestSha256:'2'.repeat(64),
 priorConfirmationRecordSha256:old.confirmation,candidateSha:CONFIG.sourceCommit,mergeSha:'7'.repeat(40),refreshDeployedSha:'7'.repeat(40),refreshConsentBaseSha:'7'.repeat(40),refreshApprovalHead:'8'.repeat(40),
 refreshApprovalPr:1000,refreshReviewId:1235,refreshOwnerId:343134351,refreshReviewedAt:reviewed,refreshDeadline:deadline,authorizationScope:old.scope,maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false,...ng,
 priorDispositionEventId:dispositionId,priorDispositionSha256:dispositionSha,priorReservationReceiptId:old.receipt,priorRefreshProofSha256:old.proof,priorR11LedgerSha256:old.digest,
 parentRowSha256:parent.parentRowSha256,historySha256:parent.historySha256,oldFenceSha256:parent.oldFenceSha256,predecessorAcceptanceSha256:pred.acceptanceSha256,exclusionSha256:'9'.repeat(64),archivedJobSha256:arch.row,archivedHistorySha256:arch.events};
 const r=await one(c,V3_ATOMIC_RESERVATION_SQL,[i.bridgeJobId,i.externalId,i.idempotencyKey,i.reservationEventId,JSON.stringify(p),p.refreshProofSha256,p.authorizationManifestSha256,old.confirmation,p.candidateSha,p.mergeSha,p.refreshApprovalHead,p.refreshApprovalPr,p.refreshReviewId,p.refreshOwnerId,reviewed,deadline,p.authorizationScope,1,1,1,1,1,1,1,1,false,false,CLICK_KIND,dispositionId,dispositionSha]);
 const receipt=await one(c,"SELECT id::text AS id FROM ai_task_bridge.job_events WHERE job_id=$1",[i.bridgeJobId]);
 assert.ok(r);const plan=Object.freeze({identity:i,payload:p,reservationSha256:evidenceHash(p),receiptId:receipt.id,fixtureOnly:true,authorityAuthenticated:false});
 return {plan,preserved,history,parent,facts};
}
test('new G3 actual isolated lifecycle and atomic independent ACK',async t=>{
 const admin=await open(),writer=await open(),root=await mkdtemp(join(tmpdir(),'g3-lifecycle-fixture-'));let observer;
 t.after(async()=>{await Promise.allSettled([admin.end(),writer.end(),observer?.end()]);await rm(root,{recursive:true,force:true})});
 const {plan,preserved,history,parent,facts}=await seed(admin);
 await admin.query("ALTER ROLE ai_task_b00106_observer_dev VALID UNTIL '"+new Date(Date.now()+3600000).toISOString()+"'");
 observer=await open('ai_task_b00106_observer_dev');
 const life=createSuccessorLifecycleFixture({client:writer,config:CONFIG,replacementPlan:plan});
 const scope=scopeFor(i.bridgeJobId);
 assert.equal(requireGeneration3Window(plan,new Date()),true);
 assert.throws(()=>requireGeneration3Window(plan,plan.payload.refreshDeadline),/CONSENT_WINDOW/);
 assert.throws(()=>requireGeneration3Window(plan,new Date(),new Date(Date.parse(plan.payload.refreshDeadline)+1)),/CONSENT_WINDOW/);
 const blocked=await life.preflight();assert.equal(blocked.eventCount,1);
 const normal=(await life.claimInitial()).task;await assert.rejects(life.claimInitial(),/PHASE_ORDER/);
 const initial=initialFixture({scope,config:CONFIG,task:normal});
 const first=await runB006Qa({root,operationId:i.bridgeJobId,sourceCommit:CONFIG.sourceCommit,phase:'initial'});
 assert.equal(first.exitCode,65);
 initial.observation={exitCode:65,artifactBytes:await readFile(join(root,'attempt1.json'),'utf8'),originalSha256:first.originalSha256,outputAbsent:true};initial.report.artifact.sha256=evidenceHash(initial.observation.artifactBytes);initial.workerRun=fixtureNative(initial.report,'initial',{config:CONFIG});
 const failed=await life.recordFailure({...initial,leaseToken:normal.lease_token});
 await assert.rejects(life.claimRemedial(),/WAIT_FOR_ORIGINAL_LEASE_EXPIRY/);
 await admin.query("UPDATE ai_task_bridge.jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",[i.bridgeJobId]);
 const remedial=(await life.claimRemedial()).task,solve=solverFixture(failed.proof,{config:CONFIG,task:remedial});
 const solved=await life.recordSolution({...solve,leaseToken:remedial.lease_token});
 await stageB006Solution({root,operationId:i.bridgeJobId,sourceCommit:CONFIG.sourceCommit,solutionBytes:solved.proof.solutionBytes});
 const exec=executionFixture(failed.proof,solved.proof,{config:CONFIG,task:remedial});
 const effect=await runB006Qa({root,operationId:i.bridgeJobId,sourceCommit:CONFIG.sourceCommit,phase:'execute'});
 assert.equal(effect.exitCode,0);assert.equal(effect.effectPerformed,true);
 exec.observation={exitCode:0,artifactBytes:await readFile(join(root,'attempt2.json'),'utf8'),originalSha256:effect.originalSha256,outputSha256:effect.outputSha256,solutionBytes:await readFile(join(root,'solution.json'),'utf8')};exec.report.artifact.sha256=evidenceHash(exec.observation.artifactBytes);exec.workerRun=fixtureNative(exec.report,'execute',{config:CONFIG});
 await life.recordResult({...exec,leaseToken:remedial.lease_token});
 const pre=await readSuccessorResultRegistry({client:observer,config:CONFIG,replacementPlan:plan});assert.equal(pre.logicalStatus,'PENDING');assert.equal(pre.eventCount,6);
 const observed={initial:{workerRun:initial.workerRun,observation:{...initial.observation,artifactBytes:await readFile(join(root,'attempt1.json'),'utf8')}},solve:{workerRun:solve.workerRun,observation:{solutionBytes:await readFile(join(root,'solution.json'),'utf8')}},execute:{workerRun:exec.workerRun,observation:{...exec.observation,artifactBytes:await readFile(join(root,'attempt2.json'),'utf8')}}};
 const receiver=await observeSuccessorResultFixture({client:observer,config:CONFIG,replacementPlan:plan,observed});
 await assert.rejects(life.complete({...receiver}),/INDEPENDENT_CURRENT_RECEIVER_REQUIRED/);
 await admin.query("ALTER TABLE ai_task_bridge.job_events ADD CONSTRAINT g3_fixture_reject_ack CHECK(kind<>'B00106_SUCCESSOR_ACCEPTED')");
 try{await assert.rejects(life.complete(receiver),e=>e.code==='23514')}finally{await admin.query('ALTER TABLE ai_task_bridge.job_events DROP CONSTRAINT g3_fixture_reject_ack')}
 assert.equal((await facts()).batchStatus,'PENDING');
 const result=await life.complete(receiver);assert.equal(result.status,'PASS');assert.equal(result.nextJobIntentQueued,false);
 await assert.rejects(life.complete(receiver),/PHASE_ORDER/);
 const final=await readSuccessorResultRegistry({client:observer,config:CONFIG,replacementPlan:plan,terminal:true});
 assert.equal(final.eventCount,8);assert.equal(final.logicalStatus,'PASS');assert.equal(final.ackReceiptId,result.ackReceiptId);
 assert.deepEqual(await history(),preserved);
 const end=await facts();for(const k of ['parentRowSha256','historySha256','oldFenceSha256','bridgeStatus'])assert.equal(end[k],parent[k]);
 assert.equal((await one(admin,"SELECT status FROM public.autonomous_batch_jobs WHERE batch_id=$1 AND job_key='B001-07'",[B006_BATCH])).status,'PENDING');
 const l=inspectGeneration3FixtureConsumption(await one(observer,G3_CONSUMED_LEDGER_SQL),plan.reservationSha256);assert.equal(l.approvalPr,1000);assert.equal(l.independentDbAuthenticated,false);
 console.log('G3_FULL_ISOLATED_LIFECYCLE_ACK_PASS; actual PG17 scoped observer, QA byte effects, immutable R11, atomic ACK and PASS; synthetic native and consent only');
});

// New recovery branch only: expired claim without QA effect. All evidence is
// synthetic, database is disposable, live gate is deliberately unavailable.
// Only called after seed() has verified the disposable database marker.
// Synchronize on PostgreSQL's actual wait graph, not on an assumed sleep.
async function waitForBlock(admin,blocked,holder){
 const deadline=performance.now()+5000;
 do{
  const {waiting}=await one(admin,'SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS waiting',
   [holder.processID,blocked.processID]);
  if(waiting)return;
  await new Promise(resolve=>setTimeout(resolve,10));
 }while(performance.now()<deadline);
 assert.fail('fixture never reached the required lock wait');
}

async function checkDelayedDelivery({admin,writer,life,receipt,snapshot}){
 // Both lease deadlines are already in the past. Only an exact comparison
 // under the job lock can detect the change after the request was queued.
 await admin.query('BEGIN');
 let pending,committed=false;
 try{
  const next=await one(admin,`UPDATE ai_task_bridge.jobs
   SET lease_until=lease_until+interval '1 millisecond'
   WHERE id=$1 AND lease_until+interval '1 millisecond'<clock_timestamp()
   RETURNING lease_until`,[i.bridgeJobId]);
  const locked=await snapshot();
  pending=Promise.allSettled([life.continueInitialNoEffect({...receipt})]);
  await waitForBlock(admin,writer,admin);
  await admin.query('COMMIT');
  committed=true;
  const [result]=await pending;
  assert.equal(result.status,'rejected');
  assert.match(result.reason.message,/G3_NOEFFECT_OLD_FENCE/);
  assert.deepEqual(await snapshot(),locked);
  return next.lease_until.toISOString();
 }finally{
  if(!committed)await admin.query('ROLLBACK');
  await pending;
 }
}

// Record attempted mutations as well as durable state. A rollback alone would
// hide a contender that reached the first insert before being rejected.
function traceContender(connection){
 const writes=[];
 return {writes,client:{query(sql,...args){
  const statement=typeof sql==='string'?sql:sql.text;
  const op=statement.match(/^\s*(INSERT|UPDATE|DELETE|MERGE|CALL|COPY|TRUNCATE)\b/i);
  if(op)writes.push(op[1]);
  return connection.query(sql,...args);
 }}};
}

async function checkPendingCommit({admin,writer,racer,opts,receipt,snapshot,before}){
 // Pause the real fixture transaction after both inserts and the lease
 // update. A different session can still see exactly the original two rows.
 const staged=Promise.withResolvers(),release=Promise.withResolvers();
 const client={async query(sql,...args){
  if(sql==='COMMIT'){
   staged.resolve();
   await release.promise;
  }
  return writer.query(sql,...args);
 }};
 const trace=traceContender(racer);
 const other=createSuccessorLifecycleFixture({client:trace.client,...opts});
 const first=createSuccessorLifecycleFixture({client,...opts});
 const winner=first.continueInitialNoEffect(receipt);
 let loser;
 try{
  await Promise.race([staged.promise,winner.then(()=>assert.fail('missing commit barrier'))]);
  const own=await one(writer,'SELECT count(*)::int AS n FROM ai_task_bridge.job_events WHERE job_id=$1',[i.bridgeJobId]);
  assert.equal(own.n,4);
  await admin.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{
   assert.deepEqual(await snapshot(),before);
   loser=Promise.allSettled([other.continueInitialNoEffect({...receipt,nativeRunId:randomUUID()})]);
   await waitForBlock(admin,racer,writer);
   release.resolve();
   const continued=await winner;
   const [outcome]=await loser;
   assert.equal(outcome.status,'rejected');
   assert.match(outcome.reason.message,/G3_NOEFFECT_ALREADY_CONTINUED_OR_EFFECT/);
   assert.deepEqual(trace.writes,[]);
   // Even after commit this pre-existing snapshot still sees two events.
   assert.deepEqual(await snapshot(),before);
   return continued;
  }finally{await admin.query('ROLLBACK')}
 }finally{
  release.resolve();
  await Promise.allSettled([winner,loser]);
 }
}

test('G3 no-effect continuation is atomic, single-use and reaches isolated final ACK',async t=>{
 const admin=await open(),writer=await open(),racer=await open(),root=await mkdtemp(join(tmpdir(),'g3-noeffect-fixture-'));let observer;
 t.after(async()=>{await Promise.allSettled([admin.end(),writer.end(),racer.end(),observer?.end()]);await rm(root,{recursive:true,force:true})});
 const {plan,preserved,history,parent,facts}=await seed(admin);
 await admin.query("ALTER ROLE ai_task_b00106_observer_dev VALID UNTIL '"+new Date(Date.now()+3600000).toISOString()+"'");
 observer=await open('ai_task_b00106_observer_dev');
 const opts={config:CONFIG,replacementPlan:plan,allowNoEffectFixture:true};
 const life=createSuccessorLifecycleFixture({client:writer,...opts});
 const normal=(await life.claimInitial()).task;
 const row=()=>one(admin,"SELECT id::text,kind,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 AND kind='JOB_CLAIMED' ORDER BY received_at LIMIT 1",[i.bridgeJobId]);
 const old=await row();
 const snapshot=()=>one(admin,"SELECT (SELECT jsonb_agg(to_jsonb(e) ORDER BY received_at,id) FROM ai_task_bridge.job_events e WHERE job_id=j.id) AS events,to_jsonb(j) AS job FROM ai_task_bridge.jobs j WHERE id=$1",[i.bridgeJobId]);
 const receipt={kind:'B00106_G3_NOEFFECT_SYNTHETIC_RECEIPT',fixtureOnly:true,independentOriginAuthenticated:false,successorId:i.bridgeJobId,
  reservationSha256:plan.reservationSha256,reservationReceiptId:plan.receiptId,oldClaimReceiptId:old.id,oldLeaseFenceHash:evidenceHash(normal.lease_token),
  oldLeaseExpiresAt:normal.lease_until,nativeRunId:randomUUID(),nativeCaptureSha256:'a'.repeat(64),commandExecuted:false,qaArtifactAbsent:true,
  sourceCommit:CONFIG.sourceCommit,grantsClaim:false,grantsExecution:false,grantsAck:false};
 await assert.rejects(life.continueInitialNoEffect(receipt),/ALREADY_CONTINUED_OR_EFFECT/);
 // Simulate expired original lease in fixture only, preserving its claim event.
 const expired=await one(admin,"UPDATE ai_task_bridge.jobs SET lease_until=GREATEST($2::timestamptz,clock_timestamp()-interval '1 millisecond') WHERE id=$1 RETURNING lease_until",[i.bridgeJobId,old.received_at]);receipt.oldLeaseExpiresAt=expired.lease_until.toISOString();
 await new Promise(r=>setTimeout(r,30));
 receipt.oldLeaseExpiresAt=await checkDelayedDelivery({admin,writer,life,receipt,snapshot});
 const before=await snapshot();
 for(const bad of [{commandExecuted:true},{qaArtifactAbsent:false},{oldLeaseFenceHash:'b'.repeat(64)},{reservationSha256:'b'.repeat(64)},{sourceCommit:'b'.repeat(40)},{fixtureOnly:false},{grantsClaim:true}]){
  await assert.rejects(life.continueInitialNoEffect({...receipt,...bad}),/G3_NOEFFECT_/);assert.deepEqual(await snapshot(),before);
 }
 // Force failure of the second append: disposition and lease must roll back too.
 await admin.query("ALTER TABLE ai_task_bridge.job_events ADD CONSTRAINT g3_noeffect_reject_second CHECK(event_id NOT LIKE 'b00106-g3-noeffect-claimed:%')");
 try{await assert.rejects(life.continueInitialNoEffect(receipt),e=>e.code==='23514')}finally{await admin.query('ALTER TABLE ai_task_bridge.job_events DROP CONSTRAINT g3_noeffect_reject_second')}
 assert.deepEqual(await snapshot(),before);
 const continued=await checkPendingCommit({admin,writer,racer,opts,receipt,snapshot,before});
 const task=continued.task;
 assert.equal(continued.reservationSha256,plan.reservationSha256);assert.notEqual(task.lease_token,normal.lease_token);
 const after=await snapshot();assert.equal(after.events.length,4);assert.deepEqual(after.events.slice(0,2),before.events);
 assert.deepEqual(await row(),old);
 await assert.rejects(life.claimInitial(),/PHASE_ORDER/);
 await assert.rejects(life.continueInitialNoEffect(receipt),/G3_NOEFFECT_ALREADY_CONTINUED_OR_EFFECT/);
 // A late delivery with a different native run ID cannot create another
 // pair. Reconnect to discard all writer-local state before retrying in QA.
 const late=await open();
 try{
  const trace=traceContender(late);
  const replay=createSuccessorLifecycleFixture({client:trace.client,...opts});
  await assert.rejects(replay.continueInitialNoEffect({...receipt,nativeRunId:randomUUID()}),
   /G3_NOEFFECT_ALREADY_CONTINUED_OR_EFFECT/);
  assert.deepEqual(trace.writes,[]);
  assert.deepEqual(await snapshot(),after);
  assert.equal(after.events[2].event_id,'b00106-g3-noeffect:'+old.id);
  assert.equal(after.events[3].event_id,'b00106-g3-noeffect-claimed:'+old.id);
 }finally{await late.end()}
 console.log('PASS isolated queued stale lease, pending commit visibility, contender and delayed redelivery');
 // Default (non-continuation) reader MUST fail closed on the additional history.
 const ordinary=createSuccessorLifecycleFixture({client:racer,config:CONFIG,replacementPlan:plan});
 await assert.rejects(ordinary.preflight(),/EXACT_HISTORY_REQUIRED/);
 const scope=scopeFor(i.bridgeJobId),initial=initialFixture({scope,config:CONFIG,task});
 const first=await runB006Qa({root,operationId:i.bridgeJobId,sourceCommit:CONFIG.sourceCommit,phase:'initial'});
 assert.equal(first.exitCode,65);
 initial.observation={exitCode:65,artifactBytes:await readFile(join(root,'attempt1.json'),'utf8'),originalSha256:first.originalSha256,outputAbsent:true};
 initial.report.artifact.sha256=evidenceHash(initial.observation.artifactBytes);initial.workerRun=fixtureNative(initial.report,'initial',{config:CONFIG});
 await assert.rejects(life.recordFailure({...initial,leaseToken:normal.lease_token}),/ACTIVE_EXACT_LEASE_REQUIRED/);
 const failed=await life.recordFailure({...initial,leaseToken:task.lease_token});assert.equal(failed.proof.normalClaimReceiptId,continued.claimReceiptId);
 const oldLease=await one(admin,"UPDATE ai_task_bridge.jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1 RETURNING id",[i.bridgeJobId]);assert.equal(oldLease.id,i.bridgeJobId);
 const remedial=(await life.claimRemedial()).task,solve=solverFixture(failed.proof,{config:CONFIG,task:remedial});
 const solved=await life.recordSolution({...solve,leaseToken:remedial.lease_token});
 await stageB006Solution({root,operationId:i.bridgeJobId,sourceCommit:CONFIG.sourceCommit,solutionBytes:solved.proof.solutionBytes});
 const exec=executionFixture(failed.proof,solved.proof,{config:CONFIG,task:remedial});
 const effect=await runB006Qa({root,operationId:i.bridgeJobId,sourceCommit:CONFIG.sourceCommit,phase:'execute'});
 assert.equal(effect.effectPerformed,true);assert.equal(effect.exitCode,0);
 exec.observation={exitCode:0,artifactBytes:await readFile(join(root,'attempt2.json'),'utf8'),originalSha256:effect.originalSha256,outputSha256:effect.outputSha256,solutionBytes:await readFile(join(root,'solution.json'),'utf8')};
 exec.report.artifact.sha256=evidenceHash(exec.observation.artifactBytes);exec.workerRun=fixtureNative(exec.report,'execute',{config:CONFIG});
 await life.recordResult({...exec,leaseToken:remedial.lease_token});
 const pre=await readSuccessorResultRegistry({client:observer,...opts});assert.equal(pre.eventCount,6);assert.equal(pre.physicalEventCount,8);
 const observed={initial:{workerRun:initial.workerRun,observation:initial.observation},solve:{workerRun:solve.workerRun,observation:{solutionBytes:await readFile(join(root,'solution.json'),'utf8')}},execute:{workerRun:exec.workerRun,observation:exec.observation}};
 const receiver=await observeSuccessorResultFixture({client:observer,...opts,observed});
 await assert.rejects(life.complete({...receiver}),/INDEPENDENT_CURRENT_RECEIVER_REQUIRED/);
 const result=await life.complete(receiver);assert.equal(result.status,'PASS');assert.equal(result.nextJobIntentQueued,false);
 await assert.rejects(life.complete(receiver),/PHASE_ORDER/);
 const final=await readSuccessorResultRegistry({client:observer,...opts,terminal:true});
 assert.equal(final.physicalEventCount,10);assert.equal(final.eventCount,8);assert.equal(final.logicalStatus,'PASS');assert.equal(final.ackReceiptId,result.ackReceiptId);
 assert.deepEqual((await snapshot()).events.slice(0,4),after.events);assert.deepEqual(await history(),preserved);
 const end=await facts();for(const k of ['parentRowSha256','historySha256','oldFenceSha256','bridgeStatus'])assert.equal(end[k],parent[k]);
 assert.equal((await one(admin,"SELECT status FROM public.autonomous_batch_jobs WHERE batch_id=$1 AND job_key='B001-07'",[B006_BATCH])).status,'PENDING');
 console.log('G3_NOEFFECT_SINGLE_CONTINUATION_FIXTURE_PASS: physical 10 events, one original reservation, one continuation, actual synthetic QA bytes, independent observer and atomic final ACK; NOT live PASS');
});
