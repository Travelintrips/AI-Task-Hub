import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {digest,verifyB006DellReclaim,stageB006DellReclaim} from './b00106-dell-reclaim-handoff.mjs';

const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const now=Date.parse('2026-12-03T12:35:00Z');
const originalFence='a'.repeat(64),newFence='b'.repeat(64),claim='529acb15-d33b-418f-8606-baee7689504c';
const custodyReceiptId='00000000-0000-4000-8000-000000000002';
const ownerReceiptId='00000000-0000-4000-8000-000000000003';
const fileNames=['initial-instruction.json','initial-reclaim-instruction.json','initial-reclaim-root-release.json','initial-reclaim-root-custody.receipt.json'];
const pack=()=>{
 const old={kind:'B00106_WORKER_INSTRUCTION',phase:'initial',operationId:BRIDGE,sourceCommit:SOURCE,
  release:{leaseExpiresAt:'2026-12-03T11:26:09Z',leaseFenceHash:originalFence}};
 const next={kind:'B00106_WORKER_INSTRUCTION',phase:'initial',operationId:BRIDGE,sourceCommit:SOURCE,
  release:{leaseExpiresAt:'2026-12-03T12:45:00Z',leaseFenceHash:newFence}};
 const oldBytes=Buffer.from(JSON.stringify(old)),newBytes=Buffer.from(JSON.stringify(next));
 const rootCustodyBytes=Buffer.from(JSON.stringify({kind:'B00106_RECLAIMED_STATE_STAGED_ONLY',
  bridgeJobId:BRIDGE,newFenceSha256:newFence,workerInvocations:0,claimsIssued:0,ackIssued:0}));
 const rootRelease={kind:'B00106_DELL_RECLAIM_HANDOFF_RELEASE',bridgeJobId:BRIDGE,sourceCommit:SOURCE,
  oldInstructionSha256:digest(oldBytes),newInstructionSha256:digest(newBytes),
  originalLeaseFenceSha256:originalFence,newLeaseFenceSha256:newFence,rootCustodyReceiptSha256:digest(rootCustodyBytes),
  originalClaimReceiptId:claim,custodianReceiptId:custodyReceiptId,ownerReceiptId,
  issuedAt:'2026-12-03T12:34:30Z',expiresAt:'2026-12-03T12:37:00Z'};
 return {originalBytes:oldBytes,newInstructionBytes:newBytes,rootCustodyBytes,rootRelease,
  files:[...fileNames],expectedOriginalSha:digest(oldBytes),now,
  validateNew:value=>assert.equal(value.release.leaseFenceHash,newFence)};
};
test('valid proof authorizes file staging only, not native execution or claim',()=>{
 const f=pack(),r=verifyB006DellReclaim(f);
 assert.equal(r.nativeExecutions,0);assert.equal(r.claimsIssued,0);assert.equal(r.oldEvidencePreserved,true);
 assert.equal(r.fence.oldInstructionSha256,digest(f.originalBytes));
 assert.equal(r.fence.newInstructionSha256,digest(f.newInstructionBytes));
});
for(const [name,mutate] of [
 ['old instruction mismatched',f=>f.expectedOriginalSha='f'.repeat(64)],
 ['old lease still valid',f=>{const x=JSON.parse(f.originalBytes);x.release.leaseExpiresAt='2026-12-03T12:40:00Z';f.originalBytes=Buffer.from(JSON.stringify(x));f.expectedOriginalSha=digest(f.originalBytes);f.rootRelease.oldInstructionSha256=f.expectedOriginalSha}],
 ['reclaim instruction changed',f=>{const x=JSON.parse(f.newInstructionBytes);x.release.leaseFenceHash='c'.repeat(64);f.newInstructionBytes=Buffer.from(JSON.stringify(x))}],
 ['old and new fence same',f=>{const x=JSON.parse(f.newInstructionBytes);x.release.leaseFenceHash=originalFence;f.newInstructionBytes=Buffer.from(JSON.stringify(x));f.rootRelease.newInstructionSha256=digest(f.newInstructionBytes);f.rootRelease.newLeaseFenceSha256=originalFence}],
 ['custody receipt changed',f=>f.rootCustodyBytes=Buffer.from('{"kind":"untrusted"}')],
 ['custody has native execution',f=>{const x=JSON.parse(f.rootCustodyBytes);x.workerInvocations=1;f.rootCustodyBytes=Buffer.from(JSON.stringify(x));f.rootRelease.rootCustodyReceiptSha256=digest(f.rootCustodyBytes)}],
 ['root release stale',f=>f.rootRelease.issuedAt='2026-12-03T12:20:00Z'],
 ['owner receipt wrong',f=>f.rootRelease.ownerReceiptId='bad'],
 ['extra native file',f=>f.files.push('initial-native-intent.json')],
 ['missing root custody',f=>f.files.pop()],
 ['missing root release',f=>delete f.rootRelease],
 ])test('fail closed: '+name,()=>{const f=pack();mutate(f);assert.throws(()=>verifyB006DellReclaim(f),/B00106_DELL_HANDOFF_/)});
test('one-time handoff preserves expired instruction and stages new file in separate protected name',async()=>{
 const f=pack(),dir=await mkdtemp(join(tmpdir(),'b006-dell-fixture-'));
 try{
  await writeFile(join(dir,fileNames[0]),f.originalBytes);
  await writeFile(join(dir,fileNames[1]),f.newInstructionBytes);
  await writeFile(join(dir,fileNames[2]),JSON.stringify(f.rootRelease));
  await writeFile(join(dir,fileNames[3]),f.rootCustodyBytes);
  const result=await stageB006DellReclaim({directory:dir,expectedOriginalSha:f.expectedOriginalSha,now,validateNew:f.validateNew});
  assert.equal(result.nativeExecutions,0);
  assert.equal(digest(await readFile(join(dir,'initial-instruction.expired-original.json'))),digest(f.originalBytes));
  assert.equal(digest(await readFile(join(dir,'initial-instruction.json'))),digest(f.newInstructionBytes));
  assert.equal(JSON.parse(await readFile(join(dir,'initial-reclaim-handoff.receipt.json'),'utf8')).ackIssued,0);
  assert.ok((await readdir(dir)).includes('initial-reclaim-handoff.intent.json'));
  await assert.rejects(()=>stageB006DellReclaim({directory:dir,expectedOriginalSha:f.expectedOriginalSha,now,validateNew:f.validateNew}),/B00106_DELL_HANDOFF_UNEXPECTED_OPERATION_FILES/);
 }finally{await rm(dir,{force:true,recursive:true})}
});
test('unexpected prior intent blocks before any rename',async()=>{
 const f=pack(),dir=await mkdtemp(join(tmpdir(),'b006-dell-fixture-'));
 try{
  await writeFile(join(dir,fileNames[0]),f.originalBytes);
  await writeFile(join(dir,fileNames[1]),f.newInstructionBytes);
  await writeFile(join(dir,fileNames[2]),JSON.stringify(f.rootRelease));
  await writeFile(join(dir,fileNames[3]),f.rootCustodyBytes);
  await writeFile(join(dir,'initial-native-intent.json'),'already ran');
  await assert.rejects(()=>stageB006DellReclaim({directory:dir,expectedOriginalSha:f.expectedOriginalSha,now,validateNew:f.validateNew}),/B00106_DELL_HANDOFF_UNEXPECTED_OPERATION_FILES/);
  assert.equal(digest(await readFile(join(dir,'initial-instruction.json'))),digest(f.originalBytes));
 }finally{await rm(dir,{force:true,recursive:true})}
});
