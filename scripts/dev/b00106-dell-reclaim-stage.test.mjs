import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateDellStage,stageReclaimedInstruction} from './b00106-dell-reclaim-stage.mjs';
import {B006_SOURCE_FILES,sourceManifest,workerInstruction} from './b00106-openai-solution-orchestration.mjs';
import {scopeFor,canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c',SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const sha=b=>createHash('sha256').update(b).digest('hex');
const raw=x=>Buffer.from(canonicalJson(x)+'\n');
const NOW=Date.parse('2026-12-03T12:27:00Z');
function fixture(){
 const manifest=sourceManifest(SOURCE,Object.fromEntries(B006_SOURCE_FILES.map(p=>[p,Buffer.from('fixture-'+p)])));
 const config={sourceCommit:SOURCE,releaseId:'b00106-dev-20261203-pr286',model:'gpt-6-astra',provider:'openai',node:'C:\\Users\\user\\AppData\\Local\\OpenClaw\\deps\\node24-compatible\\node-v24.22.1-win-x64\\node.exe'};
 const scope=scopeFor(BRIDGE);
 const oldTask={id:BRIDGE,owner:'gpt02-dev',status:'RUNNING',lease_token:'00000000-0000-4000-8000-000000000101',lease_until:'2026-12-03T11:26:09Z'};
 const newTask={...oldTask,lease_token:'00000000-0000-4000-8000-000000000102',lease_until:'2026-12-03T12:37:00Z'};
 const old=workerInstruction({scope,config,manifest,phase:'initial',task:oldTask,now:Date.parse('2026-12-03T11:16:10Z')});
 const next=workerInstruction({scope,config,manifest,phase:'initial',task:newTask,now:Date.parse('2026-12-03T12:26:30Z')});
 const claim={accepted:true,reclaim:true,scope:'CST-DEV-B00106-NO-EFFECT-RECOVERY',task:newTask,
   originalClaimReceiptId:'00000000-0000-4000-8000-000000000103',custodianReceiptId:'00000000-0000-4000-8000-000000000104',ownerReceiptId:'00000000-0000-4000-8000-000000000105'};
 const readback={bridgeId:BRIDGE,sourceCommit:SOURCE,claimEventId:'claimed:'+newTask.lease_token,
   leaseFenceSha256:sha(newTask.lease_token),leaseUntil:newTask.lease_until,batchStatus:'PENDING',bridgeStatus:'RUNNING',callbackRecorded:false,resultRecorded:false};
 const release={kind:'B00106_ROOT_RECLAIM_OVERLAY_RELEASE',bridgeId:BRIDGE,sourceCommit:SOURCE,
   newLeaseFenceSha256:sha(newTask.lease_token),claimSha256:sha(raw(claim)),readbackSha256:sha(raw(readback)),
   originalClaimReceiptId:claim.originalClaimReceiptId,custodianReceiptId:claim.custodianReceiptId,
   ownerReceiptId:claim.ownerReceiptId,issuedAt:'2026-12-03T12:26:30Z',expiresAt:'2026-12-03T12:28:30Z'};
 return {oldBytes:raw(old),newBytes:raw(next),claimBytes:raw(claim),readbackBytes:raw(readback),claim,readback,release};
}
test('fresh verified reclaim can stage without invoking native',()=>{
 const x=fixture(),p=validateDellStage(x,{now:NOW,expectedOldSha:sha(x.oldBytes)});
 assert.equal(p.kind,'B00106_DELL_CUSTODY_VERIFIED');assert.ok(p.remainingMs>=360000);
 assert.notEqual(p.newSha256,p.oldSha256);
});
for(const [name,mutate] of [
 ['changed old input',x=>{x.oldBytes=Buffer.concat([x.oldBytes,Buffer.from(' ')])}],
 ['wrong new worker source',x=>{const n=JSON.parse(x.newBytes);n.config.sourceCommit='f'.repeat(40);x.newBytes=raw(n)}],
 ['same lease old and new',x=>{const n=JSON.parse(x.newBytes);n.release.leaseFenceHash=JSON.parse(x.oldBytes).release.leaseFenceHash;x.newBytes=raw(n)}],
 ['wrong claim token',x=>{x.claim.task.lease_token='00000000-0000-4000-8000-000000000103'}],
 ['stale root release',x=>{x.release.expiresAt='2026-12-03T12:26:00Z'}],
 ['wrong server readback',x=>{x.readback.callbackRecorded=true}],
 ['changed source bytes in instruction',x=>{const n=JSON.parse(x.newBytes);n.sourcePlan.manifest.files[0].sha256='a'.repeat(64);x.newBytes=raw(n)}],
 ['new lease too short',x=>{x.claim.task.lease_until='2026-12-03T12:28:00Z'}]
])test('rejects '+name,()=>{const x=fixture();mutate(x);assert.throws(()=>validateDellStage(x,{now:NOW,expectedOldSha:sha(fixture().oldBytes)}))});

test('stage keeps byte-identical original archive and writes one fresh instruction, never executes',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'b006-dell-reclaim-'));const op=join(dir,'operation'),input=join(dir,'handoff');
 try{
  await mkdir(op);await mkdir(input);const x=fixture();
  await writeFile(join(op,'initial-instruction.json'),x.oldBytes,{flag:'wx'});
  for(const [n,v] of Object.entries({'reclaim-initial-instruction.json':x.newBytes,'reclaim-claim-receipt.json':raw(x.claim),
   'reclaim-server-readback.json':raw(x.readback),'reclaim-root-release.json':raw(x.release)}))await writeFile(join(input,n),v,{flag:'wx'});
  const r=await stageReclaimedInstruction({operationDir:op,handoffDir:input,now:NOW,expectedOldSha:sha(x.oldBytes),checkProcess:async()=>true});
  assert.equal(r.kind,'B00106_DELL_RECLAIM_INSTRUCTION_STAGED');assert.equal(r.nativeInvocations,0);
  assert.deepEqual(await readFile(join(op,'initial-instruction.json')),x.newBytes);
  const archive=join(op,'initial-first-lease-'+sha(x.oldBytes)+'.json');
  assert.deepEqual(await readFile(archive),x.oldBytes);
  assert.deepEqual((await readdir(op)).sort(),['initial-first-lease-'+sha(x.oldBytes)+'.json','initial-instruction.json','initial-reclaim-stage-intent.json'].sort());
  await assert.rejects(stageReclaimedInstruction({operationDir:op,handoffDir:input,now:NOW,expectedOldSha:sha(x.oldBytes),checkProcess:async()=>true}));
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('preexisting native intent or active process refuses before any archive',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'b006-dell-effect-'));const op=join(dir,'operation'),input=join(dir,'handoff');
 try{
  await mkdir(op);await mkdir(input);const x=fixture();
  await writeFile(join(op,'initial-instruction.json'),x.oldBytes);
  for(const [n,v] of Object.entries({'reclaim-initial-instruction.json':x.newBytes,'reclaim-claim-receipt.json':raw(x.claim),
   'reclaim-server-readback.json':raw(x.readback),'reclaim-root-release.json':raw(x.release)}))await writeFile(join(input,n),v);
  const args={operationDir:op,handoffDir:input,now:NOW,expectedOldSha:sha(x.oldBytes)};
  await assert.rejects(stageReclaimedInstruction({...args,checkProcess:async()=>false}),/ACTIVE_NATIVE_WORKER/);
  assert.deepEqual(await readdir(op),['initial-instruction.json']);
  await writeFile(join(op,'initial-native-intent.json'),'{}');
  await assert.rejects(stageReclaimedInstruction({...args,checkProcess:async()=>true}),/EXISTING_OPERATION_EFFECT_OR_INTENT/);
  assert.deepEqual((await readdir(op)).sort(),['initial-instruction.json','initial-native-intent.json'].sort());
 }finally{await rm(dir,{recursive:true,force:true});}
});
