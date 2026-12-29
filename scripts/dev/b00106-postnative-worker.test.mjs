import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {preparePostnativeGeneration,canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {sealPostnativeHandoff} from './b00106-postnative-root-stage.mjs';
import {POSTNATIVE_OLD_FILE_HASHES} from './b00106-postnative-dell-stage.mjs';
import {runPostnativeWorker} from './b00106-postnative-worker.mjs';
import {fixture,gen,now} from './b00106-postnative-generation-test-fixture.mjs';

function environment(){
 const f=fixture(),p=preparePostnativeGeneration({claimBytes:canonicalBytes(f.claim),
  readbackBytes:canonicalBytes(f.readback),
  rootReleaseBytes:canonicalBytes(f.release),planBytes:canonicalBytes(f.plan),now});
 const dir=mkdtempSync(join(tmpdir(),'b006-postnative-worker-'));
 writeFileSync(join(dir,'initial-instruction.json'),p.instructionBytes);
 writeFileSync(join(dir,'handoff-seal.json'),canonicalBytes(sealPostnativeHandoff(p)));
 const model=p.instruction.sourcePlan.config.model,runId=randomUUID(),sessionId=randomUUID();
 const report={kind:'B00106_POSTNATIVE_INITIAL_REPORT',phase:'initial',generationId:gen,
  bridgeJobId:p.instruction.bridgeJobId,sourceCommit:p.instruction.sourceCommit,outcome:'BLOCKED'};
 const raw={status:'ok',runId,result:{payloads:[{text:JSON.stringify(report)}],
   meta:{agentMeta:{provider:'openai',model,
    terminalReceipt:{runId,turnId:runId,sessionId,
      terminalDisposition:'visible',rerouted:false,
      successfulToolNames:['functions.exec'],
      requested:{provider:'openai',model},
      effective:{provider:'openai',model,responseModel:model}}}}}};
 const calls=[];
 const runner=async args=>{
  calls.push(args);
  if(args[0]==='agents')return {exitCode:0,uncertain:false,
   stdout:Buffer.from(JSON.stringify([{id:'gpt02-dev',model:'openai/'+model}]))};
  if(args[0]==='agent')return {exitCode:0,uncertain:false,stdout:Buffer.from(JSON.stringify(raw))};
  throw Error('UNEXPECTED_NATIVE_COMMAND');
 };
 const params={generationId:gen,operationDir:dir,now,
  platform:'win32',env:{AI_TASK_DEV_B00106_POSTNATIVE_WORKER_EXECUTE:'true'},
  readOldHashes:async()=>POSTNATIVE_OLD_FILE_HASHES,checkSource:async()=>{},
  runNative:runner};
 return {dir,params,calls,raw,p};
}
test('one new OpenClaw gpt02-dev session is invoked with a durable DISTINCT one-shot intent',async()=>{
 const t=environment();
 try{
  const result=await runPostnativeWorker(t.params);
  assert.equal(result.kind,'B00106_POSTNATIVE_NATIVE_CAPTURE_READY');
  assert.equal(result.generationId,gen);assert.equal(result.cached,false);
  assert.equal(result.reportDisposition,'BLOCKED');
  assert.equal(result.needsIndependentObservation,true);
  assert.equal(result.receiverAckIssued,false);
  assert.equal(result.workerResultPosted,false);
  assert.equal(result.claimIssued,false);
  assert.equal(t.calls.length,2);
  assert.equal(t.calls[0][0],'agents');
  assert.equal(t.calls[1][0],'agent');
  const pos=t.calls[1].indexOf('--session-key');
  assert.equal(t.calls[1][pos+1],t.p.instruction.sessionKey);
  assert.ok(t.calls[1][pos+1].includes(gen));
  assert.equal(JSON.parse(readFileSync(join(t.dir,'initial-native-intent.json'))).generationId,gen);
  assert.deepEqual(readdirSync(t.dir).sort(),[
   'handoff-seal.json','initial-instruction.json','initial-native-intent.json',
   'initial-native.capture.json','initial-native.receipt.json','initial-native.stdout.json']);
  const again=await runPostnativeWorker(t.params);
  assert.equal(again.cached,true);
  assert.equal(t.calls.length,2,'no second native agent or agents-list call');
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('worker cannot invoke native without new runtime flag or correct generation',async()=>{
 const t=environment();try{
  await assert.rejects(runPostnativeWorker({...t.params,env:{}}),
   /B00106_POSTNATIVE_WORKER_EXECUTION_DISABLED/);
  await assert.rejects(runPostnativeWorker({...t.params,generationId:randomUUID()}),
   /B00106_POSTNATIVE_WORKER_/);
  assert.equal(t.calls.length,0);
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('wrong source, old raw SHA, expired root release or wrong model blocks before native',async()=>{
 for(const kind of ['source','old','expired','model']){
  const t=environment();try{
   let args=t.params;
   if(kind==='source')args={...args,checkSource:async()=>{throw Error('SOURCE_CHANGED')}};
   if(kind==='old')args={...args,readOldHashes:async()=>({
    ...POSTNATIVE_OLD_FILE_HASHES,'initial-native.receipt.json':'f'.repeat(64)})};
   if(kind==='expired')args={...args,now:now+500000};
   if(kind==='model')args={...args,runNative:async a=>{
    t.calls.push(a);return {exitCode:0,uncertain:false,
      stdout:Buffer.from(JSON.stringify([{id:'gpt02-dev',model:'openai/different'}]))};}};
   await assert.rejects(runPostnativeWorker(args),/SOURCE_CHANGED|B00106_POSTNATIVE_(DELL|WORKER)_/);
   assert.equal(existsSync(join(t.dir,'initial-native-intent.json')),false);
   assert.equal(t.calls.filter(a=>a[0]==='agent').length,0);
  }finally{rmSync(t.dir,{recursive:true,force:true});}
 }
});
test('malformed native response is preserved but never treated as a verified result',async()=>{
 const t=environment();try{
  const broken={...t.params,runNative:async a=>{
   t.calls.push(a);
   if(a[0]==='agents')return {exitCode:0,uncertain:false,
     stdout:Buffer.from(JSON.stringify([{id:'gpt02-dev',model:'openai/'+t.p.instruction.sourcePlan.config.model}]))};
   return {exitCode:0,uncertain:false,stdout:Buffer.from(JSON.stringify({status:'not-a-real-run'}))};
  }};
  await assert.rejects(runPostnativeWorker(broken),/B00106_POSTNATIVE_WORKER_NATIVE_PROVENANCE_UNVERIFIED/);
  assert.equal(existsSync(join(t.dir,'initial-native-intent.json')),true);
  assert.equal(existsSync(join(t.dir,'initial-native.stdout.json')),true);
  assert.equal(existsSync(join(t.dir,'initial-native.receipt.json')),false);
  await assert.rejects(runPostnativeWorker(broken),/B00106_POSTNATIVE_WORKER_NATIVE_PROVENANCE_UNVERIFIED/);
  assert.equal(t.calls.filter(a=>a[0]==='agent').length,1,'native agent must never rerun');
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
