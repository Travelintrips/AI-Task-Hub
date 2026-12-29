import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyPostnativeServerPreflight as verify} from './b00106-postnative-server-preflight.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';

const token='00000000-0000-4000-8000-000000000011';
const u=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const sha=x=>createHash('sha256').update(x).digest('hex');
const keys=['instructionBytes','sealBytes','nativeIntentBytes','rawBytes','captureBytes',
 'nativeReceiptBytes','qaIntentBytes','originalBytes','artifactBytes'];
const at='2026-12-04T00:00:00.000Z';
function fixture(outcome='FAILED'){
 return {
  now:Date.parse(at)+1000,
  observation:{
   kind:'B00106_POSTNATIVE_INITIAL_EVIDENCE_OBSERVED',version:1,
   bridgeJobId:B006_RECLAIM_BRIDGE,batchId:B006_RECLAIM_BATCH,
   generationId:u(1),oldNativeRunId:POSTNATIVE_RUN,newNativeRunId:u(2),
   sessionId:'separate-generation-session',phase:'initial',
   modelOutcome:outcome,modelReportedExitCode:outcome==='FAILED'?65:0,
   actualIndependentQaExitCode:65,qaFailureCode:'JSON_PARSE_ERROR',
   nativeTerminalObserved:true,nativeToolChildExitVerified:false,
   originalNativePreserved:true,evidenceHashes:Object.fromEntries(keys.map(k=>[k,sha(k)])),
   observedAt:at,forensicReadbackAfterLease:false,
   provisionalFailure:outcome==='FAILED',grantsClaim:false,
   grantsExecution:false,grantsResult:false,grantsAck:false,releaseDecision:'NO_GO'
  },
  dbReadback:{
   kind:'B00106_POSTNATIVE_INDEPENDENT_DB_READBACK',
   bridgeId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE,
   batchId:B006_RECLAIM_BATCH,jobKey:'B001-06',status:'RUNNING',
   owner:'gpt02-dev',source:'OPENCLAW',leaseFenceSha256:sha(token),
   leaseUntil:'2026-12-04T00:10:00.000Z',claimEventId:'claimed:'+token,
   claimReceiptId:u(3),thirdClaimReceiptId:u(4),custodianReceiptId:u(5),
   ownerReceiptId:u(6),historicalEventCount:11,priorNativeRunId:POSTNATIVE_RUN,
   callbackRecorded:false,resultRecorded:false,ackRecorded:false,observedAt:at
  }
 };
}
for(const outcome of ['FAILED','BLOCKED'])test('preflight '+outcome+' is read-only NO_GO',()=>{
 const r=verify(fixture(outcome));
 assert.equal(r.releaseDecision,'NO_GO');
 for(const key of ['grantsClaim','grantsExecution','grantsResult','grantsAck',
 'workerFailureAccepted','nativeToolChildExitVerified','dbReadbackAuthenticated'])
  assert.equal(r[key],false);
});
test('preflight preserves unknown BLOCKED native tool exit as null without result authority',()=>{
 const f=fixture('BLOCKED');f.observation.modelReportedExitCode=null;
 const r=verify(f);
 assert.equal(r.releaseDecision,'NO_GO');
 assert.equal(r.nativeToolChildExitVerified,false);
 assert.equal(r.workerFailureAccepted,false);
 assert.equal(r.grantsAck,false);
});
test('renewed 13-event preflight remains NO_GO and grants no result or ACK',()=>{
 const f=fixture();
 f.dbReadback.historicalEventCount=13;
 const out=verify(f);
 assert.equal(out.releaseDecision,'NO_GO');
 assert.equal(out.dbReadbackAuthenticated,false);
 assert.equal(out.nativeToolChildExitVerified,false);
 assert.equal(out.grantsClaim,false);
 assert.equal(out.grantsResult,false);
 assert.equal(out.grantsAck,false);
});
for(const count of [10,12,14,15])test('reject unsupported preflight event count '+count,()=>{
 const f=fixture();f.dbReadback.historicalEventCount=count;
 assert.throws(()=>verify(f),/B00106_POSTNATIVE_SERVER_PREFLIGHT_/);
});
const cases=[
 ['forged PASS',f=>f.observation.modelOutcome='PASS'],
 ['BLOCKED exit text instead of number',f=>{f.observation.modelOutcome='BLOCKED';f.observation.provisionalFailure=false;f.observation.modelReportedExitCode='completed'}],
 ['BLOCKED exit outside range',f=>{f.observation.modelOutcome='BLOCKED';f.observation.provisionalFailure=false;f.observation.modelReportedExitCode=999}],
 ['promoted result',f=>f.observation.grantsResult=true],
 ['promoted ACK',f=>f.observation.grantsAck=true],
 ['forged native child exit proof',f=>f.observation.nativeToolChildExitVerified=true],
 ['native run reused',f=>f.observation.newNativeRunId=POSTNATIVE_RUN],
 ['old run changed',f=>f.observation.oldNativeRunId=u(7)],
 ['unexpected hash key',f=>f.observation.evidenceHashes.extra='a'.repeat(64)],
 ['wrong hash',f=>f.observation.evidenceHashes.rawBytes='not a hash'],
 ['outcome inconsistency',f=>f.observation.provisionalFailure=false],
 ['wrong DB batch',f=>f.dbReadback.batchId=u(8)],
 ['forged claim fence',f=>f.dbReadback.leaseFenceSha256='f'.repeat(64)],
 ['masked claim event',f=>f.dbReadback.claimEventId='claimed:'+u(9)],
 ['missing owner receipt',f=>f.dbReadback.ownerReceiptId=null],
 ['post-result readback',f=>f.dbReadback.resultRecorded=true],
 ['post-ACK readback',f=>f.dbReadback.ackRecorded=true],
 ['stale independent readback',f=>f.now+=31000],
 ['future observation timestamp',f=>f.observation.observedAt='2026-12-05T00:00:00.000Z'],
 ['additional observer field',f=>f.observation.adminApproved=true]
];
for(const [name,mutate] of cases)test('fail closed: '+name,()=>{
 const f=fixture();mutate(f);
 assert.throws(()=>verify(f),/B00106_POSTNATIVE_SERVER_PREFLIGHT_/);
});
