// Disposable synthetic B001-06 receiver contracts. Never touches live DB,
// OpenClaw, real credentials, receiver keys or the Hostinger release gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {receiverAck as legacyReceiverAck} from
 '../../../../scripts/dev/b00106-openai-solution-orchestration.mjs';
import {B006_BATCH,B006_JOB,B006_WORKER,B006_INPUT,B006_JSON,
 scopeFor,sealProof,evidenceHash,parseSolver,parseExecution,functionalSummary}
 from './b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN} from './b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {CONFIG,solverFixture,executionFixture} from
 '../../../../scripts/dev/b00106-evidence-fixture.mjs';
import {reviewB00106PostnativeIndependentReceiver as review,
 enabledB00106PostnativeIndependentReceiver as enabled} from
 './b00106-postnative-independent-receiver.mjs';

import {makeSyntheticB00106AckFixture as fixture} from
 './b00106-postnative-independent-receiver-fixture.mjs';
test('PostgreSQL TIMESTAMPTZ Date objects and ISO strings yield the same nonauthorizing result',()=>{
 const {args}=fixture();
 const fromIso=review(args);
 args.eventRows=args.eventRows.map(e=>({...e,received_at:new Date(e.received_at)}));
 const fromPg=review(args);
 assert.equal(fromPg.releaseDecision,'NO_GO');
 assert.equal(fromPg.executionProofHash,fromIso.executionProofHash);
 assert.equal(fromPg.grantsAck,false);
});
test('a genuine signed post-native failure and fresh solve/exec observations cross-match but never issue ACK',()=>{
 const {args,scope}=fixture();
 const r=review(args);
 assert.equal(r.kind,'B00106_POSTNATIVE_INDEPENDENT_RECEIVER_CROSS_REVIEW');
 assert.equal(r.callbackId,scope.callbackId);
 assert.equal(r.evidenceAndExecutionCrossMatched,true);
 assert.equal(r.originalNativeRunPreserved,true);
 assert.equal(r.receiverClaimedDistinctFromProducer,true);
 for(const key of ['receiverCredentialAuthenticated','nativeObservationOriginAuthenticated',
  'databaseReadbackAuthenticated','receiverSignatureVerified','ackIssued',
  'ownerAccepted','grantsClaim','grantsExecution','grantsResult','grantsAck'])
  assert.equal(r[key],false);
 assert.equal(r.releaseDecision,'NO_GO');
 assert.equal(r.accepted,undefined);
 assert.equal(r.eventId,undefined);
 assert.equal(r.leaseToken,undefined);
});
const attacks=[
 ['gpt02 worker as receiver',a=>a.receiver=B006_WORKER],
 ['recovery worker as receiver',a=>a.receiver='gpt02-dev-recovery'],
 ['owner impersonated receiver',a=>a.receiver='OWNER'],
 ['production mode',a=>a.preflight.scope='PROD'],
 ['wrong source commit',a=>a.preflight.config.sourceCommit='f'.repeat(40)],
 ['not waiting for ACK',a=>a.preflight.bridgeStatus='FAILED'],
 ['callback not recorded',a=>a.preflight.callbackRecorded=false],
 ['receiver already verified',a=>a.preflight.receiverVerified=true],
 ['foreign batch',a=>a.preflight.batchId=randomUUID()],
 ['foreign bridge job',a=>a.preflight.bridgeJobId=randomUUID()],
 ['forged postnative failure anchor',a=>a.preflight.proofs.failure.anchor.nonceSha256='f'.repeat(64)],
 ['forged native run ID',a=>a.preflight.proofs.failure.native.runId=randomUUID()],
 ['legacy failure substituted',a=>a.preflight.proofs.failure.kind='B00106_FAILURE_PROOF'],
 ['missing real solver observation',a=>delete a.observed.solve],
 ['fake initial legacy replay',a=>a.observed.initial={workerRun:{status:'ok'}}],
 ['altered solver raw native payload',a=>a.observed.solve.workerRun.result.payloads[0].text+=' '],
 ['altered execution artifact',a=>a.observed.execute.observation.artifactBytes+=' '],
 ['wrong execute native session',a=>a.observed.execute.workerRun.runId=randomUUID()],
 ['swapped solver proof hash',a=>a.preflight.proofs.solution.failureProofHash='f'.repeat(64)],
 ['tampered execution proof hash',a=>a.preflight.proofs.execution.proofHash='f'.repeat(64)],
 ['changed result callback',a=>a.eventRows[14].payload.callbackId='foreign-callback'],
 ['wrong result receipt ID',a=>a.eventRows[14].id=randomUUID()],
 ['result forged sender',a=>a.eventRows[14].sender='OWNER'],
 ['result event wrong native run',a=>a.eventRows[14].event_id='b00106-result:'+randomUUID()],
 ['modified summary hash',a=>a.eventRows[14].payload.summaryHash='f'.repeat(64)],
 ['missing result event',a=>a.eventRows.pop()],
 ['duplicate result event',a=>a.eventRows.push({...a.eventRows[14],id:randomUUID()})],
 ['early callback ACK without receiver',a=>a.eventRows.push({
  id:randomUUID(),event_id:'early-ack',kind:'CALLBACK_ACK',
  sender:'synthetic-receiver',payload:{},received_at:new Date().toISOString()
 })],
 ['fake nonce signature anchor',a=>a.eventRows[11].payload.anchorSha256='f'.repeat(64)],
 ['wrong fourth claim fence',a=>a.eventRows[10].event_id='claimed:'+randomUUID()],
 ['nonce replay',a=>a.eventRows.push({...a.eventRows[11],id:randomUUID()})],
 ['wrong remedial claim nonce',a=>a.eventRows[13].event_id='b00106-solution-claimed:'+randomUUID()],
 ['wrong remedial claim proof',a=>a.eventRows[13].payload.failureProofHash='f'.repeat(64)],
 ['backdated result event',a=>a.eventRows[14].received_at='2000-01-01T00:00:00Z']
];
for(const [name,alter] of attacks)test('post-native independent receiver denies '+name,()=>{
 const {args}=fixture();
 alter(args);
 assert.throws(()=>review(args));
});
test('the legacy receiver cannot manufacture an ACK from post-native evidence',()=>{
 const {args}=fixture();
 assert.throws(()=>legacyReceiverAck({
  preflight:args.preflight,observed:{initial:null,...args.observed},
  receiver:args.receiver
 }),/B00106_POSTNATIVE_SIGNED_RECEIVER_REQUIRED/);
});
test('Owner PASS path also denies post-native ACK until a real authenticated receiver is installed',()=>{
 const route=readFileSync(new URL('../routes/b00106-openai-solution.ts',import.meta.url),'utf8');
 assert.match(route,/if\(failure\.kind==='B00106_POSTNATIVE_FAILURE_PROOF'\)\s*deny\('B00106_POSTNATIVE_SIGNED_RECEIVER_RECEIPT_REQUIRED'\)/);
 assert.doesNotMatch(route,/if\(failure\.kind==='B00106_POSTNATIVE_FAILURE_PROOF'&&\s*process\.env/);
});
test('DEV receiver flag is inert unless specifically enabled and cannot be overridden into PROD',()=>{
 const base={NODE_ENV:'development',APP_ENV:'development'},old=process.env.NODE_ENV,app=process.env.APP_ENV;
 try{
  process.env.NODE_ENV='test';process.env.APP_ENV='development';
  assert.equal(enabled(base),false);
  assert.equal(enabled({...base,AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED:'true'}),true);
  for(const x of [
   {...base,NODE_ENV:'production',AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED:'true'},
   {...base,APP_ENV:'production',AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED:'true'},
   {...base,AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED:'false'}
  ])assert.equal(enabled(x),false);
 }finally{
  if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old;
  if(app===undefined)delete process.env.APP_ENV;else process.env.APP_ENV=app;
 }
});
