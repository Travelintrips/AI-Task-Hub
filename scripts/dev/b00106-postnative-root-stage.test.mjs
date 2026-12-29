import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,statSync,readdirSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stagePostnativeRoot,sealPostnativeHandoff} from './b00106-postnative-root-stage.mjs';
import {canonicalBytes,preparePostnativeGeneration} from './b00106-postnative-generation-contract.mjs';
import {fixture,gen,now,sha,token} from './b00106-postnative-generation-test-fixture.mjs';
const make=()=> {
 const dir=mkdtempSync(join(tmpdir(),'b006-postnative-root-'));
 const authorized=join(dir,'authorized'),approved=join(authorized,gen),
  previous=join(dir,'prior'),target=join(dir,'generated');
 for(const p of [authorized,approved,previous,target])mkdirSync(p,{mode:0o700});
 for(const p of [dir,authorized,approved,previous,target])chmodSync(p,0o700);
 const f=fixture(),bytesByName={
  'claim.json':canonicalBytes(f.claim),'db-readback.json':canonicalBytes(f.readback),
  'root-release.json':canonicalBytes(f.release),'plan.json':canonicalBytes(f.plan)};
 for(const [n,b] of Object.entries(bytesByName))writeFileSync(join(approved,n),b,{mode:0o600});
 const state=Buffer.from('protected fake previous journal only fixture\n');
 const snapshot=Buffer.from('protected fake diagnostic readback fixture\n');
 writeFileSync(join(previous,'state.json'),state,{mode:0o600});
 writeFileSync(join(previous,'native-initial-blocked-readback.json'),snapshot,{mode:0o600});
 const params={authorizedDir:approved,authorizedPrefix:authorized,previousDir:previous,
  targetParent:target,owner:{uid:process.getuid?.()??0,gid:process.getgid?.()??0},
  checkSource:async()=>{},expectedPreviousStateSha256:sha(state),
  expectedProtectedReadbackSha256:sha(snapshot),now};
 return {dir,authorized,approved,previous,target,params,state,snapshot,f};
};
test('root stages a token-free new generation exactly once, never rewrites prior journal',async()=>{
 const c=make();try{
  const result=await stagePostnativeRoot(c.params);
  assert.equal(result.stage,'B00106_POSTNATIVE_ROOT_HANDOFF_STAGED');
  assert.equal(result.workerInvocations,0);assert.equal(result.claimsIssued,0);
  assert.equal(result.ackIssued,0);assert.equal(result.previousPreserved,true);
  const files=readdirSync(join(c.target,gen)).sort();
  assert.deepEqual(files,['handoff-seal.json','initial-instruction.json']);
  const instruction=readFileSync(join(c.target,gen,'initial-instruction.json'));
  const seal=JSON.parse(readFileSync(join(c.target,gen,'handoff-seal.json')));
  assert.equal(seal.instructionSha256,sha(instruction));
  assert.equal(seal.grantsExecution,false);assert.equal(seal.grantsClaim,false);
  assert.equal(seal.grantsAck,false);
  assert.ok(!instruction.includes(Buffer.from(token)));
  assert.deepEqual(readFileSync(join(c.previous,'state.json')),c.state);
  assert.deepEqual(readFileSync(join(c.previous,'native-initial-blocked-readback.json')),c.snapshot);
  assert.equal(statSync(join(c.target,gen,'initial-instruction.json')).mode&0o777,0o600);
  await assert.rejects(stagePostnativeRoot(c.params),/B00106_POSTNATIVE_ROOT_GENERATION_ALREADY_STAGED/);
 }finally{rmSync(c.dir,{recursive:true,force:true});}
});
test('root refuses to use a mutated protected predecessor hash',async()=>{
 const c=make();try{
  await assert.rejects(stagePostnativeRoot({...c.params,expectedPreviousStateSha256:'f'.repeat(64)}),
   /B00106_POSTNATIVE_ROOT_PREVIOUS_NATIVE_EVIDENCE_CHANGED/);
  assert.deepEqual(readdirSync(c.target),[]);
 }finally{rmSync(c.dir,{recursive:true,force:true});}
});
test('root fails closed when prior source is no longer externally trusted',async()=>{
 const c=make();try{
  await assert.rejects(stagePostnativeRoot({...c.params,checkSource:async()=>{throw Error('FROZEN_CHANGED')}}),
   /FROZEN_CHANGED/);
  assert.deepEqual(readdirSync(c.target),[]);
 }finally{rmSync(c.dir,{recursive:true,force:true});}
});
test('root denies preexpired release without writing target',async()=>{
 const c=make();try{
  const b=canonicalBytes({...c.f.release,expiresAt:new Date(now-10).toISOString()});
  writeFileSync(join(c.approved,'root-release.json'),b,{flag:'w',mode:0o600});
  await assert.rejects(stagePostnativeRoot(c.params),/B00106_POSTNATIVE_GENERATION_/);
  assert.deepEqual(readdirSync(c.target),[]);
 }finally{rmSync(c.dir,{recursive:true,force:true});}
});
test('seal cannot be generated without explicitly nonauthorizing prepared result',()=>{
 const f=fixture();const p=preparePostnativeGeneration({claimBytes:canonicalBytes(f.claim),
  readbackBytes:canonicalBytes(f.readback),
  rootReleaseBytes:canonicalBytes(f.release),planBytes:canonicalBytes(f.plan),now});
 const s=sealPostnativeHandoff(p);
 assert.equal(s.generationId,gen);assert.equal(s.grantsExecution,false);
 assert.throws(()=>sealPostnativeHandoff({...p,grantsExecution:true}),/B00106_POSTNATIVE_ROOT_/);
});
