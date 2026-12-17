import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {preparePostnativeGeneration,canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {sealPostnativeHandoff} from './b00106-postnative-root-stage.mjs';
import {POSTNATIVE_OLD_FILE_HASHES} from './b00106-postnative-dell-stage.mjs';
import {makePostnativeNativeIntent,runPostnativeQa} from './b00106-postnative-qa-child.mjs';
import {runB006Qa} from './b00106-qa-operation.mjs';
import {fixture,now,gen,sha} from './b00106-postnative-generation-test-fixture.mjs';

function make(){
 const f=fixture(),p=preparePostnativeGeneration({claimBytes:canonicalBytes(f.claim),
  readbackBytes:canonicalBytes(f.readback),rootReleaseBytes:canonicalBytes(f.release),
  planBytes:canonicalBytes(f.plan),now});
 const dir=mkdtempSync(join(tmpdir(),'b00106-postnative-new-'));
 const instruction=p.instructionBytes,seal=canonicalBytes(sealPostnativeHandoff(p));
 writeFileSync(join(dir,'initial-instruction.json'),instruction);
 writeFileSync(join(dir,'handoff-seal.json'),seal);
 const intent=makePostnativeNativeIntent({instructionBytes:instruction,sealBytes:seal});
 writeFileSync(join(dir,'initial-native-intent.json'),canonicalBytes(intent));
 const auth={generationId:gen,operationDir:dir,platform:'win32',
  env:{AI_TASK_DEV_B00106_POSTNATIVE_QA_EXECUTE:'true'},now,
  readOldHashes:async()=>POSTNATIVE_OLD_FILE_HASHES,
  checkSource:async()=>{},qaImpl:runB006Qa};
 return {dir,auth,intent,instruction,seal};
}
test('new QA initial executes only within distinct generated directory and yields real parser failure 65',async()=>{
 const f=make();
 try{
  const outcome=await runPostnativeQa(f.auth);
  assert.equal(outcome.exitCode,65);
  assert.equal(outcome.artifact.kind,'B00106_QA_FAILURE');
  assert.equal(outcome.artifact.failureCode,'JSON_PARSE_ERROR');
  assert.equal(outcome.cached,false);
  assert.equal(outcome.generationId,gen);
  assert.equal(outcome.newOperationDir,f.dir);
  const original=readFileSync(join(f.dir,'original.json'));
  const initial=readFileSync(join(f.dir,'attempt1.json'));
  assert.equal(outcome.artifact.inputSha256,sha(original));
  const priorHash=sha(initial);
  const cached=await runPostnativeQa(f.auth);
  assert.equal(cached.exitCode,65);
  assert.equal(cached.cached,true);
  assert.equal(sha(readFileSync(join(f.dir,'attempt1.json'))),priorHash);
  assert.equal(existsSync(join(f.dir,'solution.json')),false);
  assert.equal(existsSync(join(f.dir,'repaired.json')),false);
  assert.equal(existsSync(join(f.dir,'attempt2.json')),false);
 }finally{rmSync(f.dir,{recursive:true,force:true});}
});
test('new generation cannot start native QA without an explicit new native intent',async()=>{
 const f=make();
 try{
  writeFileSync(join(f.dir,'initial-native-intent.json'),
    canonicalBytes({...f.intent,sessionKey:'OLD_SESSION'}));
  await assert.rejects(runPostnativeQa(f.auth),/B00106_POSTNATIVE_QA_NEW_NATIVE_ONCE_INTENT_MISSING_OR_CHANGED/);
  assert.equal(existsSync(join(f.dir,'attempt1.json')),false);
 }finally{rmSync(f.dir,{recursive:true,force:true});}
});
test('wrong generation ID or disabled feature never runs QA',async()=>{
 const f=make();
 try{
  await assert.rejects(runPostnativeQa({...f.auth,generationId:
   '00000000-0000-4000-8000-000000000777'}),/B00106_POSTNATIVE_QA_TARGET_GENERATION_ID_CHANGED/);
  await assert.rejects(runPostnativeQa({...f.auth,env:{}}),
   /B00106_POSTNATIVE_QA_NEW_GENERATION_EXECUTION_DISABLED/);
  assert.equal(existsSync(join(f.dir,'attempt1.json')),false);
 }finally{rmSync(f.dir,{recursive:true,force:true});}
});
test('changed frozen source, mutated old evidence or expired lease are hard failures',async()=>{
 const f=make();
 try{
  await assert.rejects(runPostnativeQa({...f.auth,checkSource:async()=>{throw Error('SOURCE_MISMATCH')}}),
   /SOURCE_MISMATCH/);
  await assert.rejects(runPostnativeQa({...f.auth,readOldHashes:async()=>({
    ...POSTNATIVE_OLD_FILE_HASHES,'original.json':'f'.repeat(64)})}),
    /B00106_POSTNATIVE_DELL_OLD_NATIVE_BYTES_CHANGED/);
  await assert.rejects(runPostnativeQa({...f.auth,now:now+600000}),
    /B00106_POSTNATIVE_DELL_RELEASE_OR_LEASE_EXPIRED/);
  assert.equal(existsSync(join(f.dir,'attempt1.json')),false);
 }finally{rmSync(f.dir,{recursive:true,force:true});}
});
test('bad fake QA result cannot be promoted to real initial failure',async()=>{
 const f=make();
 try{
  await assert.rejects(runPostnativeQa({...f.auth,qaImpl:async()=>({
    exitCode:0,artifact:{kind:'B00106_QA_SUCCESS',failureCode:'NONE'}})}),
    /B00106_POSTNATIVE_QA_NEW_GENERATION_QA_NOT_OBSERVED/);
  assert.equal(existsSync(join(f.dir,'attempt1.json')),false);
 }finally{rmSync(f.dir,{recursive:true,force:true});}
});
