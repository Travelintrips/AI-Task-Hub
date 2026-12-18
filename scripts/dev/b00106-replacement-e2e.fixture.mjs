// Actual disposable registry + TLS ledger + QA files; native/Owner/review
// custody remains synthetic. Reuses the existing lifecycle and receiver.
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {REPLACEMENT_ID,REPLACEMENT_ARCHIVED_ID,REPLACEMENT_KEY} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {B006_BATCH,B006_JOB,scopeFor,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {SUCCESSOR_KEY,SUCCESSOR_PARENT_FACTS_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {B00106_PREDECESSOR_BRIDGE,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor} from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {createSuccessorLifecycleFixture,observeSuccessorResultFixture,readSuccessorResultRegistry} from '../../artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs';
import {requireReplacementObserverScope,requireReplacementAckObserverScope,REPLACEMENT_ACK_OBSERVER_POLICY_SHA,readSuccessorObserverPolicyFingerprint,requireReplacementLifecycleObserverScopeFixture,REPLACEMENT_OBSERVER_POLICY_SHA} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {replacementArchivedRegistryFixture} from '../../artifacts/api-server/src/lib/b00106-replacement-test-fixture.mjs';
import {ARCHIVED_JOB_SQL,ARCHIVED_EVENTS_SQL,projectReplacementArchive,readReplacementVisibility} from './b00106-replacement-archive-reader.mjs';
import {runReplacementOtpRegistryFixture} from './b00106-successor-otp-pg.fixture.mjs';
import {reserveReplacementEndToEndFixture,reserveReplacementDisposableFixture} from './b00106-replacement-reservation.fixture.mjs';
import {CONFIG,initialFixture,solverFixture,executionFixture,fixtureNative} from './b00106-evidence-fixture.mjs';
import {runB006Qa,stageB006Solution} from './b00106-qa-operation.mjs';
const one=async(c,sql,values=[])=>{const q=await c.query(sql,values);assert.equal(q.rowCount,1);return q.rows[0]};
// Run the same static review-only SQL candidates in the disposable PG17 registry.
async function enableFixtureEventReadback(admin,observer){
 const apply=await readFile(new URL('./b00106-replacement-ack-scope-cstdev-review-apply.sql',import.meta.url),'utf8');
 const rollback=await readFile(new URL('./b00106-replacement-ack-scope-cstdev-review-rollback.sql',import.meta.url),'utf8');
 const names=['b00106_successor_events_guard','b00106_successor_events_read'];
 const rows=async()=> (await admin.query("SELECT schemaname,tablename,policyname,permissive,roles::text,cmd,qual,with_check FROM pg_policies ORDER BY schemaname,tablename,policyname")).rows;
 const unchanged=a=>a.filter(p=>!(p.schemaname==='ai_task_bridge'&&p.tablename==='job_events'&&names.includes(p.policyname)));
 const marker=async value=>admin.query("SELECT set_config('cst.b00106_replacement_ack_scope_review',$1,false)",[value]);
 const deny=async(sql,pattern)=>{try{await assert.rejects(admin.query(sql),pattern)}finally{await admin.query('ROLLBACK')}};
 const verify=async fn=>{await observer.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');try{return await fn()}finally{await observer.query('ROLLBACK')}};
 await verify(()=>requireReplacementObserverScope(observer));
 await assert.rejects(verify(()=>requireReplacementAckObserverScope(observer)),/EXACT_POLICY_FINGERPRINT_REQUIRED/);
 const before=await rows();
 await marker('');
 await deny(apply,/EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED/);
 await marker('FIXTURE_ONLY_APPLY');
 await observer.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try{
  await observer.query('SELECT count(*) FROM ai_task_bridge.job_events');
  await deny(apply,/could not obtain lock/);
 }finally{await observer.query('ROLLBACK')}
 assert.deepEqual(await rows(),before);
 await admin.query("CREATE POLICY fixture_ack_scope_drift ON ai_task_bridge.job_events FOR SELECT TO ai_task_b00106_observer_dev USING(false)");
 try{await deny(apply,/BEFORE_FINGERPRINT_MISMATCH/)}
 finally{await admin.query("DROP POLICY fixture_ack_scope_drift ON ai_task_bridge.job_events")}
 await admin.query(apply);
 const after=await rows();
 assert.deepEqual(unchanged(after),unchanged(before));assert.equal(after.length,before.length);
 const fingerprint=await readSuccessorObserverPolicyFingerprint(observer);
 assert.equal(fingerprint.count,15);assert.notEqual(fingerprint.sha256,REPLACEMENT_OBSERVER_POLICY_SHA);
 assert.equal(fingerprint.sha256,REPLACEMENT_ACK_OBSERVER_POLICY_SHA);
 await verify(()=>requireReplacementAckObserverScope(observer));
 await assert.rejects(verify(()=>requireReplacementObserverScope(observer)),/EXACT_POLICY_FINGERPRINT_REQUIRED/);
 await verify(()=>requireReplacementLifecycleObserverScopeFixture(observer,fingerprint.sha256));
 await deny(apply,/BEFORE_FINGERPRINT_MISMATCH/);
 await marker('FIXTURE_ONLY_ROLLBACK');
 await admin.query("ALTER POLICY b00106_successor_events_guard ON ai_task_bridge.job_events USING(false)");
 try{
  await deny(rollback,/INVERSE_FINGERPRINT_MISMATCH/);
  const drift=await rows();
  assert.equal(drift.find(p=>p.policyname===names[0]).qual,'false');
 }finally{
  const target=after.find(p=>p.policyname===names[0]&&p.schemaname==='ai_task_bridge'&&p.tablename==='job_events');
  await admin.query("ALTER POLICY b00106_successor_events_guard ON ai_task_bridge.job_events USING ("+target.qual+")");
 }
 await admin.query(rollback);
 assert.deepEqual(await rows(),before);
 await verify(()=>requireReplacementObserverScope(observer));
 await deny(rollback,/INVERSE_FINGERPRINT_MISMATCH/);
 await marker('FIXTURE_ONLY_APPLY');
 await admin.query(apply);
 assert.deepEqual(await rows(),after);
 assert.equal((await readSuccessorObserverPolicyFingerprint(observer)).sha256,fingerprint.sha256);
 await verify(()=>requireReplacementAckObserverScope(observer));
 await marker('');
 console.log('B00106_ACK_SCOPE_REVIEW_POST_FINGERPRINT='+fingerprint.sha256);
 console.log('B00106_ACK_SCOPE_REVIEW_ROUNDTRIP=PASS');
 return fingerprint.sha256;
}
export async function runReplacementEndToEndFixture({admin,writer,concurrent,observer,Client,dsn}){
 assert.equal(process.env.B00106_REPLACEMENT_E2E_FIXTURE,'true');
 const before=await one(admin,"SELECT current_database() AS db,current_setting('cst.b00106_successor_fixture',true) AS marker,current_user AS actor");
 assert.deepEqual(before,{db:'b00106_successor_registry_qa',marker:'DISPOSABLE_REGISTRY_ONLY',actor:'postgres'});
 const parent=async()=> (await one(admin,SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,B006_JOB,PARENT])).facts;
 const archived=async()=>({job:await one(admin,ARCHIVED_JOB_SQL,[REPLACEMENT_ARCHIVED_ID,SUCCESSOR_KEY]),
  events:await one(admin,ARCHIVED_EVENTS_SQL,[REPLACEMENT_ARCHIVED_ID])});
 const old=await archived(),oldParent=await parent();
 const history=async()=>one(admin,`SELECT jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(i) ORDER BY action,issue_nonce_sha256) FROM ai_task_bridge.b00106_recovery_otp_issues i WHERE action NOT LIKE '%REPLACEMENT%'),
  (SELECT jsonb_agg(to_jsonb(a) ORDER BY action,issue_nonce_sha256) FROM ai_task_bridge.b00106_recovery_otp_attempts a WHERE action NOT LIKE '%REPLACEMENT%'),
  (SELECT jsonb_agg(to_jsonb(c) ORDER BY action,issue_nonce_sha256) FROM ai_task_bridge.b00106_recovery_otp_confirmations c WHERE action NOT LIKE '%REPLACEMENT%')) AS digest`);
 const oldLedger=await history();
 const fixtureObserverPolicySha=await enableFixtureEventReadback(admin,observer);
 const actual=projectReplacementArchive(old.job,old.events,(await one(admin,'SELECT clock_timestamp() AS at')).at);
 actual.activeSessions=(await readReplacementVisibility(admin)).archived_sessions;
 const pred=inspectB00106SuccessorPredecessor((await one(admin,B00106_PREDECESSOR_SQL,[B006_BATCH,'B001-05',B00106_PREDECESSOR_BRIDGE])).snapshot);
 const f=replacementArchivedRegistryFixture(actual,oldParent,pred.acceptanceSha256);
 const {proof,reviewEvidence,exclusionSha256}=await runReplacementOtpRegistryFixture({admin,Client,dsn,fixture:f});
 const previous=process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED;process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED='true';
 const root=await mkdtemp(join(tmpdir(),'b00106-replacement-e2e-'));
 try{
  const input={reviewEvidence,exclusionSha256,readback:proof};
  // Exact real-incident validator must still refuse this synthetic archive.
  await assert.rejects(reserveReplacementDisposableFixture({client:writer,...input}),/B00106_/);
  await admin.query("ALTER TABLE ai_task_bridge.job_events ADD CONSTRAINT fixture_replacement_no_insert CHECK(kind<>'B00106_SUCCESSOR_RESERVED' OR job_id<> '"+REPLACEMENT_ID+"'::uuid)");
  try{await assert.rejects(reserveReplacementEndToEndFixture({client:writer,...input}),e=>e.code==='23514')}
  finally{await admin.query('ALTER TABLE ai_task_bridge.job_events DROP CONSTRAINT fixture_replacement_no_insert')}
  assert.equal((await readReplacementVisibility(admin)).replacement_jobs,0);
  const attempts=await Promise.allSettled([writer,concurrent].map(client=>reserveReplacementEndToEndFixture({client,...input})));
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1,JSON.stringify(attempts.map(x=>x.reason?.message)));
  const reserved=attempts.find(x=>x.status==='fulfilled').value,replacementPlan=Object.freeze({...reserved.plan,fixtureObserverPolicySha});
  assert.equal(reserved.successorId,REPLACEMENT_ID);assert.equal(reserved.fixtureOnly,true);
  await assert.rejects(reserveReplacementEndToEndFixture({client:writer,...input}),/COLLISION/);
  const config={...CONFIG,sourceCommit:reviewEvidence.headSha},scope=scopeFor(REPLACEMENT_ID);
  const life=createSuccessorLifecycleFixture({client:writer,config,consentReadback:proof,replacementPlan});
  const wrong=createSuccessorLifecycleFixture({client:writer,config,consentReadback:{...proof,confirmationRecordSha256:'0'.repeat(64)},replacementPlan});
  await assert.rejects(wrong.claimInitial(),/REPLACEMENT_FIXTURE_ONLY|LEDGER_CONFIRMATION_CHANGED/);
  const deadline=(await one(admin,"SELECT clock_timestamp()+interval '30 minutes' AS at")).at;
  await admin.query("ALTER ROLE ai_task_b00106_observer_dev LOGIN VALID UNTIL '"+deadline.toISOString()+"'");
  const normal=(await life.claimInitial()).task;
  await assert.rejects(life.claimInitial(),/PHASE_ORDER/);
  const initial=initialFixture({scope,config,task:normal});
  const first=await runB006Qa({root,operationId:REPLACEMENT_ID,sourceCommit:config.sourceCommit,phase:'initial'});
  assert.equal(first.exitCode,65);assert.equal(first.outputAbsent,true);
  initial.observation={exitCode:65,artifactBytes:await readFile(join(root,'attempt1.json'),'utf8'),originalSha256:first.originalSha256,outputAbsent:true};
  initial.report.artifact.sha256=evidenceHash(initial.observation.artifactBytes);
  initial.workerRun=fixtureNative(initial.report,'initial',{config});
  const failed=await life.recordFailure({...initial,leaseToken:normal.lease_token});
  await assert.rejects(life.claimRemedial(),/WAIT_FOR_ORIGINAL_LEASE_EXPIRY/);
  await admin.query("UPDATE ai_task_bridge.jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",[REPLACEMENT_ID]);
  const remedial=(await life.claimRemedial()).task;
  const solvedInput=solverFixture(failed.proof,{config,task:remedial});
  const solved=await life.recordSolution({...solvedInput,leaseToken:remedial.lease_token});
  await stageB006Solution({root,operationId:REPLACEMENT_ID,sourceCommit:config.sourceCommit,solutionBytes:solved.proof.solutionBytes});
  const exec=executionFixture(failed.proof,solved.proof,{config,task:remedial});
  const effect=await runB006Qa({root,operationId:REPLACEMENT_ID,sourceCommit:config.sourceCommit,phase:'execute'});
  assert.equal(effect.exitCode,0);assert.equal(effect.effectPerformed,true);
  exec.observation={exitCode:0,artifactBytes:await readFile(join(root,'attempt2.json'),'utf8'),originalSha256:effect.originalSha256,
   outputSha256:effect.outputSha256,solutionBytes:await readFile(join(root,'solution.json'),'utf8')};
  exec.report.artifact.sha256=evidenceHash(exec.observation.artifactBytes);exec.workerRun=fixtureNative(exec.report,'execute',{config});
  const recorded=await life.recordResult({...exec,leaseToken:remedial.lease_token});
  assert.equal(recorded.status,'WAITING_FOR_ACK');
  await assert.rejects(life.accept(),/PHASE_ORDER/);
  const registry=await readSuccessorResultRegistry({client:observer,config,replacementPlan});
  assert.equal(registry.callbackId,'b00106-owner-'+REPLACEMENT_ID);assert.equal(registry.logicalStatus,'PENDING');
  // Independent receiver reconstructs observed bytes again from files.
  const originalSha256=evidenceHash(await readFile(join(root,'original.json')));
  const outputSha256=evidenceHash(await readFile(join(root,'repaired.json')));
  const observed={initial:{workerRun:initial.workerRun,observation:{exitCode:65,artifactBytes:await readFile(join(root,'attempt1.json'),'utf8'),originalSha256,outputAbsent:true}},
   solve:{workerRun:solvedInput.workerRun,observation:{solutionBytes:await readFile(join(root,'solution.json'),'utf8')}},
   execute:{workerRun:exec.workerRun,observation:{exitCode:0,artifactBytes:await readFile(join(root,'attempt2.json'),'utf8'),originalSha256,outputSha256,solutionBytes:await readFile(join(root,'solution.json'),'utf8')}}};
  const broken=structuredClone(observed);broken.execute.observation.outputSha256='0'.repeat(64);
  await assert.rejects(observeSuccessorResultFixture({client:observer,config,replacementPlan,observed:broken}));
  const receiver=await observeSuccessorResultFixture({client:observer,config,replacementPlan,observed});
  await assert.rejects(life.complete({...receiver}),/INDEPENDENT_CURRENT_RECEIVER_REQUIRED/);
  await admin.query("ALTER TABLE ai_task_bridge.job_events ADD CONSTRAINT fixture_reject_replacement_ack CHECK(kind<>'B00106_SUCCESSOR_ACCEPTED')");
  try{await assert.rejects(life.complete(receiver),e=>e.code==='23514')}
  finally{await admin.query('ALTER TABLE ai_task_bridge.job_events DROP CONSTRAINT fixture_reject_replacement_ack')}
  assert.equal((await parent()).batchStatus,'PENDING');
  assert.equal((await one(admin,"SELECT count(*)::int AS n FROM ai_task_bridge.job_events WHERE job_id=$1 AND kind='CALLBACK_ACK'",[REPLACEMENT_ID])).n,0);
  const result=await life.complete(receiver);
  assert.equal(result.status,'PASS');assert.equal(result.nextJobIntentQueued,false);
  await assert.rejects(life.complete(receiver),/PHASE_ORDER/);
  const final=await readSuccessorResultRegistry({client:observer,config,replacementPlan,terminal:true});
  assert.equal(final.bridgeStatus,'COMPLETED');assert.equal(final.logicalStatus,'PASS');assert.equal(final.eventCount,8);
  assert.equal(final.ackReceiptId,result.ackReceiptId);
  assert.equal((await one(observer,"SELECT count(*)::int AS n FROM ai_task_bridge.job_events WHERE event_id='fixture-foreign-event'")).n,0);
  assert.deepEqual(await archived(),old);assert.deepEqual(await history(),oldLedger);
  const end=await parent();for(const k of ['parentRowSha256','historySha256','oldFenceSha256','bridgeStatus'])assert.equal(end[k],oldParent[k]);
  assert.equal((await one(admin,"SELECT status FROM public.autonomous_batch_jobs WHERE batch_id=$1 AND job_key='B001-07'",[B006_BATCH])).status,'PENDING');
  console.log('B00106_REPLACEMENT_FULL_ISOLATED_ACK=PASS; actual TLS OTP ledger, fixed replacement reservation, QA file effects, existing receiver and atomic ACK/PASS; synthetic custody only');
 }finally{await rm(root,{recursive:true,force:true});if(previous===undefined)delete process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED;else process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED=previous;}
}
