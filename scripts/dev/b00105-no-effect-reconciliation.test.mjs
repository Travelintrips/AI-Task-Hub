// Synthetic in-memory reconciliation tests only. No network, database, DELL, credentials or live journal.
import test from 'node:test';
import assert from 'node:assert/strict';
import {RECONCILE_SCOPE as S,RECONCILE_PRIOR as P,ORIGINAL_INSTRUCTION_SHA256,ORIGINAL_MANIFEST_SHA256,createNoEffectReconciliation} from './b00105-no-effect-reconciliation.mjs';
import {RECONCILE_NAMES,parseReconciliationStage,materializeReconciliation,readReconciliationJournal,runReconciliationCli} from './b00105-no-effect-reconciliation-cli.mjs';
import {initialSourcePlan,initialPhase1Instruction,B005_EXTERNAL_ID} from './b00105-initial-orchestration.mjs';
import {canonicalJson,evidenceHash,b005Command,B005_EVIDENCE,B005_SCENARIO} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';
import {nativeFixture} from './b00105-evidence-fixture.mjs';

const manifest={kind:'B00105_SOURCE_MANIFEST',sourceCommit:S.sourceCommit,files:[
 {path:'scripts/dev/b00105-controlled-recovery-probe.mjs',gitBlob:'8eda2b6a5096792176a8b1ee589467696e77e890',sha256:'d2eace20abe67ba6a6a5a17b2de0a09912aed455d753ebf796b6ef2d76e54f7a'},
 {path:'scripts/dev/batch-failed-recovery-consumer.mjs',gitBlob:'01302e458cabb1ed64638cb24820d0a9df184497',sha256:'dd5fae20704d500067136e52ec0ce7e2ae23689457c59e8d3af38dbb5e63b621'},
 {path:'scripts/dev/batch-partial-recovery-consumer.mjs',gitBlob:'3e9f94a0eea5729acecdb55a417b0679e157f582',sha256:'fb681faa0150e2c400714e2d942c424bd8de0740806f42deaa6374bcb968ac3c'},
 {path:'artifacts/api-server/src/lib/b00105-failed-recovery.mjs',gitBlob:'dbe2f4832dfb4982dd42e2a91e3c77a5ba295d30',sha256:'1baf0aa77d155d400e2b3e31aa52252ca57bf1998565650c17e5daeb9b501ad1'},
 {path:'artifacts/api-server/src/lib/b00104-worker-evidence.mjs',gitBlob:'76bea3eec77c5226f32925dd67eafdef938bbfc3',sha256:'1d89639e1baf3ae1dfdb92231b87a6cd0f3cd931200adc0a6ab3c7b417e6307a'},
]};
const plan=initialSourcePlan({sourceCommit:S.sourceCommit,node:'C:\\Users\\user\\AppData\\Local\\OpenClaw\\deps\\node24-compatible\\node-v24.22.1-win-x64\\node.exe',admissionId:S.admissionId,manifest});
const originalInstruction=initialPhase1Instruction(plan,S.bridgeJobId);
const OLD='00000000-0000-4000-8000-000000000001',NEW='00000000-0000-4000-8000-000000000002',FAILURE='00000000-0000-4000-8000-000000000003';
const at=Date.parse('2026-12-03T09:30:00.000Z');
function inputs(){
 const env={NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_BATCH_RECOVERY_ENABLED:'true',
  AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:S.batchId,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:'gpt02-dev-recovery',
  AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED:'true',AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID:S.admissionId,
  AI_TASK_DEV_B00105_INITIAL_EXECUTE:'true',AI_TASK_BRIDGE_TOKEN:'synthetic-only-producer-not-a-real-credential'};
 const pins={originalStateSha256:'1'.repeat(64),noEffectSha256:P.noEffectVerificationSha256,readbackSha256:'2'.repeat(64),
  releaseSha256:'3'.repeat(64),instructionSha256:ORIGINAL_INSTRUCTION_SHA256,manifestSha256:ORIGINAL_MANIFEST_SHA256};
 const original={version:1,planHash:evidenceHash(plan),registration:{accepted:true,task:{id:S.bridgeJobId,source:'OPENCLAW',external_id:B005_EXTERNAL_ID}},
  dispatch:{status:'DELIVERED'},normal:{status:'CLAIMED',phase1Prepared:true,phase1Instruction:structuredClone(originalInstruction),
   phase1InstructionHash:evidenceHash(originalInstruction),task:{id:S.bridgeJobId,owner:'gpt02-dev',status:'RUNNING',lease_token:OLD,lease_until:P.normalLeaseUntil}}};
 const noEffect={...S,kind:'B00105_NO_EFFECT_VERIFICATION',version:1,verifier:'cst-dev-independent-source-verifier',
  disposition:'NOT_CLEAR_NO_CONTROLLED_PROBE_EXECUTION',findings:{nativeOutcome:'BLOCKED',nativeCliExitCode:0,successfulToolCount:0,bridgeToolCallCount:0,
   initialFailureArtifactAbsent:true,recoveryArtifactAbsent:true,probeLockAbsent:true,originalBlockedNativePreserved:true,
   originalLaunchLockPreserved:true,confirmationReleaseAndArtifactsAbsent:true,validExit75FailureEvidence:false,
   officialFailureReceiptPresent:false,resultReceiptPresent:false,ackReceiptPresent:false},
  deviceObservation:{runId:P.blockedRunId,noProbeEffectObserved:true,finish:{stdoutSha256:P.nativeSha256}},
  registryObservation:{currentNormalFenceReceiptId:P.normalClaimReceiptId,leaseExpired:true,leaseUntil:P.normalLeaseUntil}};
 const readback={...S,kind:'B00105_NORMAL_RECONCILIATION_READBACK',version:1,verifier:'cst-dev-independent-source-verifier',
  priorNoEffectVerificationSha256:P.noEffectVerificationSha256,
  deviceObservation:{observedAt:new Date(at).toISOString(),priorNativeSha256:P.nativeSha256,originalBlockedNativePreserved:true,
   originalLaunchLockPreserved:true,attempt1Absent:true,attempt2Absent:true,probeLockAbsent:true,confirmationArtifactsAbsent:true},
  registryObservation:{observedAt:new Date(at).toISOString(),bridgeId:S.bridgeJobId,source:'OPENCLAW',externalId:B005_EXTERNAL_ID,
   bridgeStatus:'RUNNING',owner:'gpt02-dev',batchStatus:'PENDING',outboxStatus:'DELIVERED',bridgeCallbackId:S.callbackId,
   callbackId:null,evidenceCount:0,resultPresent:false,originalClaimFenceMatches:true,currentNormalFenceReceiptId:P.normalClaimReceiptId,
   leaseExpired:true,leaseUntil:P.normalLeaseUntil,
   events:[{id:'00000000-0000-4000-8000-000000000004',kind:'JOB_CREATED',sender:'OPENCLAW'},
    {id:P.normalClaimReceiptId,kind:'JOB_CLAIMED',sender:'gpt02-dev',receivedAt:P.normalClaimReceivedAt}],
   b004:{status:'PASS',evidenceCount:8,evidenceSha256:'997080133586e91ef46620cc7d9922dad51acfde5dbc055fc0ecf0a6097ab769'}}};
 const release={...S,kind:'B00105_NORMAL_RECONCILIATION_RELEASE',version:1,action:'CLAIM_ONCE_AFTER_NO_EFFECT_AND_EXPIRY',
  adapterCommit:'b'.repeat(40),originalStateSha256:pins.originalStateSha256,noEffectVerificationSha256:pins.noEffectSha256,
  readbackSha256:pins.readbackSha256,originalInstructionSha256:pins.instructionSha256,sourceManifestSha256:pins.manifestSha256,
  releasedAt:new Date(at).toISOString()};
 return {env,pins,original,noEffect,readback,release,plan:structuredClone(plan)};
}
function fixture({mutate,request:override,save}={}){
 const data=inputs();mutate?.(data);let clock=at;const journal={value:undefined},calls=[];
 const options={...data,now:()=>clock,readJournal:async()=>structuredClone(journal.value),
  writeJournal:async value=>{if(save)await save(value);journal.value=structuredClone(value);},
  request:async(method,path,body)=>{
   calls.push({method,path,body:structuredClone(body)});
   if(override){const value=await override(method,path,body);if(value!==undefined)return value;}
   if(path.endsWith('/claim'))return {accepted:true,task:{id:S.bridgeJobId,owner:'gpt02-dev',status:'RUNNING',lease_token:NEW,lease_until:new Date(clock+600000).toISOString()}};
   if(path.endsWith('/fail'))return {accepted:true,status:'FAILED',receiptId:FAILURE};
   assert.fail('Unexpected synthetic request');
  }};
 return {data,options,journal,calls,api:createNoEffectReconciliation(options),restart:()=>createNoEffectReconciliation(options),setClock:t=>{clock=t;}};
}
function failure(){
 const command=b005Command({sourceCommit:S.sourceCommit,operationId:S.bridgeJobId,node:plan.node});
 const bytes=canonicalJson({kind:'B00105_CONTROLLED_FAILURE',scenarioId:B005_SCENARIO,operationId:S.bridgeJobId,sourceCommit:S.sourceCommit,
  command,commandHash:evidenceHash(command),attempt:1,classification:'TRANSIENT',code:'CONTROLLED_TRANSIENT_EXIT75',exitCode:75,recordedAt:new Date(at+10000).toISOString()})+'\n';
 const report={kind:'B00105_FAILED_CHECKPOINT',outcome:'FAILED',scenarioId:B005_SCENARIO,batchId:S.batchId,jobKey:S.jobKey,
  bridgeJobId:S.bridgeJobId,callbackId:S.callbackId,operationId:S.bridgeJobId,sourceCommit:S.sourceCommit,
  completedStep:'Synthetic isolated test evidence; not a live worker result.',remainingStep:'Recover after the new normal lease expires naturally.',
  command,commandHash:evidenceHash(command),failure:{classification:'TRANSIENT',code:'CONTROLLED_TRANSIENT_EXIT75',exitCode:75},
  evidenceFile:{path:B005_EVIDENCE+S.bridgeJobId+'.attempt1.json',sha256:evidenceHash(bytes)},evidence:['Synthetic in-memory test only.']};
 return {workerRun:nativeFixture(report),observedEvidence:{path:report.evidenceFile.path,bytes,exitCode:75,secondAttemptAbsent:true}};
}
function artifacts(faultName){
 const files=new Map(),writes=[];let fault=!!faultName;
 return {files,writes,store:{readEntry:async name=>files.has(name)?{found:true,value:structuredClone(files.get(name))}:{found:false},
  write:async(name,value)=>{if(fault&&name===faultName){fault=false;throw Error('synthetic artifact interruption');}
   files.set(name,structuredClone(value));writes.push(name);}}};
}

