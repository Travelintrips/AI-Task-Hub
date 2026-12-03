import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {preparePostnativeGeneration,canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {sealPostnativeHandoff} from './b00106-postnative-root-stage.mjs';
import {verifyPostnativeDellHandoff,stagePostnativeDell,
 POSTNATIVE_OLD_FILE_HASHES} from './b00106-postnative-dell-stage.mjs';
import {fixture,gen,now,sha,token} from './b00106-postnative-generation-test-fixture.mjs';
const input=()=>{
 const f=fixture();
 const prepared=preparePostnativeGeneration({claimBytes:canonicalBytes(f.claim),
  readbackBytes:canonicalBytes(f.readback),
  rootReleaseBytes:canonicalBytes(f.release),planBytes:canonicalBytes(f.plan),now});
 const instructionBytes=prepared.instructionBytes;
 const sealBytes=canonicalBytes(sealPostnativeHandoff(prepared));
 return {f,prepared,instructionBytes,sealBytes};
};
test('token-free DELL handoff is fenced to the exact new generation and lease',()=>{
 const v=input();
 const proof=verifyPostnativeDellHandoff({...v,oldFileHashes:POSTNATIVE_OLD_FILE_HASHES},{now});
 assert.equal(proof.kind,'B00106_POSTNATIVE_DELL_HANDOFF_VERIFIED');
 assert.equal(proof.generationId,gen);
 assert.equal(proof.workerInvocations,0);
 assert.equal(proof.ackIssued,0);
 assert.ok(!v.instructionBytes.includes(Buffer.from(token)));
});
for(const [label,mutate] of [
 ['changed generation ID',v=>{const j=JSON.parse(v.instructionBytes);j.generationId='00000000-0000-4000-8000-000000000888';v.instructionBytes=canonicalBytes(j)}],
 ['forged new fence',v=>{const s=JSON.parse(v.sealBytes);s.newLeaseFenceSha256='f'.repeat(64);v.sealBytes=canonicalBytes(s)}],
 ['mutated handoff seal',v=>{const s=JSON.parse(v.sealBytes);s.ownerReceiptId='00000000-0000-4000-8000-000000000999';v.sealBytes=canonicalBytes(s)}],
 ['replaced native source',v=>{const j=JSON.parse(v.instructionBytes);j.sourceCommit='f'.repeat(40);v.instructionBytes=canonicalBytes(j)}],
 ['expired root release',v=>{const j=JSON.parse(v.instructionBytes);j.release.expiresAt=new Date(now-1).toISOString();v.instructionBytes=canonicalBytes(j)}],
 ['changed new session key',v=>{const j=JSON.parse(v.instructionBytes);j.sessionKey='batch-OLD';v.instructionBytes=canonicalBytes(j)}],
 ['changed old native capture hash',v=>{v.oldFileHashes={...POSTNATIVE_OLD_FILE_HASHES,'initial-native.receipt.json':'f'.repeat(64)}}],
 ['original operation reused',v=>{const j=JSON.parse(v.instructionBytes);j.operationDir='C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-evidence';v.instructionBytes=canonicalBytes(j)}],
 ['introduced token field',v=>{const j=JSON.parse(v.instructionBytes);j.lease_token=token;v.instructionBytes=canonicalBytes(j)}],
 ['model worker changed',v=>{const j=JSON.parse(v.instructionBytes);j.modelWorker='other';v.instructionBytes=canonicalBytes(j)}]
])test('DELL fail closed: '+label,()=>{
 const v=input();v.oldFileHashes=POSTNATIVE_OLD_FILE_HASHES;mutate(v);
 assert.throws(()=>verifyPostnativeDellHandoff(v,{now}),/B00106_POSTNATIVE_DELL_/);
});
test('disposable DELL staging creates only a new folder, preserving all seven prior files',async()=>{
 const v=input(),dir=mkdtempSync(join(tmpdir(),'b006-postnative-dell-')),
  incoming=join(dir,'handoff'),old=join(dir,'old'),newParent=join(dir,'generations');
 try{
  for(const p of [incoming,old,newParent])mkdirSync(p,{mode:0o700});
  writeFileSync(join(incoming,'initial-instruction.json'),v.instructionBytes);
  writeFileSync(join(incoming,'handoff-seal.json'),v.sealBytes);
  const previous={};const hashes={};
  for(const name of Object.keys(POSTNATIVE_OLD_FILE_HASHES)){
   const b=Buffer.from('disposable fixture '+name+'\n');
   writeFileSync(join(old,name),b);previous[name]=b;hashes[name]=sha(b);
  }
  const p={incomingDir:incoming,oldDir:old,targetParent:newParent,now,
    checkProcess:async()=>{},checkSource:async()=>{},checkTool:async()=>{},expectedOldHashes:hashes};
  const result=await stagePostnativeDell(p);
  assert.equal(result.kind,'B00106_POSTNATIVE_DELL_STAGED_ONLY');
  assert.equal(result.workerInvocations,0);
  assert.equal(result.claimsIssued,0);assert.equal(result.ackIssued,0);
  assert.deepEqual(readdirSync(join(newParent,gen)).sort(),
    ['handoff-seal.json','initial-instruction.json']);
  for(const [name,b] of Object.entries(previous))
    assert.deepEqual(readFileSync(join(old,name)),b);
  await assert.rejects(stagePostnativeDell(p),/B00106_POSTNATIVE_DELL_NEW_GENERATION_ALREADY_STAGED/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('staging rejects newly added repair output in prior operation even when otherwise valid',async()=>{
 const v=input(),dir=mkdtempSync(join(tmpdir(),'b006-postnative-dell-')),
  incoming=join(dir,'handoff'),old=join(dir,'old'),newParent=join(dir,'generations');
 try{
  for(const p of [incoming,old,newParent])mkdirSync(p,{mode:0o700});
  writeFileSync(join(incoming,'initial-instruction.json'),v.instructionBytes);
  writeFileSync(join(incoming,'handoff-seal.json'),v.sealBytes);
  const hashes={};
  for(const name of Object.keys(POSTNATIVE_OLD_FILE_HASHES)){
   const b=Buffer.from('disposable fixture '+name+'\n');writeFileSync(join(old,name),b);hashes[name]=sha(b);
  }
  writeFileSync(join(old,'repaired.json'),'tampered');
  await assert.rejects(stagePostnativeDell({incomingDir:incoming,oldDir:old,
    targetParent:newParent,now,checkProcess:async()=>{},checkSource:async()=>{},checkTool:async()=>{},
    expectedOldHashes:hashes}),/B00106_POSTNATIVE_DELL_OLD_NATIVE_ALREADY_ADVANCED/);
  assert.deepEqual(readdirSync(newParent),[]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('DELL refuses a reviewed tool checkout that changed after the root release',async()=>{
 const v=input(),dir=mkdtempSync(join(tmpdir(),'b006-postnative-tool-pin-')),
  incoming=join(dir,'handoff'),old=join(dir,'old'),newParent=join(dir,'generations');
 try{
  for(const p of [incoming,old,newParent])mkdirSync(p,{mode:0o700});
  writeFileSync(join(incoming,'initial-instruction.json'),v.instructionBytes);
  writeFileSync(join(incoming,'handoff-seal.json'),v.sealBytes);
  const hashes={};
  for(const name of Object.keys(POSTNATIVE_OLD_FILE_HASHES)){
   const b=Buffer.from('disposable fixture '+name+'\n');
   writeFileSync(join(old,name),b);hashes[name]=sha(b);
  }
  await assert.rejects(stagePostnativeDell({
   incomingDir:incoming,oldDir:old,targetParent:newParent,now,
   checkProcess:async()=>{},checkSource:async()=>{},
   checkTool:async()=>{throw Error('REVIEWED_TOOL_SHA_CHANGED')},
   expectedOldHashes:hashes
  }),/REVIEWED_TOOL_SHA_CHANGED/);
  assert.deepEqual(readdirSync(newParent),[]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
