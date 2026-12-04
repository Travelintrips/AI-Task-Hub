import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,statSync,
 writeFileSync,chmodSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {candidateRootRelease} from './b00106-postnative-root-release-producer.mjs';
import {materializeCandidateOnce} from './b00106-postnative-root-file-publisher.mjs';
import {stagePostnativeRoot} from './b00106-postnative-root-stage.mjs';
import {fixture,gen} from './b00106-postnative-generation-test-fixture.mjs';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const user={uid:process.getuid?.()??0,gid:process.getgid?.()??0};
const make=(eventCount=13)=>{
 const root=mkdtempSync(join(tmpdir(),'b00106-root-writer-'));
 const parent=join(root,'authorized'),prev=join(root,'previous'),
  target=join(root,'generations');
 for(const name of [parent,prev,target])mkdirSync(name,{mode:0o700});
 for(const name of [root,parent,prev,target])chmodSync(name,0o700);
 const at=Date.now(),f=fixture();
 f.claim.task.lease_until=new Date(at+900000).toISOString();
 f.readback.leaseUntil=f.claim.task.lease_until;
 f.readback.observedAt=new Date(at-1000).toISOString();
 f.readback.historicalEventCount=eventCount;
 const claimBytes=canonicalBytes(f.claim),readbackBytes=canonicalBytes(f.readback),
  planBytes=canonicalBytes(f.plan);
 const candidate=candidateRootRelease({claimBytes,readbackBytes,planBytes,
  toolCommit:'a'.repeat(40),now:at,generationId:gen,
  producerVerified:true,readerVerified:true,rootVerified:true});
 const original=Buffer.from('synthetic old journal\n'),blocked=Buffer.from('synthetic readback\n');
 writeFileSync(join(prev,'state.json'),original,{mode:0o600});
 writeFileSync(join(prev,'native-initial-blocked-readback.json'),blocked,{mode:0o600});
 return {root,parent,prev,target,at,candidate,original,blocked,
  stageArgs:{authorizedDir:join(parent,gen),authorizedPrefix:parent,
   previousDir:prev,targetParent:target,owner:user,
   expectedPreviousStateSha256:sha(original),
   expectedProtectedReadbackSha256:sha(blocked),
   now:at,checkSource:async()=>{}}};
};
const cleanup=c=>rmSync(c.root,{recursive:true,force:true});
test('protected candidate files can feed existing stage without altering history',async()=>{
 const c=make();try{
  const a=await materializeCandidateOnce({candidate:c.candidate,parent:c.parent,owner:user,now:c.at});
  assert.equal(a.stage,'B00106_POSTNATIVE_ROOT_CANDIDATE_MATERIALIZED');
  assert.equal(a.grantsExecution,false);
  const folder=join(c.parent,gen);
  assert.deepEqual(readdirSync(folder).sort(),
   ['claim.json','db-readback.json','plan.json','root-release.json']);
  assert.equal(statSync(folder).mode&0o777,0o700);
  for(const [name,bytes] of Object.entries(c.candidate.files)){
   assert.deepEqual(readFileSync(join(folder,name)),bytes);
   assert.equal(statSync(join(folder,name)).mode&0o777,0o600);
  }
  const handoff=await stagePostnativeRoot(c.stageArgs);
  assert.equal(handoff.stage,'B00106_POSTNATIVE_ROOT_HANDOFF_STAGED');
  assert.equal(handoff.claimsIssued,0);assert.equal(handoff.workerInvocations,0);
  assert.deepEqual(readdirSync(join(c.target,gen)).sort(),
   ['handoff-seal.json','initial-instruction.json']);
  assert.deepEqual(readFileSync(join(c.prev,'state.json')),c.original);
  assert.deepEqual(readFileSync(join(c.prev,'native-initial-blocked-readback.json')),c.blocked);
 }finally{cleanup(c)}
});
test('generation cannot be materialized twice even if bytes are identical',async()=>{
 const c=make(11);try{
  await materializeCandidateOnce({candidate:c.candidate,parent:c.parent,owner:user,now:c.at});
  await assert.rejects(materializeCandidateOnce({candidate:c.candidate,parent:c.parent,owner:user,now:c.at}),
   e=>e.code==='EEXIST');
  assert.deepEqual(readFileSync(join(c.parent,gen,'claim.json')),c.candidate.files['claim.json']);
 }finally{cleanup(c)}
});
test('root publisher rejects candidate that tries to grant execution',async()=>{
 const c=make();try{
  await assert.rejects(materializeCandidateOnce({candidate:{...c.candidate,grantsExecution:true},
   parent:c.parent,owner:user,now:c.at}),/NOT_A_NONAUTHORIZING_CANDIDATE/);
  assert.deepEqual(readdirSync(c.parent),[]);
 }finally{cleanup(c)}
});
test('root publisher rejects noncanonical source plan before disk writes',async()=>{
 const c=make();try{
  const forged={...c.candidate,files:{...c.candidate.files,
   'plan.json':Buffer.from(JSON.stringify(JSON.parse(c.candidate.files['plan.json']))+'\n\n')}};
  await assert.rejects(materializeCandidateOnce({candidate:forged,parent:c.parent,owner:user,now:c.at}),
    /NONCANONICAL_BYTES/);
  assert.deepEqual(readdirSync(c.parent),[]);
 }finally{cleanup(c)}
});
test('root publisher fails closed when directory permissions are not 0700',async()=>{
 const c=make();try{
  chmodSync(c.parent,0o755);
  await assert.rejects(materializeCandidateOnce({candidate:c.candidate,parent:c.parent,owner:user,now:c.at}),
    /UNSAFE_DIRECTORY/);
  assert.deepEqual(readdirSync(c.parent),[]);
 }finally{cleanup(c)}
});
test('write interruption remains forensic and cannot be retried',async()=>{
 const c=make();try{
  await assert.rejects(materializeCandidateOnce({candidate:c.candidate,parent:c.parent,
   owner:user,now:c.at,beforeWrite:name=>{if(name==='db-readback.json')throw Error('FAULT_INJECTED')}}),
   /FAULT_INJECTED/);
  assert.deepEqual(readdirSync(join(c.parent,gen)),['claim.json']);
  await assert.rejects(materializeCandidateOnce({candidate:c.candidate,parent:c.parent,
   owner:user,now:c.at}),e=>e.code==='EEXIST');
 }finally{cleanup(c)}
});
test('root publisher rejects owner identity mismatch',async()=>{
 const c=make();try{
  await assert.rejects(materializeCandidateOnce({candidate:c.candidate,parent:c.parent,
   owner:{uid:user.uid+1,gid:user.gid},now:c.at}),/PRIVILEGED_CALLER_REQUIRED/);
  assert.deepEqual(readdirSync(c.parent),[]);
 }finally{cleanup(c)}
});
test('candidate buffers must remain Buffer values, not caller strings',async()=>{
 const c=make();try{
  const bad={...c.candidate,files:{...c.candidate.files,
   'claim.json':c.candidate.files['claim.json'].toString('utf8')}};
  await assert.rejects(materializeCandidateOnce({candidate:bad,parent:c.parent,owner:user,now:c.at}),
   /UNTRUSTED_BYTES/);
  assert.deepEqual(readdirSync(c.parent),[]);
 }finally{cleanup(c)}
});
test('caller buffer mutations during writing do not alter validated snapshot',async()=>{
 const c=make();try{
  const initial=Buffer.from(c.candidate.files['claim.json']);
  await materializeCandidateOnce({candidate:c.candidate,parent:c.parent,owner:user,now:c.at,
   beforeWrite:name=>{
    if(name==='claim.json')c.candidate.files['claim.json'][0]=0;
   }});
  assert.deepEqual(readFileSync(join(c.parent,gen,'claim.json')),initial);
 }finally{cleanup(c)}
});
