import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm,chmod,stat,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareReclaimedCustody,materializeReclaimedCustody} from './b00106-root-reclaim-custody.mjs';
import {B006_SOURCE_FILES,sourceManifest} from './b00106-openai-solution-orchestration.mjs';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c',SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const NOW=Date.parse('2026-12-03T12:27:00Z');
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=x=>canonicalJson(x)+'\n';
const oldToken='00000000-0000-4000-8000-000000000101',newToken='00000000-0000-4000-8000-000000000102';
const claimReceipt='00000000-0000-4000-8000-000000000103',custodian='00000000-0000-4000-8000-000000000104',ownerReceipt='00000000-0000-4000-8000-000000000105';
function fixture(){
 const scope={batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',jobKey:'B001-06',bridgeJobId:BRIDGE,callbackId:'b00106-owner-'+BRIDGE,operationId:BRIDGE};
 const oldTask={id:BRIDGE,owner:'gpt02-dev',status:'RUNNING',lease_token:oldToken,lease_until:'2026-12-03T11:26:09Z'};
 const newTask={...oldTask,lease_token:newToken,lease_until:'2026-12-03T12:37:00Z'};
 const original={version:1,planHash:'bda2e03ba35aee8903cb4bf143ef6fe5e3b5ff5285bf381f3a2e65c618ed7c8a',steps:{
  register:{intent:true,inputHash:'a'.repeat(64),result:{accepted:true,task:{id:BRIDGE}}},
  'dispatch-claim':{intent:true,error:'B00106_HTTP_409'},
  'dispatch-confirm':{intent:true,result:{confirmed:true}},
  'initial-claim':{intent:true,result:{accepted:true,task:oldTask}},
  'native-initial':{intent:true,instruction:{phase:'initial'},inputHash:'c'.repeat(64)}}};
 const manifest=sourceManifest(SOURCE,Object.fromEntries(B006_SOURCE_FILES.map(p=>[p,Buffer.from('synthetic:'+p)])));
 const plan={config:{sourceCommit:SOURCE,releaseId:'b00106-dev-20261203-pr286',provider:'openai',model:'gpt-6-astra',node:'C:\\Node\\node.exe'},manifest};
 const link={...scope,status:'PENDING'};
 const claim={accepted:true,reclaim:true,scope:'CST-DEV-B00106-NO-EFFECT-RECOVERY',task:newTask,originalClaimReceiptId:claimReceipt,custodianReceiptId:custodian,ownerReceiptId:ownerReceipt};
 const readback={bridgeId:BRIDGE,sourceCommit:SOURCE,leaseFenceSha256:sha(newToken),leaseUntil:newTask.lease_until,
    claimReceiptId:claimReceipt,custodianReceiptId:custodian,ownerReceiptId:ownerReceipt,
    claimEventId:'claimed:'+newToken,batchStatus:'PENDING',bridgeStatus:'RUNNING',callbackRecorded:false,resultRecorded:false};
 const inputs={'state.json':json(original),'plan.json':json(plan),'owner-link-readback.json':json(link),
    'reclaim-claim-receipt.json':json(claim),'reclaim-server-readback.json':json(readback)};
 const release={kind:'B00106_ROOT_RECLAIM_OVERLAY_RELEASE',bridgeId:BRIDGE,sourceCommit:SOURCE,
    originalClaimReceiptId:claimReceipt,custodianReceiptId:custodian,ownerReceiptId:ownerReceipt,
    newLeaseFenceSha256:sha(newToken),originalJournalSha256:sha(inputs['state.json']),
    claimSha256:sha(inputs['reclaim-claim-receipt.json']),readbackSha256:sha(inputs['reclaim-server-readback.json']),
    planSha256:sha(inputs['plan.json']),ownerLinkSha256:sha(inputs['owner-link-readback.json']),
    issuedAt:'2026-12-03T12:26:30Z',expiresAt:'2026-12-03T12:28:30Z'};
 inputs['reclaim-root-release.json']=json(release);
 return inputs;
}
test('pure plan makes successor without altering or repeating old claim',()=>{
 const input=fixture(),before=structuredClone(input);
 const result=prepareReclaimedCustody(input,{now:NOW});
 assert.deepEqual(input,before);
 assert.equal(result.overlay.steps['initial-claim'].result.task.lease_token,newToken);
 assert.equal(result.overlay.steps['native-initial'],undefined);
 assert.deepEqual(result.overlay.steps['dispatch-claim'],JSON.parse(input['state.json']).steps['dispatch-claim']);
 assert.equal(result.initialHistorySha256,sha(input['state.json']));
 assert.equal(result.releaseMeta.newLeaseFenceSha256,sha(newToken));
});
for(const [title,mutate] of [
 ['invalid or stale root release',x=>{const d=JSON.parse(x['reclaim-root-release.json']);d.expiresAt='2026-12-03T12:25:00Z';x['reclaim-root-release.json']=json(d)}],
 ['changed original state bytes',x=>{x['state.json']+=' '}],
 ['changed claim bytes',x=>{x['reclaim-claim-receipt.json']+=' '}],
 ['changed owner callback',x=>{const d=JSON.parse(x['owner-link-readback.json']);d.callbackId='wrong';x['owner-link-readback.json']=json(d)}],
 ['changed source manifest',x=>{const d=JSON.parse(x['plan.json']);d.config.sourceCommit='f'.repeat(40);x['plan.json']=json(d)}],
 ['reused lease fence',x=>{const d=JSON.parse(x['reclaim-claim-receipt.json']);d.task.lease_token=oldToken;x['reclaim-claim-receipt.json']=json(d)}],
 ['unbounded input',x=>{x['state.json']='x'.repeat(1048577)}],
 ['missing input',x=>{delete x['reclaim-server-readback.json']}],
 ['unexpected input',x=>{x['unrequested-token.json']='{}'}]
])test('fail closed: '+title,()=>{const x=fixture();mutate(x);assert.throws(()=>prepareReclaimedCustody(x,{now:NOW}),/B00106_ROOT_CUSTODY_/)});

test('root store stages separate private state and never replaces old history',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'b00106-root-custody-'));const original=join(tmp,'original'),successor=join(tmp,'successor');
 try{
  await mkdir(original,{mode:0o700});const inputs=fixture();
  for(const [name,value] of Object.entries(inputs))await writeFile(join(original,name),value,{flag:'wx',mode:0o600});
  const prior=await readFile(join(original,'state.json'));
  const owner={uid:process.getuid(),gid:process.getgid()};
  const result=await materializeReclaimedCustody({originalDir:original,targetDir:successor,owner,now:NOW,checkSource:async()=>true});
  assert.equal(result.kind,'B00106_RECLAIMED_STATE_STAGED_ONLY');
  assert.equal(result.workerInvocations,0);assert.equal(result.claimsIssued,0);assert.equal(result.ackIssued,0);
  assert.deepEqual(await readFile(join(original,'state.json')),prior);
  assert.equal(JSON.parse(await readFile(join(successor,'state.json'))).steps['initial-claim'].result.task.lease_token,newToken);
  assert.equal((await stat(join(successor,'state.json'))).mode&0o777,0o600);
  await assert.rejects(materializeReclaimedCustody({originalDir:original,targetDir:successor,owner,now:NOW,checkSource:async()=>true}),/SUCCESSOR_ALREADY_EXISTS/);
 }finally{await rm(tmp,{recursive:true,force:true});}
});
test('unsafe source mode fails before creating the successor',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'b00106-unsafe-source-'));const original=join(tmp,'original'),successor=join(tmp,'successor');
 try{await mkdir(original,{mode:0o700});for(const [n,v] of Object.entries(fixture()))await writeFile(join(original,n),v,{flag:'wx',mode:0o600});
 await chmod(join(original,'state.json'),0o644);
 await assert.rejects(materializeReclaimedCustody({originalDir:original,targetDir:successor,owner:{uid:process.getuid(),gid:process.getgid()},now:NOW,checkSource:async()=>true}));
 await assert.rejects(stat(successor),{code:'ENOENT'});
 }finally{await rm(tmp,{recursive:true,force:true});}
});
