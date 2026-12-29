import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {B00105_BATCH_ID,B00105_JOB_KEY,isB00105Target,parseB00105Admission,canUseB00105Action,prepareB00105FailureCheckpoint,
 b00105ReviewKey,isB00105ReviewConfirmed,isB00105CheckpointRecorded,isB00105FunctionalAcceptance,canLinkB00105Bridge,
 prepareB00105BridgeLink,isB00105BridgeLinked,isB00105StoredLinkConfirmed} from '../src/lib/b00105-owner-recovery.ts';
import {failedFixture,ADMISSION,SOURCE} from '../../../scripts/dev/b00105-evidence-fixture.mjs';
const hostname='dev-ai-task.cstlogistic.co.id',bridgeJobId=randomUUID(),callbackId='b00105-owner-'+bridgeJobId;
const context={hostname,owner:true,batchId:B00105_BATCH_ID,jobKey:B00105_JOB_KEY,status:'PENDING',bridgeJobId,callbackId,updatedAt:'2026-12-03T07:00:00.000Z'};
const admission={enabled:true,proposal:false,admissionId:ADMISSION},disabled={enabled:false,proposal:true,admissionId:null};
const initial=()=>failedFixture({batchId:B00105_BATCH_ID,jobKey:B00105_JOB_KEY,bridgeJobId,callbackId});
const checkpointContext={bridgeJobId,callbackId,expectedUpdatedAt:context.updatedAt,failureReceiptId:randomUUID()};
const prepare=workerRun=>prepareB00105FailureCheckpoint(JSON.stringify(workerRun),checkpointContext);
function registration(){
 return {stage:'REGISTERED',registrationReceipt:{accepted:true,created:true,task:{id:bridgeJobId,source:'OPENCLAW',
  external_id:'batch:'+B00105_BATCH_ID+':job:'+B00105_JOB_KEY,status:'QUEUED',created_at:context.updatedAt}},
 plan:{kind:'B00105_INITIAL_PLAN',batchId:B00105_BATCH_ID,jobKey:B00105_JOB_KEY,bridgeJobId,callbackId,sourceCommit:SOURCE,admissionId:ADMISSION}};
}
test('admission readback rejects ambiguous success and stays disabled without the new exact server scope',()=>{
 assert.deepEqual(parseB00105Admission(disabled),disabled);assert.deepEqual(parseB00105Admission(admission),admission);
 for(const value of [null,{},'<html>app shell</html>',{enabled:true,proposal:true,admissionId:ADMISSION},
  {...admission,admissionId:null},{...admission,admissionId:' '},{...disabled,admissionId:ADMISSION}])assert.throws(()=>parseB00105Admission(value));
 assert.equal(canUseB00105Action(context,disabled,'checkpoint'),false);
});
test('Owner controls restrict exact DEV B005 scope and active state; B004 and other jobs keep their controls',()=>{
 assert.equal(isB00105Target(hostname,B00105_BATCH_ID,B00105_JOB_KEY),true);
 assert.equal(canUseB00105Action(context,admission,'checkpoint'),true);
 assert.equal(canUseB00105Action({...context,status:'RUNNING'},admission,'checkpoint'),true);
 assert.equal(canUseB00105Action({...context,status:'FAILED'},admission,'accept'),true);
 for(const mutation of [{owner:false},{hostname:'localhost'},{hostname:'ai-task.cstlogistic.co.id'},{batchId:randomUUID()},
  {jobKey:'B001-04'},{bridgeJobId:null},{callbackId:null},{updatedAt:'invalid'}])
  for(const action of ['checkpoint','accept'])assert.equal(canUseB00105Action({...context,...mutation},admission,action),false);
 for(const status of ['FAILED','PARTIAL','PASS','BLOCKED'])assert.equal(canUseB00105Action({...context,status},admission,'checkpoint'),false);
 for(const status of ['PENDING','RUNNING','PARTIAL','PASS','BLOCKED'])assert.equal(canUseB00105Action({...context,status},admission,'accept'),false);
});
test('link entry requires an admitted exact PENDING Owner row with both link fields absent',()=>{
 const unlinked={...context,bridgeJobId:null,callbackId:null};
 assert.equal(canLinkB00105Bridge(unlinked,admission),true);
 for(const patch of [{owner:false},{jobKey:'B001-04'},{status:'RUNNING'},{status:'FAILED'},{bridgeJobId},{callbackId}])
  assert.equal(canLinkB00105Bridge({...unlinked,...patch},admission),false);
 assert.equal(canLinkB00105Bridge(unlinked,disabled),false);
});
test('registration preview copies actual UUID/callback from official receipt plus derived plan, without a registry search',()=>{
 const actual=registration(),preview=prepareB00105BridgeLink(JSON.stringify(actual),ADMISSION);
 assert.deepEqual(preview.request,{bridgeJobId,callbackId});assert.equal(preview.sourceCommit,SOURCE);assert.equal(preview.created,true);
 actual.registrationReceipt.created=false;assert.equal(prepareB00105BridgeLink(JSON.stringify(actual),ADMISSION).created,false);
 for(const change of [x=>x.stage='CLAIMED',x=>x.registrationReceipt.accepted=false,x=>x.registrationReceipt.task.id='not-real',
  x=>x.registrationReceipt.task.source='AI_CORE',x=>x.registrationReceipt.task.external_id='batch:elsewhere:job:B001-05',
  x=>x.registrationReceipt.task.status='RUNNING',x=>x.plan.bridgeJobId=randomUUID(),x=>x.plan.callbackId='different',
  x=>x.plan.admissionId='other-approval',x=>x.plan.sourceCommit='main']){
  const value=registration();change(value);assert.throws(()=>prepareB00105BridgeLink(JSON.stringify(value),ADMISSION));
 }
 assert.throws(()=>prepareB00105BridgeLink('{',ADMISSION));
 assert.throws(()=>prepareB00105BridgeLink('x'.repeat(32769),ADMISSION));
});
test('actual link response confirms identity; stored callback is confirmed only by batch refetch',()=>{
 const expected={bridgeJobId,callbackId};
 // Exact existing route shape: callback is not in RETURNING, so do not require it here.
 const response={linked:true,job:{job_key:B00105_JOB_KEY,bridge_job_id:bridgeJobId}};
 assert.equal(isB00105BridgeLinked(response,expected),true);
 for(const value of [null,{}, {...response,linked:false}, {...response,job:{...response.job,job_key:'B001-04'}},
  {...response,job:{...response.job,bridge_job_id:randomUUID()}}])assert.equal(isB00105BridgeLinked(value,expected),false);
 assert.equal(isB00105StoredLinkConfirmed(context,expected),true);
 for(const patch of [{callbackId:null},{callbackId:'wrong'},{bridgeJobId:null},{bridgeJobId:randomUUID()},{jobKey:'B001-04'}])
  assert.equal(isB00105StoredLinkConfirmed({...context,...patch},expected),false);
});
test('native FAILED preview preserves exact payload and projected receipt; never invents values from prose',async()=>{
 const x=initial();x.workerRun.result.meta.privateFixture='drop me';x.workerRun.result.payloads[0].privateFixture='drop me';
 const result=await prepare(x.workerRun);
 assert.equal(result.runId,x.workerRun.runId);assert.equal(result.request.failureReceiptId,checkpointContext.failureReceiptId);
 assert.equal(result.request.workerRun.result.payloads[0].text,x.workerRun.result.payloads[0].text);
 assert.deepEqual(result.command,x.report.command);assert.equal(result.commandHash,x.report.commandHash);
 assert.equal(result.completedStep,x.report.completedStep);assert.deepEqual(result.evidenceFile,x.report.evidenceFile);
 assert.equal(result.request.workerRun.result.meta.privateFixture,undefined);assert.equal(result.request.workerRun.result.payloads[0].privateFixture,undefined);
 await assert.rejects(()=>prepareB00105FailureCheckpoint('FAILED but fixed',checkpointContext));
 await assert.rejects(()=>prepareB00105FailureCheckpoint(JSON.stringify(x.workerRun),{...checkpointContext,failureReceiptId:'b00105-worker-failed:'+x.workerRun.runId}));
});
test('native identity, successful tools and bounded payload must remain unchanged',async()=>{
 for(const change of [x=>x.status='error',x=>x.runId=randomUUID(),x=>x.result.meta.agentMeta.terminalReceipt.rerouted=true,
  x=>x.result.meta.agentMeta.terminalReceipt.successfulToolNames=[],x=>x.result.meta.agentMeta.terminalReceipt.successfulToolNames=Array(21).fill('read'),
  x=>x.result.meta.agentMeta.terminalReceipt.successfulToolNames=['bad tool'],x=>x.result.payloads.push({text:'{}'}),
  x=>x.result.payloads[0].text='x'.repeat(6001)]){
  const x=initial().workerRun;change(x);await assert.rejects(()=>prepare(x));
 }
});
test('failure preview rejects wrong scope, nontransient failure, unsupported fields and changed command hash',async()=>{
 const mutations=[r=>r.outcome='PASS',r=>r.jobKey='B001-04',r=>r.callbackId='wrong',r=>r.operationId=randomUUID(),
  r=>r.failure.classification='PERMISSION',r=>r.failure.exitCode=0,r=>r.sourceCommit='main',r=>r.completedStep='',
  r=>r.remainingStep='x'.repeat(501),r=>r.evidence=['x'.repeat(241)],r=>r.command.args.push('--unapproved'),
  r=>r.command.cwd='C:\\other',r=>r.commandHash='f'.repeat(64),r=>r.evidenceFile.path='C:\\outside.json',
  r=>r.evidenceFile.sha256='unknown',r=>r.extra='unexpected',r=>r.failure.extra='unexpected'];
 for(const change of mutations){
  const x=initial().workerRun,r=JSON.parse(x.result.payloads[0].text);change(r);x.result.payloads[0].text=JSON.stringify(r);
  await assert.rejects(()=>prepare(x));
 }
});
test('confirmation binds exact report, official failure receipt, current context and admission; stale async preview cannot submit',()=>{
 const raw=JSON.stringify(initial().workerRun),id=checkpointContext.failureReceiptId,key=b00105ReviewKey(raw,id,context,ADMISSION);
 assert.equal(isB00105ReviewConfirmed(key,key,key),true);assert.equal(isB00105ReviewConfirmed(null,key,key),false);
 assert.equal(isB00105ReviewConfirmed(key,key,null),false);
 for(const changed of [b00105ReviewKey(raw+' ',id,context,ADMISSION),b00105ReviewKey(raw,randomUUID(),context,ADMISSION),
  b00105ReviewKey(raw,id,{...context,updatedAt:'2026-12-03T08:00:00Z'},ADMISSION),b00105ReviewKey(raw,id,{...context,status:'FAILED'},ADMISSION),
  b00105ReviewKey(raw,id,{...context,callbackId:'wrong'},ADMISSION),b00105ReviewKey(raw,id,context,'new-admission')]){
  assert.equal(isB00105ReviewConfirmed(key,changed,key),false);
  assert.equal(isB00105ReviewConfirmed(changed,changed,key),false);
 }
});
test('checkpoint receipt must match actual run and admission; fixture/test success is never accepted as PASS',()=>{
 const x=initial(),response={recorded:true,duplicate:false,jobKey:B00105_JOB_KEY,status:'FAILED',runId:x.workerRun.runId,
  failureProofHash:'c'.repeat(64),evidenceCount:2,updatedAt:context.updatedAt,admissionId:ADMISSION};
 assert.equal(isB00105CheckpointRecorded(response,x.workerRun.runId,ADMISSION),true);
 for(const patch of [{recorded:false},{status:'PASS'},{jobKey:'B001-04'},{runId:randomUUID()},{admissionId:'other'},
  {failureProofHash:'unknown'},{evidenceCount:0},{updatedAt:'invalid'},{duplicate:undefined}])
  assert.equal(isB00105CheckpointRecorded({...response,...patch},x.workerRun.runId,ADMISSION),false);
 const accepted={accepted:true,alreadyAccepted:false,jobKey:B00105_JOB_KEY,status:'PASS',acceptanceKind:'FUNCTIONAL'};
 assert.equal(isB00105FunctionalAcceptance(accepted),true);
 for(const patch of [{acceptanceKind:'AUDIT'},{jobKey:'B001-04'},{status:'FAILED'},{accepted:false},{alreadyAccepted:undefined}])
  assert.equal(isB00105FunctionalAcceptance({...accepted,...patch}),false);
 assert.equal(isB00105FunctionalAcceptance({tests:14,passed:14}),false);
});
test('Owner actions use generated app-auth client, explicit confirmation and no worker/ACK transport',async()=>{
 const source=await readFile(new URL('../src/components/b00105-owner-recovery.tsx',import.meta.url),'utf8');
 for(const op of ['getB00105FailedRecoveryAdmission','linkAutonomousBatchJobBridge','recordB00105FailureCheckpoint','acceptB00105FunctionalRecovery'])assert.ok(source.includes(op));
 assert.doesNotMatch(source,/getStoredToken|localStorage|Authorization|\bfetch\(/);
 assert.doesNotMatch(source,/failed-recovery-claim|failed-recovery-result|\/ack|AI_TASK_.*TOKEN/);
 assert.match(source,/retry: false/);assert.match(source,/setConfirmed\(null\)/);assert.match(source,/setLinkConfirmed\(null\)/);
});
