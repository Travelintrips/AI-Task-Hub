import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectPostNativeRecovery} from './b00106-postnative-proof.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const names=[
 'initial-instruction.json','initial-native-intent.json','initial-native.stdout.json',
 'initial-native.capture.json','initial-native.receipt.json','original.json','attempt1.json'
];
const kinds=['JOB_CREATED','JOB_CLAIMED','B00106_NO_EFFECT_VERIFIED',
 'B00106_NO_EFFECT_OWNER_APPROVED','JOB_CLAIMED','B00106_NO_EFFECT_RETRY1_VERIFIED',
 'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED','JOB_CLAIMED'];
function fixture(){
 const events=kinds.map((kind,i)=>({
  id:id(i+1),kind,sender:i===0?'OPENCLAW':
    i===2||i===5?'cst-dev-independent-source-verifier':
    i===3||i===6?'OWNER':'gpt02-dev',payload:{}
 }));
 events[2].payload={originalClaimReceiptId:events[1].id};
 events[3].payload={custodianReceiptId:events[2].id};
 events[4].payload={originalClaimReceiptId:events[1].id,ownerReceiptId:events[3].id};
 events[5].payload={currentClaimReceiptId:events[4].id};
 events[6].payload={custodianReceiptId:events[5].id};
 events[7].payload={currentClaimReceiptId:events[4].id,ownerReceiptId:events[6].id,b006NoEffectRetry1:true};
 const files=names.map((name,i)=>({name,sha256:sha('synthetic:'+name),bytes:10+i}));
 const runId='3974e24f-803f-44d5-8f92-94632e1ed161';
 return {
  batch:{jobKey:'B001-06',batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',status:'PENDING',evidenceCount:0},
  bridge:{id:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',source:'OPENCLAW',owner:'gpt02-dev',status:'RUNNING',
    callbackId:null,callbackReceivedAt:null,resultVerifiedAt:null,leaseUntil:'2026-12-03T15:54:57Z'},
  events,
  readback:{kind:'B00106_NATIVE_INITIAL_BLOCKED_READBACK',stage:'DIAGNOSTIC_READBACK_ONLY',
    scope:'CST-DEV-B001-06',bridgeId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',
    sourceCommit:'3f4fd7d8bdfd9254e987b462eb93dc56da718299',
    releaseDecision:'NO_GO',grantsClaim:false,grantsExecution:false,grantsAck:false,
    workerResultVerified:false,modelOutcome:'BLOCKED',modelFailureCode:'EXIT_CODE_OBSERVATION_MISMATCH',
    modelReportedExitCode:0,qaArtifactExitCode:65,qaArtifactFailureCode:'JSON_PARSE_ERROR',
    directQaCachedExitCode:65,directQaReadOnlyVerified:true,
    repairedAbsent:true,attempt2Absent:true,solutionAbsent:true,nativeRunId:runId,
    nativeProcesses:0,files:structuredClone(files)},
  device:{operationId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',sourceCommit:'3f4fd7d8bdfd9254e987b462eb93dc56da718299',
    nativeRunId:runId,activeNativeProcesses:0,files:structuredClone(files),unexpectedOutputPresent:false,
    originalInstructionArchived:true,newInstructionMatchesReadback:true}
 };
}
const NOW=Date.parse('2026-12-03T16:01:00Z');
test('post-native BLOCKED evidence produces a read-only NO_GO, not a retry authorization',()=>{
 const f=fixture(),snapshot=structuredClone(f);
 const r=inspectPostNativeRecovery({...f,now:NOW});
 assert.deepEqual(f,snapshot);
 assert.equal(r.decision,'NO_GO');
 assert.equal(r.historyEvents,8);
 assert.equal(r.priorClaims,3);
 assert.equal(r.requiresNewCustodian,true);
 assert.equal(r.requiresNewOwner,true);
 assert.equal(r.requiresFreshGeneration,true);
 assert.equal(r.grantsClaim,false);
 assert.equal(r.grantsWorkerExecution,false);
 assert.equal(r.grantsAck,false);
 assert.equal(r.grantsOwnerAcceptance,false);
});
const mutations=[
 ['fourth historical claim',f=>f.events.push({id:id(9),kind:'JOB_CLAIMED',sender:'gpt02-dev'})],
 ['changed original Owner',f=>f.events[3].sender='gpt02-dev'],
 ['replayed old Owner approval',f=>f.events[6].payload.custodianReceiptId=f.events[2].id],
 ['no native evidence',f=>f.readback.nativeRunId=null],
 ['native model changed to FAILED',f=>f.readback.modelOutcome='FAILED'],
 ['model report patched to 65',f=>f.readback.modelReportedExitCode=65],
 ['diagnostic elevated to an approval',f=>f.readback.grantsClaim=true],
 ['receipt SHA mismatch',f=>f.device.files[4].sha256=sha('tampered')],
 ['missing raw stdout',f=>f.device.files=f.device.files.filter(x=>x.name!=='initial-native.stdout.json')],
 ['missing QA artifact',f=>f.readback.files=f.readback.files.filter(x=>x.name!=='attempt1.json')],
 ['new repaired output',f=>f.device.unexpectedOutputPresent=true],
 ['native still running',f=>f.device.activeNativeProcesses=1],
 ['new instruction absent',f=>f.device.newInstructionMatchesReadback=false],
 ['wrong original bridge',f=>f.bridge.id=id(400)],
 ['wrong batch',f=>f.batch.batchId=id(300)],
 ['result already verified',f=>f.bridge.resultVerifiedAt=new Date(NOW).toISOString()],
 ['lease still active',f=>f.bridge.leaseUntil=new Date(NOW+2000).toISOString()],
 ['changed first claim',f=>f.events[4].payload.originalClaimReceiptId=id(999)],
 ['missing expiry',f=>f.bridge.leaseUntil=null],
 ['changed source',f=>f.readback.sourceCommit='e'.repeat(40)],
 ['missing root-readback mode',f=>f.readback.stage='OWNER_APPROVED'],
 ['different native run ID',f=>f.device.nativeRunId=id(900)],
 ['unexpected batch evidence',f=>f.batch.evidenceCount=1],
 ['missing previous archive',f=>f.device.originalInstructionArchived=false]
];
for(const [name,mutate] of mutations)test('post-native proof fails closed: '+name,()=>{
 const f=fixture();mutate(f);
 assert.throws(()=>inspectPostNativeRecovery({...f,now:NOW}),/B00106_POSTNATIVE_/);
});
