import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {inspectNativeNoEffect,inspectExactG3NativeNoEffect,inspectNativeNoEffectFromPriorClaim,inspectExactG3NativeNoEffectFromPriorClaim,NOEFFECT_NAMES} from './b00106-generation3-noeffect.mjs';
import {canonicalJson,evidenceHash,scopeFor,releaseContext,artifactPath,B006_WORKER,parseInitialFailure} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
const enc=x=>Buffer.from(canonicalJson(x)+'\n');
function fixture(change=()=>{}){
 const id=generation3Identity(),scope=scopeFor(id.bridgeJobId),now=Date.now();
 const config={sourceCommit:'1'.repeat(40),releaseId:'fixture-only',provider:'openai',model:'qa-model',node:'C:\\qa\\node.exe'};
 const reservation={successorId:id.bridgeJobId,parentBridgeId:id.parentBridgeId,reservationSha256:'a'.repeat(64)};
 const claimTask={id:id.bridgeJobId,owner:B006_WORKER,status:'RUNNING',lease_token:randomUUID(),lease_until:new Date(now+600000).toISOString()};
 const release=releaseContext({scope,phase:'initial',config,task:claimTask,issuedAt:new Date(now).toISOString(),now});
 const instruction={kind:'B00106_WORKER_INSTRUCTION',phase:'initial',...scope,config,release,successorReservation:reservation};
 const preflight={fixtureOnly:false,...reservation,config,bridgeStatus:'RUNNING',eventCount:2,leaseExpiresAt:claimTask.lease_until,proofs:{}};
 const report={kind:'B00106_FAILED_ATTEMPT',...scope,phase:'initial',outcome:'BLOCKED',failureCode:'BYTE_EVIDENCE_SOURCE_COMMIT_MISSING',
  reason:'synthetic',sourceCommit:config.sourceCommit,commandExecuted:false,exitCode:null,artifact:{path:artifactPath(scope,'attempt1.json'),sha256:null},inputSha256:null,requiredAction:'synthetic'};
 const runId=randomUUID(),sessionId=randomUUID(),terminalReceipt={runId,turnId:runId,sessionId,terminalDisposition:'visible',rerouted:false,
  successfulToolNames:[],requested:{provider:'openai',model:config.model},effective:{provider:'openai',model:config.model,responseModel:config.model}};
 const v={config,reservation,instruction,claimTask,preflight,now:now+700000,report,terminalReceipt,directoryEntries:[...NOEFFECT_NAMES]};
 change(v);
 const raw=enc({status:'ok',runId,result:{payloads:[{text:JSON.stringify(report)}],meta:{agentMeta:{provider:'openai',model:config.model,terminalReceipt}}}});
 const ib=enc(instruction),intent={kind:'B00106_NATIVE_ONCE_INTENT',phase:'initial',operationId:id.bridgeJobId,sourceCommit:config.sourceCommit,
  releaseHash:release.releaseHash,instructionHash:evidenceHash(ib)};
 const cap={...intent,kind:'B00106_NATIVE_CAPTURE',exitCode:0,uncertain:false,stdoutSha256:evidenceHash(raw)};
 const bytes=[ib,enc(intent),enc(cap),raw];
 return {...v,bundle:{kind:'B00106_G3_NATIVE_NOEFFECT_BYTES_V1',directoryEntries:v.directoryEntries,
  files:Object.fromEntries(NOEFFECT_NAMES.map((name,n)=>[name,bytes[n].toString('base64')]))}};
}
test('new synthetic pre-execution classifier is non-authorizing and deterministic on existing reservation',()=>{
 const v=fixture(),p=inspectNativeNoEffect(v);
 assert.equal(p.classification,'REPORTED_PRE_EXECUTION_BLOCKED');
 assert.equal(p.reservationSha256,v.reservation.reservationSha256);
 for(const k of ['grantsReservation','grantsClaim','grantsExecution','grantsAck','independentOriginAuthenticated'])assert.equal(p[k],false);
 assert.deepEqual(inspectNativeNoEffect(v),p);
 assert.throws(()=>inspectExactG3NativeNoEffect(v),/INCIDENT_CHANGED/);
 const raw=JSON.parse(Buffer.from(v.bundle.files[NOEFFECT_NAMES[3]],'base64'));
 assert.throws(()=>parseInitialFailure({workerRun:raw,observation:{}},scopeFor(v.reservation.successorId),v.config),/NATIVE_EXECUTION_REQUIRED/);
});
test('no-effect classification rejects native command, tools, unknown outcome or QA evidence',()=>{
 for(const change of [
  v=>v.report.commandExecuted=true,v=>v.report.exitCode=65,v=>v.report.artifact.sha256='a'.repeat(64),
  v=>v.report.inputSha256='a'.repeat(64),v=>v.report.failureCode='UNKNOWN',v=>v.report.outcome='FAILED',
  v=>v.terminalReceipt.successfulToolNames.push('exec'),v=>v.terminalReceipt.rerouted=true,
  v=>v.directoryEntries.push('attempt1.json'),v=>v.directoryEntries.push('initial-intent.json'),
  v=>v.directoryEntries.push('initial-native.receipt.json')
 ])assert.throws(()=>inspectNativeNoEffect(fixture(change)),/B00106_/);
});
test('no-effect classification rejects live lease, advanced ledger, wrong reservation, fixture readback or changed evidence',()=>{
 for(const change of [
  v=>v.now=Date.parse(v.claimTask.lease_until)-1,v=>v.preflight.eventCount=3,v=>v.preflight.proofs.failure={},
  v=>v.preflight.fixtureOnly=true,v=>v.preflight.bridgeStatus='BLOCKED',v=>v.preflight.reservationSha256='b'.repeat(64),
  v=>v.claimTask.lease_token=randomUUID(),v=>v.claimTask.owner='wrong'
 ])assert.throws(()=>inspectNativeNoEffect(fixture(change)),/B00106_/);
 const v=fixture();v.bundle.files[NOEFFECT_NAMES[3]]=enc({changed:true}).toString('base64');
 assert.throws(()=>inspectNativeNoEffect(v),/CAPTURE/);
});