test('CLI import/default-off has no runtime work and accepts only explicit stages',async()=>{
 assert.equal(parseReconciliationStage(['claim']),'claim');assert.throws(()=>parseReconciliationStage(['renew']),/STAGE_REQUIRED/);
 await assert.rejects(runReconciliationCli(['claim'],{}),/EXPLICIT_ROOT_EXECUTION_REQUIRED/);
 assert.ok(Object.values(RECONCILE_NAMES).every(x=>x!=='state.json'&&x!=='claim-result.json'&&x!=='phase1-instruction.json'));
});
test('exact original history, source and explicit release are required before any operation',()=>{
 for(const mutate of [d=>{d.original.failure={};},d=>{d.noEffect.findings.successfulToolCount=1;},
  d=>{d.noEffect.deviceObservation.finish.stdoutSha256='f'.repeat(64);},d=>{d.pins.noEffectSha256='f'.repeat(64);},
  d=>{d.release.action='renew';},d=>{d.plan.manifest.files[0].sha256='f'.repeat(64);},d=>{d.env.APP_ENV='production';}])
  assert.throws(()=>fixture({mutate}),/B00105_RECONCILE_/);
});
test('fresh no-effect, real expiry, exact fence, unchanged history and B4 are mandatory',async()=>{
 for(const mutate of [d=>{d.readback.deviceObservation.attempt1Absent=false;},d=>{d.readback.registryObservation.leaseExpired=false;},
  d=>{d.readback.registryObservation.originalClaimFenceMatches=false;},d=>{d.readback.registryObservation.events.push({kind:'WORKER_FAILED'});},
  d=>{d.readback.registryObservation.b004.evidenceCount=9;},d=>{d.readback.deviceObservation.observedAt=new Date(at-120001).toISOString();},
  d=>{d.release.releasedAt=new Date(at-1).toISOString();}]){
  const f=fixture({mutate});await assert.rejects(f.api.claim(),/B00105_RECONCILE_/);assert.equal(f.calls.length,0);assert.equal(f.journal.value,undefined);
 }
});
test('claim uses official same bridge, preserves old state and returns only fresh factual authority-free handoff',async()=>{
 const f=fixture(),before=canonicalJson(f.data.original),result=await f.api.claim();
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,'/api/bridge/jobs/'+S.bridgeJobId+'/claim');
 assert.deepEqual(f.calls[0].body,{owner:'gpt02-dev',leaseSeconds:600});assert.equal(canonicalJson(f.data.original),before);
 assert.equal(result.handoff.coordinatorConfirmation.source,'OFFICIAL_NORMAL_CLAIM_RESPONSE');
 assert.equal(result.handoff.coordinatorConfirmation.normalLeaseUntil,new Date(at+600000).toISOString());
 assert.equal(result.handoff.prior.normalClaimReceiptId,P.normalClaimReceiptId);assert.deepEqual(result.handoff.instruction,originalInstruction);
 assert.equal(result.handoffSha256,evidenceHash(canonicalJson(result.handoff)+'\n'));
 for(const secret of [OLD,NEW,f.data.env.AI_TASK_BRIDGE_TOKEN])assert.ok(!JSON.stringify(result).includes(secret));
 assert.equal(f.journal.value.normal.task.lease_token,NEW);
});
test('uncertain claim has durable intent and cannot be posted again after recreation',async()=>{
 const f=fixture({request:async(_m,p)=>{if(p.endsWith('/claim'))throw Error('synthetic lost response');}});
 await assert.rejects(f.api.claim(),/lost response/);assert.equal(f.journal.value.normal.status,'CLAIM_REQUESTED');
 await assert.rejects(f.restart().claim(),/CLAIM_UNCERTAIN_RECONCILE/);assert.equal(f.calls.length,1);
});
test('old fence or malformed new claim cannot become an executable handoff',async()=>{
 const f=fixture({request:async(_m,p)=>p.endsWith('/claim')?{accepted:true,task:{id:S.bridgeJobId,owner:'gpt02-dev',status:'RUNNING',lease_token:OLD,lease_until:new Date(at+600000).toISOString()}}:undefined});
 await assert.rejects(f.api.claim(),/NEW_CLAIM_RECEIPT_INVALID/);assert.equal(f.journal.value.normal.status,'CLAIM_REQUESTED');
 await assert.rejects(f.restart().claim(),/CLAIM_UNCERTAIN_RECONCILE/);assert.equal(f.calls.length,1);
});
test('artifact interruption repairs original new-window handoff without another claim or overwrites',async()=>{
 const f=fixture(),result=await f.api.claim(),a=artifacts(RECONCILE_NAMES.claim);
 await assert.rejects(materializeReconciliation(a.store,'claim',result),/interruption/);
 const again=await f.restart().claim();await materializeReconciliation(a.store,'claim',again);
 assert.equal(f.calls.length,1);assert.equal(a.writes.filter(x=>x===RECONCILE_NAMES.handoff).length,1);
 assert.deepEqual(a.files.get(RECONCILE_NAMES.handoff),result.handoff);
 a.files.set(RECONCILE_NAMES.handoff,{changed:true});
 await assert.rejects(materializeReconciliation(a.store,'claim',again),/IMMUTABLE_ARTIFACT_MISMATCH/);
});
test('expired replay handoff or changed journal binding never obtains another lease',async()=>{
 const f=fixture();await f.api.claim();f.setClock(at+150001);
 await assert.rejects(f.restart().claim(),/INITIAL_WINDOW_EXPIRED/);assert.equal(f.calls.length,1);
 f.journal.value.bindingHash='f'.repeat(64);await assert.rejects(f.restart().claim(),/JOURNAL_BINDING_CHANGED/);
});
test('actual-shaped exit75 evidence sends one fail under the new private lease and retains both lease histories',async()=>{
 const f=fixture();await f.api.claim();const input=failure(),result=await f.api.reportFailure(input),again=await f.restart().reportFailure(input);
 assert.deepEqual(result,again);assert.equal(result.ownerCheckpointInput.failureReceiptId,FAILURE);
 const sent=f.calls.filter(x=>x.path.endsWith('/fail'));assert.equal(sent.length,1);assert.equal(sent[0].body.leaseToken,NEW);
 assert.equal(f.data.original.normal.task.lease_token,OLD);assert.equal(f.data.original.normal.task.lease_until,P.normalLeaseUntil);
 assert.equal(result.normalLeaseUntil,new Date(at+600000).toISOString());assert.equal(result.recoveryRequiresNaturalExpiry,true);
 assert.equal(result.priorBlockedRunId,P.blockedRunId);for(const secret of [OLD,NEW,f.data.env.AI_TASK_BRIDGE_TOKEN])assert.ok(!JSON.stringify(result).includes(secret));
});
test('blocked native turn, absent exit75, or expired new lease cannot create WORKER_FAILED',async()=>{
 for(const change of [x=>{x.workerRun.result.meta.agentMeta.terminalReceipt.successfulToolNames=[];},
  x=>{x.observedEvidence.exitCode=0;},x=>{x.observedEvidence.secondAttemptAbsent=false;}]){
  const f=fixture();await f.api.claim();const input=failure();change(input);
  await assert.rejects(f.api.reportFailure(input),/B00105_/);assert.equal(f.calls.length,1);
 }
 const f=fixture();await f.api.claim();f.setClock(at+600001);
 await assert.rejects(f.api.reportFailure(failure()),/CURRENT_NORMAL_LEASE_EXPIRED/);assert.equal(f.calls.length,1);
});
test('uncertain or unexpected duplicate fail is never retried automatically',async()=>{
 for(const duplicate of [false,true]){
  const f=fixture({request:async(_m,p)=>{if(p.endsWith('/fail')){if(!duplicate)throw Error('synthetic lost failure response');return {accepted:true,duplicate:true,status:'FAILED',receiptId:FAILURE};}}});
  await f.api.claim();const input=failure();await assert.rejects(f.api.reportFailure(input));
  assert.equal(f.journal.value.failure.status,'FAIL_REQUESTED');
  await assert.rejects(f.restart().reportFailure(input),/FAILURE_UNCERTAIN_RECONCILE/);
  assert.equal(f.calls.filter(x=>x.path.endsWith('/fail')).length,1);
 }
});
test('changed failure replay and changed Owner artifact are rejected without another POST',async()=>{
 const f=fixture();await f.api.claim();const input=failure(),result=await f.api.reportFailure(input),a=artifacts(RECONCILE_NAMES.checkpoint);
 await assert.rejects(materializeReconciliation(a.store,'fail',result),/interruption/);
 await materializeReconciliation(a.store,'fail',await f.restart().reportFailure(input));
 assert.equal(f.calls.filter(x=>x.path.endsWith('/fail')).length,1);
 const changed=structuredClone(input),report=JSON.parse(changed.workerRun.result.payloads[0].text);report.completedStep='Changed synthetic evidence.';
 changed.workerRun.result.payloads[0].text=JSON.stringify(report);
 await assert.rejects(f.restart().reportFailure(changed),/CHANGED_FAILURE_REJECTED/);
 a.files.set(RECONCILE_NAMES.checkpoint,null);
 await assert.rejects(materializeReconciliation(a.store,'fail',result),/IMMUTABLE_ARTIFACT_MISMATCH/);
});

test('existing null or non-object journals are reconciliation errors, never absent state',async()=>{
 for(const value of [null,false,0,'',[],undefined]){
  await assert.rejects(readReconciliationJournal({readEntry:async()=>({found:true,value})}),/EXISTING_JOURNAL_INVALID/);
  if(value!==undefined){const f=fixture();f.journal.value=value;await assert.rejects(f.api.claim(),/JOURNAL_BINDING_CHANGED/);assert.equal(f.calls.length,0);assert.deepEqual(f.journal.value,value);}
 }
 assert.equal(await readReconciliationJournal({readEntry:async()=>({found:false})}),undefined);
});
