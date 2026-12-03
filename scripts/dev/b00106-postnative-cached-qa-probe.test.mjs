import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,existsSync,
  rmSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {runCachedPostnativeQa} from './b00106-postnative-cached-qa-probe.mjs';
import {fixtureEvidence} from './b00106-postnative-observer-fixture.mjs';
import {POSTNATIVE_OLD_FILE_HASHES} from './b00106-postnative-dell-stage.mjs';
import {runB006Qa} from './b00106-qa-operation.mjs';
import {gen} from './b00106-postnative-generation-test-fixture.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const mapping={
 'initial-instruction.json':'instructionBytes',
 'handoff-seal.json':'sealBytes',
 'initial-native-intent.json':'nativeIntentBytes',
 'initial-native.stdout.json':'rawBytes',
 'initial-native.capture.json':'captureBytes',
 'initial-native.receipt.json':'nativeReceiptBytes',
 'initial-intent.json':'qaIntentBytes',
 'original.json':'originalBytes','attempt1.json':'artifactBytes'
};
async function input(){
 const f=await fixtureEvidence();
 const dir=mkdtempSync(join(tmpdir(),'b006-postnative-cached-probe-'));
 const before={};
 for(const [n,key] of Object.entries(mapping)){
   writeFileSync(join(dir,n),f.input[key],{mode:0o600});
   before[n]=sha(f.input[key]);
 }
 let calls=0;
 const qaImpl=async x=>{calls++;return runB006Qa(x)};
 const options={generationId:gen,operationDir:dir,platform:'win32',
   env:{AI_TASK_DEV_B00106_POSTNATIVE_CACHED_QA_OBSERVE:'true'},
   checkSource:async()=>{},readOldHashes:async()=>({...POSTNATIVE_OLD_FILE_HASHES}),
   qaImpl};
 return {dir,before,options,get calls(){return calls}};
}
test('independent forensic child reads complete immutable QA AFTER lease expiration without effect',async()=>{
 const t=await input();
 try{
  const r=await runCachedPostnativeQa(t.options);
  assert.equal(r.kind,'B00106_POSTNATIVE_GENERATION_QA_OBSERVED');
  assert.equal(r.cached,true);assert.equal(r.exitCode,65);
  assert.equal(r.artifact.failureCode,'JSON_PARSE_ERROR');
  assert.equal(r.forensicCachedReadback,true);assert.equal(r.noNewEffect,true);
  assert.equal(r.originalOperationDirUnchanged,true);
  assert.equal(t.calls,1);
  assert.deepEqual(readdirSync(t.dir).sort(),Object.keys(mapping).sort());
  for(const [n,hash] of Object.entries(t.before))
    assert.equal(sha(readFileSync(join(t.dir,n))),hash);
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('no QA artifact means cached-only probe is denied BEFORE touching frozen QA',async()=>{
 const t=await input();try{
  unlinkSync(join(t.dir,'attempt1.json'));
  await assert.rejects(runCachedPostnativeQa(t.options),
   /B00106_POSTNATIVE_CACHED_QA_NO_PREEXISTING_COMPLETE_NATIVE_AND_QA/);
  assert.equal(t.calls,0);
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('the independent probe denies noncached native QA invocation or changed output',async()=>{
 const t=await input();try{
  await assert.rejects(runCachedPostnativeQa({...t.options,qaImpl:async x=>{
    t.options.qaImpl(x);
    return {exitCode:65,cached:false,artifact:{kind:'B00106_QA_FAILURE',
      failureCode:'JSON_PARSE_ERROR'},originalSha256:t.before['original.json'],
      artifactSha256:t.before['attempt1.json']};
  }}),/B00106_POSTNATIVE_CACHED_QA_NONCACHED_QA_EFFECT_DENIED/);
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('no independent forensic authorization flag or changed DELL source stops before QA',async()=>{
 const t=await input();try{
  await assert.rejects(runCachedPostnativeQa({...t.options,env:{}}),
   /B00106_POSTNATIVE_CACHED_QA_CACHED_ONLY_PROBE_DISABLED/);
  await assert.rejects(runCachedPostnativeQa({...t.options,
    checkSource:async()=>{throw Error('SOURCE_CHANGED')}}),/SOURCE_CHANGED/);
  assert.equal(t.calls,0);
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('post-native cached observer must not read the original bridge operation directory',async()=>{
 const t=await input();try{
  await assert.rejects(runCachedPostnativeQa({...t.options,
    generationId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c'}),
    /B00106_POSTNATIVE_CACHED_QA_CACHED_ONLY_PROBE_DISABLED/);
  assert.equal(t.calls,0);
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});

test('Windows directly measures a synthetic Node exit65 without a PowerShell wrapper',
 {skip:process.platform!=='win32'},async()=>{
 const {spawnSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'b006-forensic-exit65-'));
 try{
  const child=join(dir,'synthetic-exit65.cjs');
  writeFileSync(child,'process.exit(65);\n');
  const result=spawnSync(process.execPath,[child],{
   shell:false,windowsHide:true,timeout:15000,
   encoding:'utf8',maxBuffer:131072});
  assert.equal(result.error,undefined);
  assert.equal(result.signal,null);
  assert.equal(result.status,65);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
