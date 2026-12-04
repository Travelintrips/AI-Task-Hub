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

const sha=x=>createHash('sha256').update(x).digest('hex');
function fixture(){
 const now=Date.now()-12000,at=i=>new Date(now+i*1000).toISOString();
 const scope=scopeFor(B006_RECLAIM_BRIDGE);
 const config={...CONFIG,sourceCommit:POSTNATIVE_SOURCE};
 const claimReceiptId=randomUUID(),custodianReceiptId=randomUUID(),
  ownerReceiptId=randomUUID(),nonceReceiptId=randomUUID(),
  failureReceiptId=randomUUID(),solveReceiptId=randomUUID(),resultReceiptId=randomUUID();
 const fourthToken=randomUUID(),solveToken=randomUUID(),initialRun=randomUUID();
 const nonceSha256=sha('synthetic-postnative-nonce'),leaseFenceSha256=sha(fourthToken);
 const anchor={
  kind:'B00106_POSTNATIVE_SIGNED_FAILURE_ANCHOR',version:1,
  ...scope,sourceCommit:POSTNATIVE_SOURCE,generationId:randomUUID(),
  nativeRunId:initialRun,originalNativeRunId:POSTNATIVE_RUN,
  claimReceiptId,custodianReceiptId,ownerReceiptId,leaseFenceSha256,
  rootReleaseSha256:sha('synthetic-root-release'),
  originalInputSha256:evidenceHash(B006_INPUT),
  observationSha256:sha('synthetic-observation'),
  trajectorySha256:sha('synthetic-trajectory'),
  witnessSha256:sha('synthetic-os-witness'),nonceSha256,
  nativeSignatureSha256:sha('synthetic-native-signature'),
  custodianSignatureSha256:sha('synthetic-custodian-signature')
 };
 const anchorSha256=evidenceHash(anchor);
 const failure=sealProof('B00106_POSTNATIVE_FAILURE_PROOF',{
  ...scope,...config,recordedAt:at(0),generationId:anchor.generationId,
  originalNativeRunId:POSTNATIVE_RUN,
  native:{kind:'B00106_SIGNED_NATIVE_RUN_REFERENCE',runId:initialRun},
  report:{kind:'B00106_POSTNATIVE_VERIFIED_FAILURE_REPORT',
    inputSha256:evidenceHash(B006_INPUT),exitCode:65,failureCode:'JSON_PARSE_ERROR',
    sourceCommit:POSTNATIVE_SOURCE,anchorSha256},
  claimReceiptId,nonceReceiptId,failureReceiptId,nonceSha256,
  leaseFenceHash:leaseFenceSha256,rootReleaseSha256:anchor.rootReleaseSha256,
  anchor,anchorSha256
 });
 const task={id:scope.bridgeJobId,status:'RUNNING',owner:B006_WORKER,
  lease_token:solveToken,lease_until:at(900)};
 const solver=solverFixture(failure,{config,task,issuedAt:at(4)});
 const parsedSolve=parseSolver({workerRun:solver.workerRun,observation:solver.observation},
  scope,config,failure);
 const solution=sealProof('B00106_SOLUTION_PROOF',{
  ...scope,...config,recordedAt:at(5),
  native:parsedSolve.native,report:parsedSolve.report,
  solution:parsedSolve.solution,solutionBytes:parsedSolve.solutionBytes,
  solutionHash:parsedSolve.solutionHash,failureProofHash:failure.proofHash,
  claimReceiptId:solveReceiptId,leaseFenceHash:evidenceHash(solveToken),
  inputHash:sha('synthetic-solution-input')
 });
 const executor=executionFixture(failure,solution,{config,task,issuedAt:at(7)});
 const parsedExecute=parseExecution({workerRun:executor.workerRun,
  observation:executor.observation},scope,config,failure,solution);
 const summary=functionalSummary(parsedExecute,failure,solution);
 const execution=sealProof('B00106_EXECUTION_PROOF',{
  ...scope,...config,recordedAt:at(8),
  native:parsedExecute.native,report:parsedExecute.report,
  observation:parsedExecute.observation,failureProofHash:failure.proofHash,
  solutionProofHash:solution.proofHash,claimReceiptId:solveReceiptId,
  resultReceiptId,inputHash:sha('synthetic-execution-input'),summary
 });
 const rows=Array.from({length:15},(_,i)=>({
  id:randomUUID(),event_id:'historic-'+i,kind:'OTHER',
  sender:'historic-synthetic',payload:{},received_at:at(i+1)
 }));
 rows[0]={...rows[0],kind:'JOB_CREATED',sender:'OPENCLAW'};
 for(const i of [1,4,7])rows[i]={...rows[i],kind:'JOB_CLAIMED',
   sender:B006_WORKER,event_id:'claimed:'+randomUUID()};
 rows[8]={...rows[8],id:custodianReceiptId,
  kind:'B00106_POSTNATIVE_BLOCKED_VERIFIED',
  sender:'cst-dev-independent-source-verifier'};
 rows[9]={...rows[9],id:ownerReceiptId,kind:'B00106_POSTNATIVE_OWNER_APPROVED',
  sender:'OWNER',payload:{custodianReceiptId}};
 rows[10]={...rows[10],id:claimReceiptId,kind:'JOB_CLAIMED',
  sender:B006_WORKER,event_id:'claimed:'+fourthToken,
  payload:{b006PostNativeBlockedRecovery:true,originalNativeRunId:POSTNATIVE_RUN,
   custodianReceiptId,ownerReceiptId}};
 rows[11]={...rows[11],id:nonceReceiptId,kind:'B00106_POSTNATIVE_NONCE_USED',
  event_id:'b00106-pn-nonce:'+nonceSha256,sender:'cst-dev-postnative-writer',
  payload:{anchorSha256,nonceSha256,originalInputSha256:failure.report.inputSha256,
   noAck:true,noOwnerAcceptance:true}};
 rows[12]={...rows[12],id:failureReceiptId,kind:'WORKER_FAILED',
  event_id:'b00106-pn-failed:'+initialRun,sender:B006_WORKER,
  payload:{anchorSha256,nonceReceiptId,
   originalInputSha256:failure.report.inputSha256,nativeRunId:initialRun,
   failureCode:'JSON_PARSE_ERROR',exitCode:65}};
 rows[13]={...rows[13],id:solveReceiptId,kind:'JOB_CLAIMED',
  sender:B006_WORKER,event_id:'b00106-solution-claimed:'+solveToken,
  payload:{b006OpenaiSolution:true,failureProofHash:failure.proofHash,
   releaseId:config.releaseId,sourceCommit:config.sourceCommit}};
 rows[14]={...rows[14],id:resultReceiptId,kind:'RESULT_RECORDED',
  sender:B006_WORKER,event_id:'b00106-result:'+parsedExecute.native.runId,
  payload:{b006OpenaiSolution:true,callbackId:scope.callbackId,
   executionProofHash:execution.proofHash,failureProofHash:failure.proofHash,
   solutionProofHash:solution.proofHash,summaryHash:evidenceHash(summary)}};
 const args={
  preflight:{scope:'CST-DEV-B00106-OPENAI-SOLUTION',...scope,
   config,workerId:B006_WORKER,batchStatus:'FAILED',
   bridgeStatus:'WAITING_FOR_ACK',callbackRecorded:true,receiverVerified:false,
   proofs:{failure,solution,execution}},
  observed:{
   solve:{workerRun:solver.workerRun,observation:solver.observation},
   execute:{workerRun:executor.workerRun,observation:executor.observation}
  },
  eventRows:rows,
  receiver:'cst-independent-receiver'
 };
 return {args,scope,config,at,nonceSha256};
}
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
