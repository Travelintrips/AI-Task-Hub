import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createB00106RootReviewNoncePort as make} from './b00106-root-review-nonce.mjs';
process.env.NODE_ENV='test';
const sourceSha256='a'.repeat(64);
const reviewRunId='12345678-1234-4234-8234-123456789abc';
const BASE_NOW=1800000000000;
const fixture=(fn)=>{
 const baseDir=mkdtempSync(join(tmpdir(),'b00106-review-nonce-'));
 let t=BASE_NOW;
 const port=()=>make({baseDir,fixture:true,now:()=>t});
 const clock=n=>{t=n};
 const facts={sourceSha256,reviewRunId};
 const files=()=>readdirSync(baseDir);
 const issue=()=>port().issueChallengeOnce(facts);
 return Promise.resolve().then(()=>fn({baseDir,port,clock,facts,files,issue})).finally(
  ()=>rmSync(baseDir,{force:true,recursive:true}));
};
test('fixed host path cannot be replaced by runtime test fixture',()=>{
 assert.throws(()=>make({baseDir:'/etc/ai-task/b00106-owner-otp',fixture:true}),
  /TEST_FIXTURE_NOT_ALLOWED|CONFIGURATION_INVALID/);
});
test('test fixture is opt-in and never an accidental production authority',async()=>{
 await fixture(async f=>{
  const was=process.env.NODE_ENV;
  process.env.NODE_ENV='production';
  try{assert.throws(()=>f.port(),/ROOT_LINUX_ISSUER_REQUIRED|TEST_FIXTURE_NOT_ALLOWED/)}
  finally{process.env.NODE_ENV=was}
 });
});
test('fresh root-host challenge persists and can be consumed only once after restart',async()=>{
 await fixture(async f=>{
  const ticket=f.issue();
  assert.match(ticket.nonce,/^[a-f0-9]{64}$/);
  assert.equal(ticket.expiresAtMs-BASE_NOW,180000);
  assert.equal(f.files().length,1);
  assert.equal(await f.port().consumeChallengeOnce(ticket),true);
  // A NEW process opening the SAME directory sees an already consumed nonce.
  assert.equal(await f.port().consumeChallengeOnce(ticket),false);
  assert.equal(f.files().length,2);
 });
});
test('two concurrent consume operations have exactly one winner',async()=>{
 await fixture(async f=>{
  const ticket=f.issue();
  const results=await Promise.all([
   f.port().consumeChallengeOnce(ticket),
   f.port().consumeChallengeOnce(ticket)]);
  assert.deepEqual(results.sort(),[false,true]);
 });
});
test('wrong SHA, run ID or random nonce cannot consume issued challenge',async()=>{
 await fixture(async f=>{
  const ticket=f.issue();
  for(const update of [
   {sourceSha256:'b'.repeat(64)},
   {reviewRunId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'},
   {nonce:'f'.repeat(64)}
  ]){
   await assert.rejects(f.port().consumeChallengeOnce({...ticket,...update}),
    /CHALLENGE_MISMATCH_OR_EXPIRED|ENOENT/);
  }
  assert.equal(f.files().length,1);
  assert.equal(await f.port().consumeChallengeOnce(ticket),true);
 });
});
test('expired root challenge never issues a consumed marker',async()=>{
 await fixture(async f=>{
  const ticket=f.issue();
  f.clock(BASE_NOW+180000);
  await assert.rejects(f.port().consumeChallengeOnce(ticket),/CHALLENGE_MISMATCH_OR_EXPIRED/);
  assert.equal(f.files().length,1);
 });
});
test('future timestamp, altered source or expanded time cannot be replayed',async()=>{
 await fixture(async f=>{
  const ticket=f.issue();
  const name=f.files()[0],file=join(f.baseDir,name);
  for(const mutation of [
   v=>({...v,sourceSha256:'b'.repeat(64)}),
   v=>({...v,expiresAtMs:v.expiresAtMs+600000}),
   v=>({...v,issuedAtMs:v.issuedAtMs+90000}),
   v=>({...v,scope:'OWNER_APPROVAL'})
  ]){
   const original=JSON.parse(readFileSync(file,'utf8'));
   writeFileSync(file,JSON.stringify(mutation(original))+'\n');
   await assert.rejects(f.port().consumeChallengeOnce(ticket),
    /CHALLENGE_MISMATCH_OR_EXPIRED/);
   writeFileSync(file,JSON.stringify(original)+'\n');
  }
  assert.equal(f.files().length,1);
 });
});
test('additional untrusted fields and malformed JSON fail closed',async()=>{
 await fixture(async f=>{
  const ticket=f.issue(),file=join(f.baseDir,f.files()[0]);
  const j=JSON.parse(readFileSync(file,'utf8'));
  writeFileSync(file,JSON.stringify({...j,ownerApprovalRecorded:true})+'\n');
  await assert.rejects(f.port().consumeChallengeOnce(ticket),/CHALLENGE_MISMATCH_OR_EXPIRED/);
  writeFileSync(file,'not json');
  await assert.rejects(f.port().consumeChallengeOnce(ticket),
   /ISSUED_FILE_UNREADABLE|ISSUED_FILE_CUSTODY_INVALID/);
  assert.equal(f.files().length,1);
 });
});
test('challenger cannot inject its own nonce or timestamp into host issuance',async()=>{
 await fixture(async f=>{
  const ticket=f.port().issueChallengeOnce({...f.facts,nonce:'f'.repeat(64),
   nowMs:BASE_NOW+100000});
  assert.notEqual(ticket.nonce,'f'.repeat(64));
  assert.equal(ticket.expiresAtMs,BASE_NOW+180000);
 });
});
test('missing root custody directory or malformed source is rejected',async()=>{
 await fixture(async f=>{
  assert.throws(()=>f.port().issueChallengeOnce({sourceSha256:'bad',
   reviewRunId}),/EXACT_SCOPED_FACTS_REQUIRED/);
  rmSync(f.baseDir,{force:true,recursive:true});
  assert.throws(()=>f.port(),/ENOENT/);
 });
});