test('observer fingerprint binds no-effect bytes without lease token, rejects stale or changed readback',()=>{
 const v=fixture(),priorClaim={kind:'B00106_G3_PRIOR_CLAIM_READBACK_V1',reservationSha256:v.reservation.reservationSha256,successorId:v.reservation.successorId,
 receiptId:randomUUID(),oldClaimReceiptId:randomUUID(),oldLeaseFenceHash:evidenceHash(v.claimTask.lease_token),oldLeaseExpiresAt:v.claimTask.lease_until,
 observedAt:new Date(v.now-100).toISOString(),eventCount:2,rootCustodyVerified:false,independentDbAuthenticated:false,
 grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
 const {claimTask,preflight,...input}=v;
 assert.deepEqual(inspectNativeNoEffectFromPriorClaim({...input,priorClaim}),inspectNativeNoEffect(v));
 for(const patch of [{oldLeaseFenceHash:'c'.repeat(64)},{eventCount:3},{observedAt:new Date(v.now-16000).toISOString()},{grantsClaim:true},{oldLeaseExpiresAt:new Date(v.now+100).toISOString()}])
  assert.throws(()=>inspectNativeNoEffectFromPriorClaim({...input,priorClaim:{...priorClaim,...patch}}),/B00106_/);
 assert.throws(()=>inspectExactG3NativeNoEffectFromPriorClaim({...input,priorClaim}),/INCIDENT_CHANGED/);
});
test('native no-effect protected receiver readback denies ordinary test and injected contexts',async()=>{
 const {readAuthenticatedGeneration3NativeNoEffect}=await import('./b00106-generation3-native-noeffect-root.mjs');
 await assert.rejects(readAuthenticatedGeneration3NativeNoEffect(),/DEFAULT_OFF/);
 await assert.rejects(readAuthenticatedGeneration3NativeNoEffect({bundle:{}}),/DEFAULT_OFF/);
});
